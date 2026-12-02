'use strict';
// A stand-in for DigitalOcean's Serverless Inference API, for tests. The app's real AI code (server.js, "Reading a printed timetable with AI") talks to it over HTTP
// exactly as it would to the real service (POST /v1/chat/completions, Bearer key, images as data URLs, usage in the reply, GET /v1/models), so a test exercises the code
// that runs in production. Only the address differs (DO_INFERENCE_URL). It is written from DigitalOcean's documentation: a fair check of the app's logic, but not proof
// against the real service.
//
//   fake.answer     the JSON object it sends back as the model's reply. Changed per test.
//   fake.raw        if set, sent back as the reply text instead of `answer` (to test a fenced, wrapped or broken reply)
//   fake.fail       if set to a status code, the next read is refused with it (once)
//   fake.delay      milliseconds to wait before answering a read
//   fake.finish     the finish_reason of the next read ('stop' by default; 'length' is an answer cut off because the model ran out of room), once
//   fake.usage      { prompt_tokens, completion_tokens } to report; by default 1500 plus 800 for a picture in, and 400 out
//   fake.requests   every read it has had: { auth, model, system, text, images, max }
//   fake.models     the model ids GET /v1/models lists: the four the app has prices for, a language model that cannot read pictures, an extra model the app has no price for,
//                   and three that are not chat models at all (a picture maker, an embedding model and a router)
//   fake.allowed    the model ids the key may call (null: all of them). Any other model is refused with 403, as DigitalOcean does for a key limited to some models
//   fake.textOnly   ids that answer chat but refuse a picture (400); fake.notChat ids that refuse chat altogether (400)
//   fake.probes     the tiny test requests the app sends to find out what each model can do: { model, images, text, max }, kept apart from `requests`
//   fake.listFail   if set to a status code, the model list is refused with it; fake.listCalls counts how often it was asked
const http = require('http');

const KNOWN = ['anthropic-claude-5.5-haiku', 'openai-gpt-6-luna', 'glm-5.3-flash', 'openai-gpt-5-nano'];
const EXTRAS = ['meta-llama/llama-3.3-70b-instruct', 'acme-vision-pro', 'openai-gpt-image-2', 'bge-m3', 'router:general'];

async function startFakeAi({ key = 'test-ai-key' } = {}) {
  const S = { key, requests: [], answer: {}, raw: null, fail: 0, finish: '', delay: 0, usage: null, models: [...KNOWN, ...EXTRAS], allowed: null, textOnly: ['meta-llama/llama-3.3-70b-instruct'], notChat: [], probes: [], listFail: 0, listCalls: 0 };
  const server = http.createServer((req, res) => {
    const chunks = []; req.on('data', c => chunks.push(c));
    req.on('end', async () => {
      const send = (status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (req.method === 'GET' && req.url === '/v1/models') {
        S.listCalls++;
        if (req.headers.authorization !== 'Bearer ' + S.key) return send(401, { id: 'unauthorized', message: 'Unable to authenticate you.' });
        if (S.listFail) return send(S.listFail, { id: 'server_error', message: 'Refused for the test' });
        return send(200, { object: 'list', data: S.models.map(id => ({ id, object: 'model', created: 1686935002, owned_by: 'digitalocean' })) });
      }
      if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return send(404, { id: 'not_found', message: 'The resource you requested could not be found.' });
      let b = {}; try { b = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(400, { id: 'bad_request', message: 'bad json' }); }
      const user = (b.messages || []).find(m => m.role === 'user'), parts = Array.isArray(user && user.content) ? user.content : [];
      const text = typeof (user && user.content) === 'string' ? user.content : (parts.find(p => p.type === 'text') || {}).text || '', images = parts.filter(p => p.type === 'image_url');
      const rec = { auth: req.headers.authorization, model: b.model, system: ((b.messages || []).find(m => m.role === 'system') || {}).content || '', text, images: images.map(p => p.image_url && p.image_url.url), max: b.max_completion_tokens };
      const probe = (b.max_completion_tokens || 0) <= 64;
      if (probe) S.probes.push({ model: b.model, images: images.length, text, max: b.max_completion_tokens });
      if (req.headers.authorization !== 'Bearer ' + S.key) return send(401, { id: 'unauthorized', message: 'Unable to authenticate you.' });
      if (S.allowed && !S.allowed.includes(b.model)) return send(403, { id: 'forbidden', message: 'You are not authorized to perform this operation' });
      if (S.notChat.includes(b.model)) return send(400, { id: 'bad_request', message: 'This model does not support chat completions' });
      if (images.length && S.textOnly.includes(b.model)) return send(400, { id: 'bad_request', message: 'This model does not accept images' });
      if (probe) return send(200, { id: 'chatcmpl-probe', object: 'chat.completion', model: b.model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'OK' } }], usage: { prompt_tokens: 9, completion_tokens: 2, total_tokens: 11 } });
      S.requests.push(rec);
      if (S.delay) await new Promise(r => setTimeout(r, S.delay));
      if (S.fail) { const c = S.fail; S.fail = 0; return send(c, { id: 'server_error', message: 'Refused for the test' }); }
      const content = S.raw != null ? S.raw : JSON.stringify(S.answer);
      const usage = S.usage || { prompt_tokens: 1500 + 800 * images.length, completion_tokens: 400 };
      const finish = S.finish || 'stop'; S.finish = '';
      send(200, { id: 'chatcmpl-test', object: 'chat.completion', model: b.model, choices: [{ index: 0, finish_reason: finish, message: { role: 'assistant', content } }], usage: { ...usage, total_tokens: usage.prompt_tokens + usage.completion_tokens } });
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  S.base = `http://127.0.0.1:${server.address().port}`;
  S.close = () => new Promise(r => { server.closeAllConnections && server.closeAllConnections(); server.close(r); });
  S.reset = () => { S.requests.length = 0; S.answer = {}; S.raw = null; S.fail = 0; S.delay = 0; S.usage = null; };   // the model list is left as it is
  return S;
}

module.exports = { startFakeAi, KNOWN };
