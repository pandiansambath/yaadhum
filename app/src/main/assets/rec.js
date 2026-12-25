'use strict';
/* What to show next. It runs on the phone and costs nothing.
   Signals, strongest first: a question he asked, a video he finished, a video he kept watching, one he left within 20 seconds.
   Every fourth pick comes from a collection he hasn't explored, so his world keeps getting wider, not narrower. */

const STOP = new Set('the a an of in on is are was were how what why who when does did do and or to for with your you it its at by from as be this that not than more most tamil explained lmes video part show official about into can we i my after best world top facts story history unknown ஒரு இந்த என்ன எப்படி ஏன் மற்றும்'.split(' '));
function tokens(s) {
  return [...new Set((s || '').toLowerCase().replace(/[’']/g, '').split(/[^a-z0-9\u0b80-\u0bff]+/).filter(w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w)))];
}
function classify(title, fallback, clues) {
  for (const [id, re] of clues) if (re.test(title)) return id;
  return fallback;
}
// Small steady shuffle: same order all day, new order tomorrow.
function dayNoise(id, day) { let h = 2166136261; for (const c of id + day) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 1000) / 1000; }

function taste(hist, asked, now) {
  const t = { field: {}, by: {}, word: {}, why: {} };
  const add = (v, w, reason) => {
    if (v.field) t.field[v.field] = (t.field[v.field] || 0) + w;
    if (v.by) t.by[v.by] = (t.by[v.by] || 0) + w;
    for (const k of tokens(v.title + ' ' + (v.extra || ''))) { t.word[k] = (t.word[k] || 0) + w; if (w > 0 && !(t.why[k] && t.why[k].w >= w)) t.why[k] = { w, kind: reason.kind, text: reason.text }; }
  };
  const fade = at => Math.pow(.5, (now - at) / (14 * 864e5));          // half as strong after two weeks
  for (const id in hist) {
    const h = hist[id], share = h.d ? h.s / h.d : 0;
    const w = h.done || share > .8 ? 2 : h.s < 20 ? -.6 : .4 + share;
    add(h, w * fade(h.at), { kind: 'watched', text: h.title });
  }
  for (const q of asked) add({ field: q.field, by: q.by, title: q.title, extra: q.q + ' ' + (q.doors || []).map(d => d.words).join(' ') }, 3 * fade(q.k), q.say ? { kind: 'watched', text: q.say } : { kind: 'asked', text: q.q });
  return t;
}

/* pool: videos {id,lang,field,secs,title,by,at?}. Returns up to n of them, each with .why = {kind,text}. */
function recommend(pool, o) {
  const now = o.now || Date.now(), day = Math.floor(now / 864e5), t = taste(o.hist || {}, o.asked || [], now), skip = new Set(o.skip || []);
  const squash = x => x / (1 + Math.abs(x));
  const scored = pool.filter(v => !skip.has(v.id) && !((o.hist || {})[v.id] && (o.hist[v.id].done || o.hist[v.id].s > 20)) && (o.lang === 'both' || !o.lang || v.lang === o.lang)).map(v => {
    let words = 0, best = null;
    for (const k of tokens(v.title)) if (t.word[k]) { words += t.word[k]; const y = t.why[k]; if (y && (!best || y.w > best.w)) best = y; }
    const f = squash(t.field[v.field] || 0), c = squash((t.by[v.by] || 0) / 2), w = squash(words);
    const fresh = v.at ? Math.max(0, 1 - (now - v.at) / (21 * 864e5)) : 0;
    const near = o.like ? squash(tokens(v.title).filter(k => o.likeWords.has(k)).length) * 1.6 + (v.field === o.like.field ? .7 : 0) : 0;
    return { v, near, isNew: !(o.seen || {})[v.field], why: w > .3 && best ? best : f > .45 ? { kind: 'field' } : fresh > .3 ? { kind: 'fresh' } : { kind: 'try' },
      score: f + .5 * c + 1.3 * w + .35 * fresh + near + .45 * dayNoise(v.id, day) };
  }).sort((a, b) => b.score - a.score);
  const out = [], n = o.n || 8;
  let lastLang = o.first === 'en' ? 'ta' : 'en';
  while (out.length < n && scored.length) {
    const wantNew = out.length % 4 === 3, wantLang = lastLang === 'ta' ? 'en' : 'ta', recent = out.slice(-2);
    // Rules loosen one at a time until something fits.
    const rules = [x => (!wantNew || x.isNew), x => !o.like || wantNew || x.near > 0, x => o.lang !== 'both' || x.v.lang === wantLang, x => !recent.some(r => r.by === x.v.by)];
    if (!o.like) rules.push(x => !recent.some(r => r.field === x.v.field));
    let i = -1;
    for (let drop = 0; i < 0 && drop <= rules.length; drop++) i = scored.findIndex(x => rules.slice(0, rules.length - drop).every(r => r(x)));
    const x = scored.splice(i, 1)[0];
    lastLang = x.v.lang;
    out.push(Object.assign({}, x.v, { why: wantNew && x.isNew ? { kind: 'new' } : x.why }));
  }
  return out;
}
function upNext(pool, v, o) { return recommend(pool, Object.assign({}, o, { like: v, likeWords: new Set(tokens(v.title)), skip: [v.id].concat(o.skip || []) })); }
if (typeof module !== 'undefined') module.exports = { recommend, upNext, classify, tokens, taste };
