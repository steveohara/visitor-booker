'use strict';
// Defences against robotic sign-ups and scripted abuse: a honeypot field on the sign-up and make-a-board forms, a
// bundled list of throwaway email domains, a per-board daily cap on how many accounts can be started, and a rate
// limit on anonymous bookings (the one write anyone can make with no account at all). API only.
const { suite, startApp, call } = require('./helpers');

(async () => {
  const t = suite('Abuse hardening');
  try {
    // ---------- the honeypot field
    { const S = await startApp({ accounts: true });
      try {
        const r = await call(S, '/api/auth/signup', { name: 'Bot', email: 'bot1@example.com', password: 'correct-horse-9', website: 'http://spam.example' });
        t.ok(r.status === 400 && !/website/i.test(r.j.error), `a filled-in honeypot is refused, with a plain message that does not mention it: ${r.j.error}`);
        t.ok(!S.mail.mails.length, 'and no confirmation email is sent');
        const ok = await call(S, '/api/auth/signup', { name: 'Priya Nair', email: 'priya@example.com', password: 'correct-horse-9', website: '' });
        t.ok(ok.ok, 'an empty honeypot (what a real browser sends) signs up as normal');
      } finally { await S.close(); }
    }

    // ---------- disposable email domains
    { const S = await startApp({ accounts: true });
      try {
        const r = await call(S, '/api/auth/signup', { name: 'Tom Becker', email: 'tom@mailinator.com', password: 'correct-horse-9' });
        t.ok(r.status === 400 && /temporary or disposable/.test(r.j.error), `a throwaway inbox is turned away: ${r.j.error}`);
        const ok = await call(S, '/api/auth/signup', { name: 'Tom Becker', email: 'tom@example.com', password: 'correct-horse-9' });
        t.ok(ok.ok, 'an ordinary address is unaffected');
      } finally { await S.close(); }
    }
    { // BLOCK_DISPOSABLE_EMAIL=0 switches the check off, for a board that wants to allow it
      const S = await startApp({ accounts: true, env: { BLOCK_DISPOSABLE_EMAIL: '0' } });
      try {
        const r = await call(S, '/api/auth/signup', { name: 'Dev Shah', email: 'dev@mailinator.com', password: 'correct-horse-9' });
        t.ok(r.ok, 'and BLOCK_DISPOSABLE_EMAIL=0 switches the check off');
      } finally { await S.close(); }
    }

    // ---------- a per-board daily cap on new accounts, independent of which address or IP they come from
    { const S = await startApp({ accounts: true, env: { MAX_SIGNUPS_PER_DAY: '3' } });
      try {
        for (let i = 0; i < 3; i++) {
          const r = await call(S, '/api/auth/signup', { name: 'Person ' + i, email: `person${i}@example.com`, password: 'correct-horse-9' });
          t.ok(r.ok, `sign-up ${i + 1} of the daily limit (3) goes through`);
        }
        const r = await call(S, '/api/auth/signup', { name: 'Person 4', email: 'person4@example.com', password: 'correct-horse-9' });
        t.ok(r.status === 429 && /tomorrow/.test(r.j.error), `the next one, a different address entirely, is refused: ${r.j.error}`);
      } finally { await S.close(); }
    }
    { // 0 means no limit, same convention as the other caps in server.js
      const S = await startApp({ accounts: true, env: { MAX_SIGNUPS_PER_DAY: '0' } });
      try {
        let last;
        for (let i = 0; i < 8; i++) last = await call(S, '/api/auth/signup', { name: 'Person ' + i, email: `many${i}@example.com`, password: 'correct-horse-9' });
        t.ok(last.ok, 'MAX_SIGNUPS_PER_DAY=0 means no daily limit');
      } finally { await S.close(); }
    }

    // ---------- making a new board has the same honeypot and disposable-email checks as signing up for one
    { const S = await startApp({ accounts: true, env: { ALLOW_NEW_BOARDS: '1', MASTER_ACCOUNT: 'sam@example.com' } });
      try {
        const hp = await call(S, '/api/platform/boards/create', { email: 'x@example.com', name: 'X', boardName: 'Y', password: 'correct-horse-9', website: 'spam' });
        t.ok(hp.status === 400, `a filled-in honeypot refuses a new board too: ${hp.j.error}`);
        const disp = await call(S, '/api/platform/boards/create', { email: 'x@mailinator.com', name: 'X', boardName: 'Y', password: 'correct-horse-9' });
        t.ok(disp.status === 400 && /temporary or disposable/.test(disp.j.error), `and so does a disposable inbox: ${disp.j.error}`);
      } finally { await S.close(); }
    }

    // ---------- anonymous bookings (no account needed at all) are rate-limited per address
    { const S = await startApp();
      try {
        const key = 'a'.repeat(20);
        let last, made = 0;
        for (let i = 0; i < 25; i++) {
          last = await call(S, '/api/book', { name: 'Visitor', date: '2030-01-0' + (1 + (i % 7)), start: '10:00' }, { 'x-key': key });
          if (last.status !== 429) made++;
        }
        t.ok(last.status === 429 && /Too many attempts/.test(last.j.error), `after enough attempts in a burst, booking is refused: ${last.j.error}`);
        t.ok(made === 20, `exactly the limit (20 an hour) got as far as being judged on their own merits before the rate limit bit (${made})`);
      } finally { await S.close(); }
    }
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  process.exit(t.done() ? 1 : 0);
})();
