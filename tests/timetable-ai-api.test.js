'use strict';
// Reading a printed timetable with AI, on the server, against a stand-in for DigitalOcean's inference service (tests/fake-ai.js): who may do it, what is sent, how the
// answer is turned into a draft (day names, times, merged days, handwriting, what is left out), that a read saves nothing, the replace route (confirmation, checks, the safety
// copy, what is removed), the operator's choice of model (found by testing, kept across a restart, priced, limited to what the key may use), the running cost, the limits,
// and that the key never appears anywhere.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { suite, startApp, makeUsers, call, tenantDir, readTenantDb, wait } = require('./helpers');
const { startFakeAi, KNOWN } = require('./fake-ai');

const KEY = 'test-ai-key-0123456789';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const ADMIN = { 'x-admin': 'test-admin' };

const SHEET = {
  readable: true, dayNames: 'assumed', problems: ['The note under Friday at 14:00 is smudged.'],
  entries: [
    { days: ['Mon', 'Wed', 'Fri'], start: '9.30am', end: '10:15', title: 'Physiotherapy', note: 'Gym, ground floor' },
    { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], start: '12:00', end: '1pm', title: 'Lunch', note: '' },
    { days: ['tue'], start: '14:00', end: '15:00', title: 'Speech therapy', note: '', handwritten: true },
    { days: ['Thu'], start: '15:00', end: '14:00', title: 'Backwards' },
    { days: ['Funday'], start: '10:00', end: '11:00', title: 'Nowhere' },
    { days: ['Mon', 'Wed', 'Fri'], start: '09:30', end: '10:15', title: 'physiotherapy' },
    { days: ['Sat'], start: '10:00', end: '11:00', title: 'x'.repeat(100) },
  ],
};

(async () => {
  const t = suite('Timetable from a photo (server)');
  const fake = await startFakeAi({ key: KEY });
  const S = await startApp({ accounts: true, env: { MASTER_ACCOUNT: 'sam@example.com', DO_INFERENCE_API_KEY: KEY, DO_INFERENCE_URL: fake.base } });
  const none = await startApp();                                                   // no AI key, admin password only
  const envOnly = await startApp({ env: { DO_INFERENCE_API_KEY: KEY, DO_INFERENCE_URL: fake.base, DO_INFERENCE_MODEL: 'glm-5.3-flash' } });   // a key, no operator screen
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor', pat: 'Pat Plain' });
    const SAM = { cookie: users.sam.cookie }, PAT = { cookie: users.pat.cookie };
    const plat = () => JSON.parse(fs.readFileSync(path.join(S.DATA, 'platform.json'), 'utf8'));
    const read = (image = PNG, h = SAM, app = S) => call(app, '/api/admin/timetable/read', image === null ? {} : { image }, h);
    const timetable = async (app = S, h = SAM) => (await call(app, '/api/week', undefined, h)).j.config.timetable;

    // ---------- with no key, the feature does not exist
    let r = await call(none, '/api/admin/check', undefined, ADMIN);
    t.ok(r.ok && r.j.timetableAi === false, 'with no AI key the admin check says reading a photo is not available');
    r = await read(PNG, ADMIN, none);
    t.ok(r.status === 409 && /not set up/.test(r.j.error), 'and a read is refused: ' + r.j.error);
    r = await call(none, '/api/operator/ai');
    t.ok(r.status === 404, 'the operator AI route does not exist on a site with no operator');

    // ---------- who may read
    r = await call(S, '/api/admin/check', undefined, SAM);
    t.ok(r.ok && r.j.timetableAi === true, 'with a key the admin check says it is available');
    r = await read(PNG, PAT);
    t.ok(r.status === 403, 'an ordinary account cannot read a photo');
    r = await read(PNG, {});
    t.ok(r.status === 401, 'nor can someone signed out (asked to sign in, like every admin route)');
    t.ok(fake.requests.length === 0, 'and neither sent anything to the AI service');

    // ---------- a good read
    fake.answer = SHEET;
    const before = JSON.stringify(await timetable());
    r = await read();
    const found = r.j.entries || [];
    t.ok(r.ok && r.j.readable === true && r.j.dayNames === 'assumed', 'a read of a good photo works and says the day names were assumed');
    t.ok(found.length === 4 && r.j.skipped.length === 2 && Array.isArray(r.j.current) && r.j.current.length === 0, `four entries are kept, two left out and none were on the timetable: ${found.length}, ${(r.j.skipped || []).length}`);
    const physio = found.find(x => x.title === 'Physiotherapy');
    t.ok(physio && JSON.stringify(physio.days) === '[1,3,5]' && physio.start === '09:30' && physio.end === '10:15' && physio.note === 'Gym, ground floor', 'Mon, Wed, Fri become days 1, 3, 5, and 9.30am becomes 09:30');
    t.ok(found.find(x => x.title === 'Lunch').end === '13:00' && JSON.stringify(found.find(x => x.title === 'Lunch').days) === '[1,2,3,4,5]', '1pm becomes 13:00 and five days stay one entry');
    const speech = found.find(x => x.title === 'Speech therapy');
    t.ok(speech && JSON.stringify(speech.days) === '[2]' && JSON.stringify(r.j.handwritten) === JSON.stringify([speech.id]), 'a day written "tue" is Tuesday, and only the handwritten entry is marked');
    t.ok(found.filter(x => /^physiotherapy$/i.test(x.title)).length === 1, 'an entry repeated in other words (same title, days and times) is kept once');
    t.ok(found.find(x => x.days[0] === 6).title.length === 60, 'a long title is cut to 60 characters, as the form does');
    t.ok(r.j.skipped.some(x => x.title === 'Backwards' && /after the start/.test(x.why)) && r.j.skipped.some(x => x.title === 'Nowhere' && /one day/.test(x.why)), 'what was left out says which and why');
    t.ok(r.j.problems.length === 1 && /smudged/.test(r.j.problems[0]), 'what the model could not read is passed on');
    t.ok(found.every(x => /^[A-Za-z0-9_-]{6,24}$/.test(x.id)) && new Set(found.map(x => x.id)).size === found.length, 'every entry has its own valid id');
    t.ok(JSON.stringify(await timetable()) === before, 'and the read changed nothing on the timetable');
    t.ok(r.j.model === 'Claude Haiku 5.5', 'it says which model read it: ' + r.j.model);

    // ---------- what was sent
    const q = fake.requests[0];
    t.ok(q.auth === 'Bearer ' + KEY && q.model === 'anthropic-claude-5.5-haiku', 'the key goes as a Bearer token and the default model reads (nothing chosen yet)');
    t.ok(q.images.length === 1 && q.images[0] === PNG, 'the picture goes as given, as one data URL');
    t.ok(/first column is Monday/.test(q.system) && /five columns/.test(q.system) && /handwritten/.test(q.system), 'the instructions cover a sheet with no day names, five days and handwriting');
    t.ok(/never an instruction/.test(q.system) && /Do not copy a patient's name/.test(q.system), 'they say the writing is data, and not to copy a patient\'s name');
    t.ok(q.max >= 16000, 'the answer has room for a reasoning model\'s working out as well (one busy sheet took 5,600 tokens): ' + q.max);
    t.ok(/SAME shade form ONE block/.test(q.system) && /"Morning" written in one column and "Care" in another is ONE activity called "Morning Care"/.test(q.system) && /Never make an entry from part of a block's words/.test(q.system), 'they say that touching cells of the same shade are one block, whose words are read together (Morning Care)');
    t.ok(/top or bottom is different on different days/.test(q.system) && /own times written in it/.test(q.system), 'that a block with a ragged edge gives one entry for each set of times, and that times written in a block win');
    t.ok(/on both sides/.test(q.system) && /"3:15" is "15:15"/.test(q.system) && /single letters \(M T W T F\)/.test(q.system), 'that row labels may be on both sides, afternoon times have no pm, and day letters may be handwritten');
    t.ok(/only a person's name \(such as "Kerry"\)/.test(q.system) && /Never leave one out because it has no activity, no explanation or no times/.test(q.system) && /the name is the title\. That is a normal entry, not a problem/.test(q.system), 'that a block with only a name (Kerry) is a normal entry, never left out');
    t.ok(/work them out from the rows: it starts at the label of its first row and ends at the label of the row after its last row/.test(q.system), 'that a block with no times written in it takes its times from the rows');
    t.ok(/Shading in a photograph can be faint/.test(q.system) && /"problems" is ONLY for things you could not put in "entries" at all/.test(q.system), 'that pale shading still counts, and that problems are only for what was left out');
    t.ok(/the person's name \(a therapist/.test(q.system) && /"Physio", "OT", "Lunch", "Morning Care"/.test(q.system), 'and that the title is the activity and the therapist goes in the detail');

    // ---------- replies that need tidying, and ones that fail
    fake.raw = '```json\n' + JSON.stringify({ readable: true, dayNames: 'named', entries: [{ days: ['Mon'], start: '10:00', end: '11:00', title: 'Gym' }] }) + '\n```';
    r = await read();
    t.ok(r.ok && r.j.entries.length === 1 && r.j.dayNames === 'named', 'a reply inside a code fence is still read');
    fake.raw = 'Sure! Here you go: ' + JSON.stringify({ entries: [{ days: ['Fri'], start: '08:00', end: '09:00', title: 'Rest' }] }) + ' I hope that helps.';
    r = await read();
    t.ok(r.ok && r.j.entries.length === 1 && r.j.dayNames === 'named', 'so is one with words around it, and a missing dayNames means named');
    fake.raw = 'I am sorry, I cannot help with that.';
    r = await read();
    t.ok(r.status === 502 && /not a timetable/.test(r.j.error), 'a reply with no JSON is refused in plain words: ' + r.j.error);
    fake.raw = JSON.stringify({ readable: false, problems: ['This is a photo of a cat.'], entries: [] });
    r = await read();
    t.ok(r.ok && r.j.readable === false && r.j.entries.length === 0 && /cat/.test(r.j.problems[0]), 'a picture that is not a timetable comes back as not readable, with the reason');
    fake.raw = null;
    fake.answer = { entries: Array.from({ length: 130 }, (_, i) => ({ days: ['Mon'], start: '08:00', end: '09:00', title: 'Item ' + i })) };
    r = await read();
    t.ok(r.ok && r.j.entries.length === 100 && r.j.tooMany === 30, 'more than 100 entries are cut to the 100 the timetable can hold, and the rest are counted: ' + r.j.tooMany);
    // the model does not always merge, nor always give 24 hour times: the server does both
    fake.answer = { entries: [
      { days: ['Mon'], start: '3:15', end: '4:00', title: 'Physio', note: 'Kerry' },
      { days: ['Thu', 'Fri'], start: '15:15', end: '16:00', title: 'Physio', note: 'Kerry', handwritten: true },
      { days: ['Tue'], start: '3:15', end: '4:00', title: 'Physio', note: 'Alex' },
      { days: ['Wed'], start: '15:15', end: '16:00', title: 'physio', note: '' },
      { days: ['Mon', 'Tue'], start: '12:00', end: '1:00', title: 'Lunch' },
      { days: ['Wed'], start: '08:30', end: '09:30', title: 'Morning Care' },
    ] };
    r = await read();
    const kerry = (r.j.entries || []).find(x => x.note === 'Kerry'), alex = (r.j.entries || []).find(x => x.note === 'Alex');
    t.ok(r.ok && kerry && kerry.start === '15:15' && kerry.end === '16:00' && JSON.stringify(kerry.days) === '[1,3,4,5]', 'the same thing at the same times on other days becomes one entry with all the days, a missing detail included: ' + JSON.stringify(kerry));
    t.ok(alex && alex.start === '15:15' && JSON.stringify(alex.days) === '[2]', 'a different therapist at the same time stays its own entry');
    t.ok(JSON.stringify(r.j.handwritten) === JSON.stringify([kerry.id]), 'an entry that was merged with a handwritten one is marked handwritten');
    const lunch2 = r.j.entries.find(x => x.title === 'Lunch'), mc = r.j.entries.find(x => x.title === 'Morning Care');
    t.ok(lunch2 && lunch2.start === '12:00' && lunch2.end === '13:00' && mc.start === '08:30', '"3:15" is read as 15:15, "12:00 to 1:00" as 12:00 to 13:00, and a morning time is left alone');
    t.ok(r.j.entries.length === 4 && r.j.skipped.length === 0, 'six entries from the model become four: ' + r.j.entries.map(x => x.title + ' ' + x.note).join(', '));
    await S.restart();   // the board's hourly limit: ten reads an hour
    // colours chosen for a week like the printed sheets: the routine grey, physio green, a one-off red, the rest standard
    fake.answer = { dayNames: 'named', entries: [
      { days: ['Mon', 'Tue', 'Wed'], start: '08:30', end: '09:30', title: 'Morning Care' },
      { days: ['Thu', 'Fri'], start: '08:30', end: '09:45', title: 'Morning Care' },
      { days: ['Mon', 'Wed'], start: '09:30', end: '10:15', title: 'Physio', note: 'Kerry' },
      { days: ['Tue'], start: '09:30', end: '10:15', title: 'Physio', note: 'Ella' },
      { days: ['Wed'], start: '10:30', end: '11:15', title: 'OT', note: 'Emma' },
      { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], start: '12:00', end: '13:00', title: 'LUNCH' },
      { days: ['Wed'], start: '14:30', end: '14:45', title: 'Rebecca', handwritten: true },
      { days: ['Tue', 'Thu'], start: '16:00', end: '16:45', title: 'OT', note: 'Sam' },
      { days: ['Wed'], start: '16:30', end: '17:15', title: 'Kerry' },
      { days: ['Thu'], start: '13:00', end: '14:00', title: 'Hydrotherapy' },
    ] };
    r = await read();
    const col = (title, note) => { const x = r.j.entries.find(e => e.title === title && (note === undefined || e.note === note)); return x ? x.color || 'standard' : 'missing'; };
    t.ok(r.j.entries.filter(x => x.title === 'Morning Care').every(x => x.color === 'grey'), 'grey: Morning Care, the first thing on several days, even where its end differs by day');
    t.ok(col('LUNCH') === 'grey', 'grey: Lunch, at the same times on every day of the sheet');
    t.ok(col('Physio', 'Kerry') === 'green' && col('Physio', 'Ella') === 'green' && col('Hydrotherapy') === 'green', 'green: physio, on several days or one, and hydrotherapy');
    t.ok(col('Kerry') === 'red' && col('Rebecca') === 'red', 'red: one-offs (on one day, and on no other day)');
    t.ok(col('OT', 'Emma') === 'standard' && col('OT', 'Sam') === 'standard', 'standard: OT, which is on the timetable on several days');
    t.ok(r.j.entries.some(x => x.title === 'Kerry' && x.start === '16:30') && r.j.problems.length === 0, 'and Kerry, with only a name, is an entry');
    fake.answer = { entries: [{ days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], start: '12:00', end: '13:00', title: 'Lunch' }, { days: ['Sat'], start: '10:00', end: '11:00', title: 'Family visit' }, { days: ['Mon', 'Wed'], start: '11:00', end: '12:00', title: 'OT' }] };
    r = await read();
    t.ok(r.ok && r.j.entries.find(x => x.title === 'Lunch').color === 'grey' && r.j.entries.find(x => x.title === 'OT').color === undefined, 'grey: a weekday lunch, even when the sheet also has a Saturday; OT on two weekdays is not routine');
    fake.answer = { entries: [{ days: ['Mon', 'Wed', 'Fri'], start: '09:30', end: '10:30', title: 'Physiotherapy' }, { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], start: '12:30', end: '13:30', title: 'Lunch and rest' }] };
    r = await read();
    t.ok(r.j.entries.find(x => x.title === 'Physiotherapy').color === 'green' && r.j.entries.find(x => x.title === 'Lunch and rest').color === 'grey', 'physio that is the first thing on its days is still green, not grey');
    fake.answer = { entries: [{ days: ['Mon'], start: '08:00', end: '09:00', title: 'Morning Care' }, { days: ['Mon'], start: '10:00', end: '11:00', title: 'Physio' }] };
    r = await read();
    t.ok(r.j.entries.find(x => x.title === 'Morning Care').color === 'red', 'on a sheet with one day, nothing is "every day": a lone first thing is a one-off');
    await S.restart();   // the board's hourly limit again
    fake.answer = SHEET; fake.finish = 'length';
    r = await read();
    t.ok(r.status === 502 && /ran out of room/.test(r.j.error), 'an answer the model did not finish is refused in words, not half used: ' + r.j.error);
    await S.restart();   // forgets the reads counted against the board's hourly limit (ten so far)
    fake.answer = SHEET;
    fake.fail = 401; r = await read();
    t.ok(r.status === 502 && /access key/.test(r.j.error), 'a refused key is explained: ' + r.j.error);
    fake.fail = 403; r = await read();
    t.ok(r.status === 502 && /prepaid balance/.test(r.j.error), 'no credit is explained: ' + r.j.error);
    fake.fail = 429; r = await read();
    t.ok(r.status === 429 && /busy/.test(r.j.error), 'a busy service is passed on as 429: ' + r.j.error);
    fake.fail = 500; r = await read();
    t.ok(r.status === 502 && /problem of its own/.test(r.j.error), 'a fault at the service is explained: ' + r.j.error);

    // ---------- the picture is checked
    for (const [why, image] of [['no picture', null], ['text', 'hello'], ['a web page', 'data:text/html;base64,PGI+'], ['an SVG', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='], ['a data URL with extra characters', PNG + '"><script>'], ['too big', 'data:image/png;base64,' + 'A'.repeat(2_600_000)]]) {
      const n = fake.requests.length;
      r = await read(image);
      t.ok(r.status === 400 && fake.requests.length === n, `refused before it is sent anywhere: ${why}`);
    }

    // ---------- the cost is counted, and the key is nowhere
    // four of the calls the service has had were refused (401, 403, 429, 500): nothing was used, so nothing is counted
    const u = plat().ai.usage, calls = fake.requests.length - 4;
    t.ok(u.calls === calls && calls === 12, `every read the service answered is counted, answers that could not be used included: ${u.calls} of ${calls}`);
    t.ok(u.inputTokens === 2300 * calls && u.outputTokens === 400 * calls, 'with the tokens the service reported');
    const each = (2300 * 0.10 + 400 * 0.50) / 1e6;
    t.ok(Math.abs(u.cost - each * calls) < 1e-9, `and the cost at Claude Haiku 5.5's price: ${u.cost} against ${each * calls}`);
    t.ok(Object.values(plat().tenants).some(x => x.aiReads === calls), 'the board is counted too');
    t.ok(!JSON.stringify(plat()).includes(KEY) && !S.log.includes(KEY), 'the key is in neither platform.json nor the server log');

    await S.restart();   // forgets the reads counted against the board's hourly limit, which the limit test below needs

    // ---------- the operator: choosing the model
    r = await call(S, '/api/operator/ai', undefined, PAT);
    t.ok(r.status === 401, 'an ordinary account cannot see the operator\'s AI settings');
    r = await call(S, '/api/operator/ai', undefined, SAM);
    t.ok(r.ok && r.j.available && !r.j.discovered && r.j.model === 'anthropic-claude-5.5-haiku' && r.j.models.length === 0, 'before any testing the master account sees the default model and no list');
    t.ok(!JSON.stringify(r.j).includes(KEY), 'and never the key');
    r = await call(S, '/api/operator/ai', { model: 'openai-gpt-6-luna' }, SAM);
    t.ok(r.status === 409 && /Refresh/.test(r.j.error), 'a choice before the models are found is refused: ' + r.j.error);
    fake.probes.length = 0;
    r = await call(S, '/api/operator/ai/refresh', {}, SAM);
    const ids = (r.j.models || []).map(m => m.id);
    t.ok(r.ok && r.j.discovered, 'Refresh tests the models');
    t.ok(KNOWN.every(id => ids.includes(id)) && ids.includes('acme-vision-pro'), 'the models that answer both a text and a picture are on offer, one this app has no price for included: ' + ids.join(', '));
    t.ok(!ids.includes('meta-llama/llama-3.3-70b-instruct') && !ids.includes('openai-gpt-image-2') && !ids.includes('bge-m3') && !ids.includes('router:general'), 'a model that cannot read a picture, and models that are not for chat, are left out');
    t.ok(!fake.probes.some(p => /image|bge|router/.test(p.model)), 'and the ones that are plainly not for chat were never sent a test');
    t.ok(fake.probes.every(p => p.max <= 64), 'the tests are tiny');
    t.ok(r.j.counts.listed === 9 && r.j.counts.offered === 5 && r.j.counts.skipped === 3, 'the counts say what was found: ' + JSON.stringify(r.j.counts));
    t.ok(r.j.models.find(m => m.id === 'acme-vision-pro').input === null && r.j.models.find(m => m.id === 'openai-gpt-6-luna').input === 0.10, 'a known model has its price, an unknown one has none');
    r = await call(S, '/api/operator/ai', { model: 'nope' }, SAM);
    t.ok(r.status === 400, 'a model that is not on offer cannot be chosen');
    r = await call(S, '/api/operator/ai', { model: 'openai-gpt-6-luna' }, PAT);
    t.ok(r.status === 401, 'nor by an ordinary account');
    r = await call(S, '/api/operator/ai', { model: 'openai-gpt-6-luna' }, SAM);
    t.ok(r.ok && r.j.model === 'openai-gpt-6-luna', 'the master account chooses GPT-6 Luna');
    fake.requests.length = 0; fake.answer = SHEET;
    await read();
    t.ok(fake.requests[0].model === 'openai-gpt-6-luna', 'and the next read uses it');
    await S.restart();
    r = await call(S, '/api/operator/ai', undefined, SAM);
    t.ok(r.j.model === 'openai-gpt-6-luna' && r.j.discovered && r.j.models.length === 5, 'the choice and what was found are kept across a restart');

    // a model with no known price: its reads are counted, priced once the operator types a price
    r = await call(S, '/api/operator/ai', { model: 'acme-vision-pro' }, SAM);
    t.ok(r.ok && r.j.model === 'acme-vision-pro', 'a model with no known price can be chosen');
    await read();
    r = await call(S, '/api/operator/ai', undefined, SAM);
    const acme = r.j.usage.byModel.find(m => m.id === 'acme-vision-pro');
    t.ok(acme && acme.calls === 1 && acme.cost === 0 && acme.unpriced === 1 && r.j.usage.unpriced === 1, 'its read is counted but not priced, and the screen can say so');
    r = await call(S, '/api/operator/ai', { model: 'acme-vision-pro', priceIn: 1, priceOut: '' }, SAM);
    t.ok(r.status === 400, 'one price without the other is refused');
    r = await call(S, '/api/operator/ai', { model: 'acme-vision-pro', priceIn: -1, priceOut: 2 }, SAM);
    t.ok(r.status === 400, 'so is a negative price');
    r = await call(S, '/api/operator/ai', { model: 'acme-vision-pro', priceIn: 2, priceOut: 8 }, SAM);
    t.ok(r.ok && r.j.models.find(m => m.id === 'acme-vision-pro').input === 2, 'both prices are accepted');
    await read();
    const b2 = (await call(S, '/api/operator/ai', undefined, SAM)).j.usage.byModel.find(m => m.id === 'acme-vision-pro');
    t.ok(b2.calls === 2 && Math.abs(b2.cost - (2300 * 2 + 400 * 8) / 1e6) < 1e-9, 'the next read is priced with them: ' + b2.cost);
    r = await call(S, '/api/operator/ai', { model: 'openai-gpt-6-luna', priceIn: 9, priceOut: 9 }, SAM);
    t.ok(r.ok && r.j.models.find(m => m.id === 'openai-gpt-6-luna').input === 0.10, 'a price typed for a model whose price is known is ignored');

    // the key may use fewer models after a time: the chosen one goes, the default takes over
    fake.allowed = ['anthropic-claude-5.5-haiku', 'openai-gpt-5-nano'];
    r = await call(S, '/api/operator/ai/refresh', {}, SAM);
    t.ok(JSON.stringify(r.j.models.map(m => m.id).sort()) === JSON.stringify(['anthropic-claude-5.5-haiku', 'openai-gpt-5-nano']), 'a model the key may not use drops off the list on Refresh');
    t.ok(r.j.model === 'anthropic-claude-5.5-haiku', 'and a chosen model that is no longer on offer is replaced by the default');
    fake.listFail = 500;
    r = await call(S, '/api/operator/ai/refresh', {}, SAM);
    t.ok(r.ok && r.j.models.length === 2 && r.j.listed === false, 'if the list cannot be read, what was found last time stays');
    fake.listFail = 0; fake.allowed = null;
    await call(S, '/api/operator/ai/refresh', {}, SAM);

    // ---------- a site with a key but no operator: DO_INFERENCE_MODEL
    fake.requests.length = 0;
    r = await call(envOnly, '/api/admin/timetable/read', { image: PNG }, ADMIN);
    t.ok(r.ok && fake.requests[0].model === 'glm-5.3-flash', 'without an operator the model named by DO_INFERENCE_MODEL reads');

    // ---------- limits
    fake.delay = 700;
    const slow = read();
    await wait(150);
    r = await read();
    t.ok(r.status === 409 && /already being read/.test(r.j.error), 'a second photo while one is being read is refused: ' + r.j.error);
    t.ok((await slow).ok, 'and the first still finishes');
    fake.delay = 0;
    let limited = null;
    for (let i = 0; i < 12 && !limited; i++) { const x = await read(); if (x.status === 429) limited = x; }
    t.ok(limited && /lot of photos/.test(limited.j.error), 'a board that reads too many photos in an hour is slowed down: ' + (limited && limited.j.error));
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); await none.close(); await envOnly.close(); await fake.close(); }

  // ---------- replacing the timetable (needs no AI key)
  const R = await startApp();
  try {
    const put = (body, h = ADMIN) => call(R, '/api/admin/timetable/replace', body, h);
    const add = item => call(R, '/api/admin/timetable', { item }, ADMIN);
    const backups = () => { try { return fs.readdirSync(path.join(tenantDir(R.DATA), 'backups')); } catch { return []; } };
    const now = async () => (await call(R, '/api/week', undefined, { 'x-key': 'v'.repeat(20) })).j.config.timetable;
    const draft = [
      { id: 'draftid01', title: 'Physiotherapy', days: [1, 3, 5], start: '09:30', end: '10:15', note: 'Gym' },
      { id: 'draftid02', title: 'Lunch', days: [1, 2, 3, 4, 5], start: '12:00', end: '13:00' },
    ];
    await add({ title: 'Old thing one', days: [1], start: '08:00', end: '09:00' });
    await add({ title: 'Old thing two', days: [2], start: '08:00', end: '09:00', color: 'red', bold: true });
    t.ok((await now()).length === 2, 'the timetable starts with two things');
    let r = await put({ items: draft });
    t.ok(r.status === 400 && /Confirm first/.test(r.j.error), 'a replace without confirmation is refused');
    r = await put({ items: draft, confirm: 'yes' });
    t.ok(r.status === 400, 'a confirmation that is not exactly true is refused');
    r = await put({ items: [], confirm: true });
    t.ok(r.status === 400 && /nothing to put/.test(r.j.error), 'an empty list cannot be used to wipe the timetable');
    r = await put({ items: 'all', confirm: true });
    t.ok(r.status === 400, 'nor can something that is not a list');
    r = await put({ items: [...draft, { title: '', days: [1], start: '10:00', end: '11:00' }], confirm: true });
    t.ok(r.status === 400 && /what is happening/.test(r.j.error), 'one bad entry refuses the lot: ' + r.j.error);
    r = await put({ items: [{ title: 'Bad times', days: [1], start: '11:00', end: '10:00' }], confirm: true });
    t.ok(r.status === 400 && /Bad times/.test(r.j.error) && /after the start/.test(r.j.error), 'and the answer names it: ' + r.j.error);
    r = await put({ items: Array.from({ length: 101 }, (_, i) => ({ title: 'T' + i, days: [1], start: '08:00', end: '09:00' })), confirm: true });
    t.ok(r.status === 400 && /100/.test(r.j.error), 'more than 100 are refused');
    t.ok((await now()).length === 2 && (await now()).some(x => x.title === 'Old thing one'), 'and none of those changed the timetable');
    t.ok(!backups().some(f => /db-before-timetable/.test(f)), 'or made a safety copy');
    r = await put({ items: draft, confirm: true }, { 'x-key': 'v'.repeat(20) });
    t.ok(r.status === 403, 'a visitor cannot replace it');
    r = await put({ items: draft, confirm: true }, {});
    t.ok(r.status === 403, 'nor can someone with no password');

    r = await put({ items: draft, confirm: true });
    t.ok(r.ok && r.j.removed === 2 && r.j.added === 2, 'a good replace says what went and what came: ' + JSON.stringify({ removed: r.j.removed, added: r.j.added }));
    const list = await now();
    t.ok(list.length === 2 && list.every(x => !/^Old/.test(x.title)) && JSON.stringify(r.j.config.timetable) === JSON.stringify(list), 'the old things are gone and the answer holds the new list');
    t.ok(list.find(x => x.title === 'Physiotherapy').id === 'draftid01', 'a valid id in the draft is kept');
    const bk = backups().filter(f => /^db-before-timetable-.*\.json\.gz$/.test(f));
    t.ok(bk.length === 1, 'a safety copy was made first: ' + bk.join());
    const copy = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(tenantDir(R.DATA), 'backups', bk[0]))).toString('utf8'));
    t.ok(copy.config.timetable.length === 2 && copy.config.timetable.some(x => x.title === 'Old thing two' && x.color === 'red' && x.bold === true), 'and it holds the timetable as it was, looks included');
    r = await put({ items: [{ id: 'sameid001', title: 'One', days: [1], start: '08:00', end: '09:00' }, { id: 'sameid001', title: 'Two', days: [2], start: '08:00', end: '09:00' }], confirm: true });
    const two = await now();
    t.ok(r.ok && two.length === 2 && new Set(two.map(x => x.id)).size === 2, 'two entries with the same id get different ones');
    await R.restart();
    t.ok((await now()).length === 2, 'and the new timetable is still there after a restart');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await R.close(); }
  process.exit(t.done() ? 1 : 0);
})();

