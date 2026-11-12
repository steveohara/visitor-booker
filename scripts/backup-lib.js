'use strict';
// Shared by backup.js, restore.js and restore-drill.js. Standard library only: a small tar writer and reader, AES-256-GCM, and the few S3 calls
// (PUT, GET, list, DELETE with AWS signature version 4) that DigitalOcean Spaces, AWS S3 and MinIO all understand.
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const zlib = require('zlib');

// ---------- the key ----------
function keyFrom(text) {
  const t = String(text || '').trim();
  const buf = /^[0-9a-fA-F]{64}$/.test(t) ? Buffer.from(t, 'hex') : Buffer.from(t, 'base64');
  if (buf.length !== 32) throw new Error('BACKUP_KEY must be 32 random bytes, as 64 hex characters or base64. Make one with: node scripts/backup.js --new-key');
  return buf;
}
const MAGIC = Buffer.from('VBK1');
function seal(plain, key) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(zlib.gzipSync(plain)), c.final()]);
  return Buffer.concat([MAGIC, iv, body, c.getAuthTag()]);
}
function open(buf, key) {
  if (buf.length < 4 + 12 + 16 || !buf.subarray(0, 4).equals(MAGIC)) throw new Error('not a Visit booker backup');
  const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(4, 16));
  d.setAuthTag(buf.subarray(buf.length - 16));
  try { return zlib.gunzipSync(Buffer.concat([d.update(buf.subarray(16, buf.length - 16)), d.final()])); }
  catch { throw new Error('wrong key, or the backup has been changed or damaged'); }
}

// ---------- tar (ustar, regular files only) ----------
function tarOf(files) {   // files: [{ name, data }]
  const out = [];
  for (const f of files) {
    const name = Buffer.from(f.name);
    if (name.length > 100) throw new Error('path too long for a backup: ' + f.name);
    const h = Buffer.alloc(512);
    name.copy(h, 0); h.write('0000644\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116);
    h.write(f.data.length.toString(8).padStart(11, '0') + '\0', 124); h.write(Math.floor((f.mtime || Date.now()) / 1000).toString(8).padStart(11, '0') + '\0', 136);
    h.write('        ', 148); h[156] = 0x30; h.write('ustar\0' + '00', 257);
    let sum = 0; for (const b of h) sum += b;
    h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    out.push(h, f.data, Buffer.alloc((512 - (f.data.length % 512)) % 512));
  }
  out.push(Buffer.alloc(1024));
  return Buffer.concat(out);
}
function untar(buf) {
  const files = [];
  for (let off = 0; off + 512 <= buf.length;) {
    const h = buf.subarray(off, off + 512);
    if (h.every(b => b === 0)) break;
    const name = h.toString('utf8', 0, 100).replace(/\0.*$/, ''), size = parseInt(h.toString('ascii', 124, 135), 8);
    if (!Number.isFinite(size)) throw new Error('damaged backup');
    off += 512;
    files.push({ name, data: buf.subarray(off, off + size) });
    off += Math.ceil(size / 512) * 512;
  }
  return files;
}
// A name from a backup is only ever written below the folder asked for.
function safeJoin(root, name) {
  const p = path.resolve(root, name);
  if (name.startsWith('/') || name.includes('\\') || name.split('/').includes('..') || (p !== path.resolve(root) && !p.startsWith(path.resolve(root) + path.sep))) throw new Error('unsafe path in backup: ' + name);
  return p;
}

// ---------- where backups go ----------
function localStore(dir) {
  const full = k => safeJoin(dir, k);
  return {
    name: 'folder ' + dir,
    async put(k, buf) {   // flushed to the disk before the rename, so a crash leaves the old file or the whole new one
      const f = full(k); fs.mkdirSync(path.dirname(f), { recursive: true });
      const fd = fs.openSync(f + '.tmp', 'w');
      try { fs.writeFileSync(fd, buf); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      fs.renameSync(f + '.tmp', f);
    },
    async get(k) { return fs.readFileSync(full(k)); },
    async del(k) { fs.rmSync(full(k), { force: true }); },
    async list(prefix) {
      const out = [], walk = d => { for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) {
        const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (!e.name.endsWith('.tmp')) { const k = path.relative(dir, f).split(path.sep).join('/'); if (k.startsWith(prefix)) out.push({ key: k, size: fs.statSync(f).size, modified: fs.statSync(f).mtime.toISOString() }); } } };
      walk(dir); return out;
    },
  };
}
const sha = d => crypto.createHash('sha256').update(d).digest('hex');
const hmac = (k, d, enc) => crypto.createHmac('sha256', k).update(d).digest(enc);
function s3Store({ endpoint, bucket, region, accessKey, secretKey }) {
  const url = new URL(endpoint), lib = url.protocol === 'https:' ? https : http;
  async function call(method, key, { query = '', body = Buffer.alloc(0) } = {}) {
    const pathName = '/' + bucket + (key ? '/' + key.split('/').map(encodeURIComponent).join('/') : '');
    const now = new Date(), amz = now.toISOString().replace(/[:-]|\.\d{3}/g, ''), day = amz.slice(0, 8), host = url.host;
    const payload = sha(body);
    const canon = [method, pathName, query, `host:${host}\nx-amz-content-sha256:${payload}\nx-amz-date:${amz}\n`, 'host;x-amz-content-sha256;x-amz-date', payload].join('\n');
    const scope = `${day}/${region}/s3/aws4_request`;
    const toSign = ['AWS4-HMAC-SHA256', amz, scope, sha(canon)].join('\n');
    const sigKey = hmac(hmac(hmac(hmac('AWS4' + secretKey, day), region), 's3'), 'aws4_request');
    const auth = `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=${hmac(sigKey, toSign, 'hex')}`;
    return new Promise((resolve, reject) => {
      const r = lib.request({ method, hostname: url.hostname, port: url.port || undefined, path: pathName + (query ? '?' + query : ''), headers: { Host: host, 'x-amz-date': amz, 'x-amz-content-sha256': payload, Authorization: auth, 'Content-Length': body.length } }, res => {
        const chunks = []; res.on('data', c => chunks.push(c));
        res.on('end', () => { const data = Buffer.concat(chunks); res.statusCode >= 200 && res.statusCode < 300 ? resolve(data) : reject(new Error(`${method} ${key || ''} failed: HTTP ${res.statusCode} ${data.toString('utf8').slice(0, 200)}`)); });
      });
      r.on('error', reject); r.setTimeout(60_000, () => r.destroy(new Error('timed out'))); r.end(body);
    });
  }
  const enc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return {
    name: `${url.host}/${bucket}`,
    put: (k, buf) => call('PUT', k, { body: buf }),
    get: k => call('GET', k),
    del: k => call('DELETE', k),
    async list(prefix) {
      const out = []; let token = '';
      do {
        const q = `list-type=2&prefix=${enc(prefix)}` + (token ? `&continuation-token=${enc(token)}` : '');
        const xml = (await call('GET', '', { query: q })).toString('utf8');
        for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) out.push({ key: (m[1].match(/<Key>([\s\S]*?)<\/Key>/) || [])[1].replace(/&amp;/g, '&'), size: +(m[1].match(/<Size>(\d+)<\/Size>/) || [])[1], modified: (m[1].match(/<LastModified>([^<]+)</) || [])[1] });
        token = /<IsTruncated>true</.test(xml) ? (xml.match(/<NextContinuationToken>([^<]+)</) || [])[1] : '';
      } while (token);
      return out;
    },
  };
}
function storeFromEnv(env = process.env) {
  if (env.S3_BUCKET) {
    for (const k of ['S3_ENDPOINT', 'S3_ACCESS_KEY', 'S3_SECRET_KEY']) if (!env[k]) throw new Error(k + ' is needed with S3_BUCKET');
    return s3Store({ endpoint: env.S3_ENDPOINT, bucket: env.S3_BUCKET, region: env.S3_REGION || 'us-east-1', accessKey: env.S3_ACCESS_KEY, secretKey: env.S3_SECRET_KEY });
  }
  if (env.BACKUP_DIR) return localStore(path.resolve(env.BACKUP_DIR));
  throw new Error('Say where backups go: BACKUP_DIR (a folder) or S3_BUCKET with S3_ENDPOINT, S3_ACCESS_KEY and S3_SECRET_KEY');
}
const stamp = (d = new Date()) => d.toISOString().replace(/[-:]|\.\d{3}/g, '').replace('T', '-').slice(0, 15);   // 20261110-153000
const tenantsOf = DATA => { try { return Object.keys(JSON.parse(fs.readFileSync(path.join(DATA, 'platform.json'), 'utf8')).tenants); } catch { return []; } };

module.exports = { keyFrom, seal, open, tarOf, untar, safeJoin, localStore, s3Store, storeFromEnv, stamp, tenantsOf, sha };
