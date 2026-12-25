// Run with:  node --test tests/test_rec.js
const test = require('node:test'), assert = require('node:assert'), path = require('path'), fs = require('fs');
const A = path.join(__dirname, '../app/src/main/assets/');
const { recommend, upNext, classify } = require(A + 'rec.js');
global.window = {}; eval(fs.readFileSync(A + 'data.js', 'utf8'));
const pool = window.STARTER.map(a => ({ id: a[0], lang: a[1], field: a[2], secs: a[3], title: a[4], by: a[5] })), now = Date.parse('2026-12-25'), base = { lang: 'both', first: 'ta', now, seen: {} };
const by = id => pool.find(v => v.id === id), watched = (id, o) => ({ [id]: Object.assign({ s: 300, d: 356, at: now, done: true }, by(id), o) });

test('starter data is sound', () => {
  assert.equal(new Set(pool.map(v => v.id)).size, pool.length);
  const ids = window.FIELDS.map(f => f.id); assert.equal(ids.length, 12);
  for (const v of pool) { assert.match(v.id, /^[\w-]{11}$/); assert.ok(ids.includes(v.field)); assert.ok(['ta', 'en'].includes(v.lang) && v.secs > 60 && v.title && v.by); }
  for (const f of ids) for (const l of ['ta', 'en']) assert.ok(pool.some(v => v.field === f && v.lang === l), f + ' has no ' + l + ' video');
  for (const c of window.CHANNELS) assert.ok(ids.includes(c[2]), c[0]);
});
test('Tamil and English take turns, starting with his language', () => {
  assert.deepEqual(recommend(pool, { ...base, n: 8 }).map(v => v.lang), ['ta', 'en', 'ta', 'en', 'ta', 'en', 'ta', 'en']);
  assert.equal(recommend(pool, { ...base, first: 'en', n: 2 })[0].lang, 'en');
  assert.ok(recommend(pool, { ...base, lang: 'ta', n: 9 }).every(v => v.lang === 'ta'));
});
test('watching space brings more space, but one in four is always a new house', () => {
  const hist = Object.assign({}, watched('e-P5IFTqB98'), watched('LhoEkl1O_I0'), watched('0MpJKZ-oTEQ'));
  const r = recommend(pool, { ...base, hist, seen: { space: 1 }, n: 8 });
  assert.ok(r.filter(v => v.field === 'space').length >= 2, r.map(v => v.field).join());
  for (const i of [3, 7]) { assert.notEqual(r[i].field, 'space'); assert.equal(r[i].why.kind, 'new'); }
  assert.ok(!r.some(v => hist[v.id]), 'finished videos do not come back');
});
test('a question is the strongest signal and gives the reason', () => {
  const asked = [{ k: now, q: 'Octopus எப்படி நிறம் மாறுது?', title: 'Deep sea', field: 'animals', by: 'X', doors: [{ words: 'dinosaurs ants' }] }];
  const r = recommend(pool, { ...base, asked, n: 4 }); assert.equal(r[0].field, 'animals'); assert.equal(r[0].why.kind, 'asked');
});
test('leaving a video at once lowers its field', () => {
  const place = h => { const r = recommend(pool, { ...base, hist: h, n: 999 }), m = r.map((v, i) => v.field === 'money' ? i : -1).filter(i => i >= 0); return m.reduce((a, b) => a + b) / m.length; }, bad = {};
  for (const id of ['vOFY7I15OeM', 'XNu5ppFZbHo']) Object.assign(bad, watched(id, { s: 5, done: false }));
  assert.ok(place(bad) > place({}) + 5, place(bad) + ' vs ' + place({}));
});
test('up next stays on the subject', () => {
  const r = upNext(pool, by('e-P5IFTqB98'), { ...base, seen: { space: 1 }, n: 4 });
  assert.ok(r.slice(0, 3).every(v => v.field === 'space'), r.map(v => v.title).join(' / ')); assert.ok(!r.some(v => v.id === 'e-P5IFTqB98'));
});
test('it never runs dry or repeats', () => { const r = recommend(pool, { ...base, n: 999 }); assert.equal(r.length, pool.length); assert.equal(new Set(r.map(v => v.id)).size, pool.length); });
test('titles find their house', () => {
  const c = t => classify(t, 'science', window.CLUES);
  assert.equal(c('கருந்துளை ரகசியம்'), 'space'); assert.equal(c('How ChatGPT works'), 'ai'); assert.equal(c('சோழர் வரலாறு'), 'history'); assert.equal(c('யானைகள் பேசும் மொழி'), 'animals'); assert.equal(c('Nothing special'), 'science');
});
