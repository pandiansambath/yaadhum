'use strict';
/* ================= storage ================= */
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
const cfg = Object.assign({ lang: 'ta', vlang: 'both', len: 0, server: '', code: '', yt: '', acct: '', token: '', model: '@cf/google/gemma-4-26b-a4b-it' }, store.get('cfg', {}));
let seen = store.get('seen', {});     // collection -> seconds watched
let hist = store.get('hist', {});     // video -> {title, by, field, lang, secs, t, d, s, at, done}
let mine = store.get('mine', []);     // questions he asked, newest first
let fresh = store.get('fresh', []);   // collections whose kolam hasn't been shown being drawn yet
const saveCfg = () => store.set('cfg', cfg);
const EXPLORED_AFTER = 60;
const isSeen = id => (seen[id] || 0) >= EXPLORED_AFTER;
const field = id => FIELDS.find(f => f.id === id) || FIELDS[0];
const fname = id => field(id)[cfg.lang];

/* ================= small helpers ================= */
const $ = (s, r) => (r || document).querySelector(s), $$ = s => document.querySelectorAll(s);
const app = $('#app'), nav = $('#nav');
const fill = (s, v) => { for (const n in v || {}) s = s.split('{' + n + '}').join(v[n]); return s; };
const T = (k, v) => fill(TEXT[cfg.lang][k], v);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const pick = a => a[Math.floor(Math.random() * a.length)];
const calm = matchMedia('(prefers-reduced-motion:reduce)');
const sleep = ms => new Promise(r => setTimeout(r, calm.matches ? 0 : ms));
const clock = s => { s = Math.floor(s || 0); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0'); return h ? h + ':' + String(m).padStart(2, '0') + ':' + x : m + ':' + x; };
const isoSecs = d => { const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(d || ''); return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0; };
const videoId = s => { const m = /(?:youtu\.be\/|[?&]v=|\/(?:shorts|embed|live)\/)([\w-]{11})/.exec(s || ''); return m ? m[1] : null; };
const unhtml = s => { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; };
const isTamil = s => /[\u0b80-\u0bff]/.test(s);
// Is a paint colour light enough to need dark text?
const pale = c => { const n = parseInt(c.slice(1), 16); return (.299 * (n >> 16) + .587 * (n >> 8 & 255) + .114 * (n & 255)) > 158; };
const paint = f => `--wall:${f.wall};--trim:${f.trim};--door:${f.door}`;
let toastT;
function toast(s) { const t = $('#toast'); t.textContent = s; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3400); }
const I = p => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const ICON = {
  back: I('<path d="M15 5l-7 7 7 7"/>'), find: I('<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/>'), mic: I('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0013 0M12 18v3"/>'),
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.500l14 8.500-14 8.500z"/></svg>', next: I('<path d="M9 5l7 7-7 7"/>'), past: I('<path d="M4 12a8 8 0 108-8 8 8 0 00-7 4M4 4v4h4M12 8v4l3 2"/>'),
  tabs: [I('<path d="M3.500 11L12 4l8.500 7M6 9.500V20h12V9.500M10 20v-6h4v6"/>'), I('<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/>'), I('<path d="M4 5h16v11H12l-5 4v-4H4zM9.800 9a2.300 2.300 0 114 1.500c-.9.7-1.600 1-1.600 1.900"/>'), I('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>')]
};
const emblem = f => `<svg viewBox="-13 -13 26 26" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${EMBLEM[f.id]}</svg>`;
function seg(name, now, opts, label) { return `<div class="seg" role="group" aria-label="${esc(label)}">${opts.map(o => `<button data-${name}="${o[0]}" aria-pressed="${now === o[0]}">${o[1]}</button>`).join('')}</div>`; }
const vseg = () => seg('vlang', cfg.vlang, [['both', T('both')], ['ta', T('tamil')], ['en', T('english')]], T('vlang'));

/* ================= the phone: a private port the YouTube frame can't reach ================= */
const phone = {
  port: null, n: 0, wait: {}, queue: [],
  attach(port) {
    this.port = port;
    port.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.event === 'shared') return openShared(m.text);
      if (m.event === 'back') return goBack();
      const w = this.wait[m.id]; delete this.wait[m.id];
      if (w) m.ok ? w[0](m) : w[1](new Error(m.error || 'failed'));
    };
    this.queue.splice(0).forEach(s => port.postMessage(s));
  },
  call(op, args) {
    return new Promise((res, rej) => { const id = ++this.n, s = JSON.stringify(Object.assign({ id, op }, args)); this.wait[id] = [res, rej]; this.port ? this.port.postMessage(s) : this.queue.push(s); });
  }
};
window.addEventListener('message', e => { if (e.data === 'yaadhum-port' && e.ports && e.ports[0] && !phone.port && !/youtube/.test(e.origin || '')) phone.attach(e.ports[0]); });
const buzz = () => phone.call('buzz').catch(() => {});

/* ================= services: your AWS server if connected, otherwise keys on this phone ================= */
const hasYt = () => !!(cfg.server || cfg.yt), hasAi = () => !!(cfg.server || (cfg.acct && cfg.token));
async function server(path, opt) {
  let r;
  try { r = await fetch(cfg.server + path, Object.assign({ headers: { 'x-yaadhum-code': cfg.code, 'content-type': 'application/json' } }, opt)); } catch (e) { throw new Error('offline'); }
  if (r.status === 403 && r.headers.get('x-yaadhum') === 'code') throw new Error('badCode');
  return r;
}
async function yt(path, q) {
  let r;
  if (cfg.server) r = await server('/v1/yt/' + path + '?' + new URLSearchParams(q));
  else try { r = await fetch('https://www.googleapis.com/youtube/v3/' + path + '?' + new URLSearchParams(Object.assign({ key: cfg.yt }, q))); } catch (e) { throw new Error('offline'); }
  if (r.ok) return r.json();
  throw new Error(/quota|rateLimit/i.test(await r.text()) ? 'ytQuota' : 'ytBadKey');
}
async function chat(messages, max) {
  const body = Object.assign({ model: cfg.model, messages, max_completion_tokens: max, temperature: .4 }, /gemma-4/.test(cfg.model) ? { chat_template_kwargs: { enable_thinking: false } } : { max_tokens: max });
  let status, text;
  if (cfg.server) { const r = await server('/v1/ai', { method: 'POST', body: JSON.stringify(body) }); status = r.status; text = await r.text(); }
  else {
    try { const r = await phone.call('http', { url: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.acct)}/ai/v1/chat/completions`, token: cfg.token, body: JSON.stringify(body) }); status = r.status; text = r.body; }
    catch (e) { throw new Error('offline'); }
  }
  if ([401, 403, 404].includes(status)) throw new Error('aiBadKey');
  if (status === 429 || (status >= 400 && /daily free allocation|neurons/i.test(text))) throw new Error('aiLimit');
  let out = '';
  try { const j = JSON.parse(text), c = j.choices || (j.result && j.result.choices); out = c ? c[0].message.content : (j.result && j.result.response); } catch (e) {}
  if (status !== 200 || !out) { const e = new Error('aiFail'); e.c = status; throw e; }
  return out;
}

/* ================= the library ================= */
const STARTERS = STARTER.map(a => ({ id: a[0], lang: a[1], field: a[2], secs: a[3], title: a[4], by: a[5] }));
let lib = store.get('lib', { at: 0, v: [] });
function pool() { const have = new Set(STARTERS.map(v => v.id)); return STARTERS.concat(lib.v.filter(v => !have.has(v.id))); }
const tidy = v => ({ id: v.id, lang: v.lang, field: classify(v.title, v.field, CLUES), secs: v.secs, title: v.title, by: v.by, at: v.at });
async function refreshLibrary() {
  if (!hasYt() || Date.now() - lib.at < 12 * 36e5) return;
  try {
    let v = [];
    if (cfg.server) { const r = await server('/v1/library'); if (r.ok) v = (await r.json()).videos || []; }
    else {
      const ids = store.get('uploads', {});
      for (const [h, lang, f] of CHANNELS) {
        try {
          if (!ids[h]) { const c = await yt('channels', { part: 'contentDetails', forHandle: '@' + h }); if (!c.items || !c.items[0]) continue; ids[h] = c.items[0].contentDetails.relatedPlaylists.uploads; store.set('uploads', ids); }
          const p = await yt('playlistItems', { part: 'contentDetails', playlistId: ids[h], maxResults: 20 });
          const d = await yt('videos', { part: 'snippet,contentDetails', id: p.items.map(i => i.contentDetails.videoId).join(',') });
          d.items.forEach(i => v.push({ id: i.id, lang, field: f, title: unhtml(i.snippet.title), by: unhtml(i.snippet.channelTitle), secs: isoSecs(i.contentDetails.duration), at: Date.parse(i.snippet.publishedAt) }));
        } catch (e) { if (e.message !== 'ytBadKey') break; }
      }
    }
    v = v.filter(x => x.secs >= 120).map(tidy);
    if (v.length) { lib = { at: Date.now(), v }; store.set('lib', lib); if (now().name === 'home' && scrollY < 40) render(); }
  } catch (e) {}
}
const seenMap = () => Object.fromEntries(FIELDS.filter(f => isSeen(f.id)).map(f => [f.id, 1]));
// A bare "What's this?" says nothing as a reason, so the video's title stands in for it.
const BARE = new Set(TEXT.ta.chips.concat(TEXT.en.chips));
const recOpts = o => Object.assign({ hist, asked: mine.map(m => BARE.has(m.q) ? Object.assign({}, m, { say: m.title }) : m), seen: seenMap(), lang: cfg.vlang, first: cfg.lang }, o);

/* ================= family sync (AWS only) ================= */
let syncT;
function sync() { if (!cfg.server) return; clearTimeout(syncT); syncT = setTimeout(() => { const recent = Object.entries(hist).sort((a, b) => b[1].at - a[1].at).slice(0, 150); server('/v1/state', { method: 'PUT', body: JSON.stringify({ at: Date.now(), seen, asked: mine.slice(0, 200), hist: Object.fromEntries(recent) }) }).catch(() => {}); }, 2500); }
async function restore() {
  if (!cfg.server || mine.length || Object.keys(hist).length) return;
  try { const r = await server('/v1/state'), s = r.ok ? await r.json() : null; if (s && s.asked) { seen = s.seen || {}; hist = s.hist || {}; mine = s.asked; store.set('seen', seen); store.set('hist', hist); store.set('mine', mine); if (now().name === 'home') render(); } } catch (e) {}
}

/* ================= thumbnails ================= */
const T_ = 'https://i.ytimg.com/vi/';
const img = (id, big) => `<img alt="" loading="lazy" decoding="async" data-id="${id}" src="${T_}${id}/${big ? 'hq720' : 'mqdefault'}.jpg">`;
// YouTube answers a missing size with a tiny grey picture, so check the width before showing it.
document.addEventListener('load', e => { const i = e.target; if (i.tagName !== 'IMG' || !i.dataset.id) return; if (i.naturalWidth <= 120 && !/mqdefault/.test(i.src)) i.src = T_ + i.dataset.id + '/mqdefault.jpg'; else i.classList.add('in'); }, true);
document.addEventListener('error', e => { const i = e.target; if (i.tagName === 'IMG' && i.dataset.id && !/mqdefault/.test(i.src)) i.src = T_ + i.dataset.id + '/mqdefault.jpg'; }, true);
let shown = {};      // videos on screen by id, so a tap knows the whole video
function thumb(v, big) {
  shown[v.id] = v; const f = field(v.field), h = hist[v.id], part = h && !h.done && h.d ? Math.min(98, h.t / h.d * 100) : 0;
  return `<button class="th" data-play="${v.id}"><span class="pic" style="--wall:${f.wall}">${img(v.id, big)}${v.secs ? `<span class="len">${clock(v.secs)}</span>` : ''}${part > 3 ? `<span class="bit" style="width:${part}%"></span>` : ''}</span><b lang="${isTamil(v.title) ? 'ta' : 'en'}">${esc(v.title)}</b><small>${esc(v.by)}</small></button>`;
}
const skeleton = n => `<div class="cards skel">${'<div class="th"><span class="pic"></span></div>'.repeat(n)}</div>`;

/* ================= moving between screens ================= */
let stack = [];
const now = () => stack[stack.length - 1] || {};
function go(name, arg) { if (stack.length) now().y = scrollY; stack.push({ name, arg }); render(); scrollTo(0, 0); }
function reset(name) { stack = [{ name: 'home' }]; if (name !== 'home') stack.push({ name }); render(); scrollTo(0, 0); }
function goBack() {
  if (document.querySelector('.gate')) return;
  if (now().name === 'watch' && now().asking) return closeAsk();
  if (stack.length <= 1) return phone.call('exit');
  stack.pop(); render(); scrollTo(0, now().y || 0);
}
const VIEW = {}, TAB = { home: 0, field: 0, search: 1, results: 1, mine: 2, settings: 3 };
let leave = null;
function render() {
  if (leave) { leave(); leave = null; }
  const top = now(); if (top.name !== 'watch') killPlayer();
  shown = {}; document.documentElement.lang = cfg.lang;
  const tab = TAB[top.name]; nav.hidden = tab === undefined; app.className = nav.hidden ? 'full' : '';
  nav.innerHTML = TEXT[cfg.lang].nav.map((t, i) => `<button data-tab="${i}"${i === tab ? ' aria-current="page"' : ''}>${ICON.tabs[i]}${t}</button>`).join('');
  const s = sky(); phone.call('bars', { color: { home: s.a, enter: s.a, field: top.name === 'field' ? field(top.arg).wall : '', watch: '#101c18' }[top.name] || '#eff5f1' }).catch(() => {});
  VIEW[top.name](top.arg, top);
}
/* The move the app is built on: a house's door grows to fill the screen, the new screen is placed behind it, and both leaves swing open. */
async function openDoor(el, f, then) {
  if (calm.matches || !el) return then();
  if ($('.gate')) return;
  const r = el.getBoundingClientRect(), W = innerWidth, H = innerHeight, g = document.createElement('div');
  g.className = 'gate'; g.style.cssText = paint(f);
  g.innerHTML = '<div class="leaf l"><i></i><i></i><i></i><u></u></div><div class="leaf r"><i></i><i></i><i></i><u></u></div>';
  document.body.append(g); buzz();
  await g.animate([{ transform: `translate(${r.left}px,${r.top}px) scale(${r.width / W},${r.height / H})` }, { transform: 'none' }], { duration: 430, easing: 'cubic-bezier(.62,0,.18,1)' }).finished;
  then();
  await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
  const o = { duration: 780, easing: 'cubic-bezier(.5,.05,.2,1)', fill: 'forwards' };
  $('.l', g).animate([{ transform: 'none' }, { transform: 'rotateY(-104deg)' }], o);
  await $('.r', g).animate([{ transform: 'none' }, { transform: 'rotateY(104deg)' }], o).finished;
  g.remove();
}
/* A tapped thumbnail flies into the player's place. */
function fly(el, id) {
  const s = $('#screen'); if (!s) return;
  const poster = document.createElement('img'); poster.className = 'poster'; poster.alt = ''; poster.src = el ? el.currentSrc || el.src : T_ + id + '/hq720.jpg'; s.append(poster);
  if (!el || calm.matches) return;
  const a = el.rect, b = s.getBoundingClientRect();
  poster.animate([{ transformOrigin: '0 0', transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${a.width / b.width},${a.height / b.height})`, borderRadius: '14px' }, { transformOrigin: '0 0', transform: 'none', borderRadius: 0 }], { duration: 420, easing: 'cubic-bezier(.3,.9,.25,1)' });
}
function play(v, btn) { const i = btn && $('img', btn); const from = i && { src: i.src, currentSrc: i.currentSrc, rect: i.getBoundingClientRect() }; go('watch', v); fly(from, v.id); }

/* ================= entrance ================= */
const skyVars = s => `--sky-a:${s.a};--sky-b:${s.b};--sky-ink:${s.ink};--orb:${s.orb}`;
const stars = s => s.id !== 'night' ? '' : `<div class="stars">${Array.from({ length: 26 }, (_, i) => `<i style="left:${(i * 37 + 11) % 100}%;top:${(i * 53 + 7) % 46}%"></i>`).join('')}</div>`;
const MAIN = { id: '', wall: '#1f8f86', trim: '#f7e3a1', door: '#7c2219', roof: 'temple' };
VIEW.enter = () => {
  const s = sky(), n = { night: s.id === 'night' };
  app.innerHTML = `<div class="enter" style="${skyVars(s)}">${stars(s)}<div class="top"><span class="name">${T('name')}</span>${seg('lang', cfg.lang, [['ta', 'தமிழ்'], ['en', 'English']], T('appLang'))}</div>
    <div class="say"><p>${T('statement1')}</p><p>${T('statement2')}</p></div>
    <div class="orb"></div><div class="porch">${house(field('body'), n)}${house(MAIN, { night: n.night, kolam: true })}${house(field('making'), n)}</div>
    <div class="open"><button data-do="enter">${T('start')}</button></div><div class="rider">${AUTO}</div></div>`;
};

/* ================= the street (home) ================= */
const HILLS = '<svg class="hills" viewBox="0 0 1700 70" preserveAspectRatio="none" aria-hidden="true"><path d="M0 70V46c80-34 150-34 230-6 60 20 110-26 190-34 90-8 130 34 210 38 90 4 130-40 230-38 90 2 140 40 220 36 90-4 130-36 220-32 80 4 130 34 200 30 80-4 120-26 200-22v52z" fill="#2f7a5a"/></svg>';
VIEW.home = (_, me) => {
  const s = sky(), night = s.id === 'night';
  const cards = me.cards = recommend(pool(), recOpts({ n: 9 }));
  const unfinished = Object.entries(hist).filter(([, v]) => !v.done && v.s > 20 && v.d && v.t / v.d < .93).sort((a, b) => b[1].at - a[1].at).slice(0, 8).map(([id, v]) => Object.assign({ id }, v));
  const used = cards.map(c => c.id), liked = taste(hist, mine, Date.now()).field;
  const order = FIELDS.slice().sort((a, b) => (liked[b.id] || 0) - (liked[a.id] || 0));
  app.innerHTML = `<div class="scene" style="${skyVars(s)}">${stars(s)}
    <div class="top"><span class="name">${T('name')}</span>${vseg()}</div>
    <div class="findbar"><button data-tab="1">${ICON.find}<span>${T('search')}</span></button><button class="icon" data-do="mic" aria-label="${T('mic')}">${ICON.mic}</button></div>
    <div class="deck" id="deck"></div><div class="cap" id="cap"></div>
    <div class="street" id="street" role="group" aria-label="${T('street')}">${HILLS}<div class="ground" style="width:1700px"></div>${FIELDS.map((f, i) => `<button class="plot" data-house="${f.id}">${house(f, { night, kolam: isSeen(f.id), fresh: fresh.includes(f.id) })}<span>${f[cfg.lang]}</span></button>${i % 3 === 2 && i < 11 ? PALM : ''}`).join('')}</div><div class="road"><button class="ride" data-do="ride">${AUTO}<span>${T('surprise')}</span></button></div></div>
    ${unfinished.length ? `<section class="shelf"><header><h2>${T('cont')}</h2></header><div class="rail">${unfinished.map(v => thumb(v)).join('')}</div></section>` : ''}
    ${order.map(f => { const v = recommend(pool().filter(x => x.field === f.id), recOpts({ n: 8, skip: used })); return v.length < 2 ? '' : `<section class="shelf" style="${paint(f)}"><header><span class="mini"></span><h2>${f[cfg.lang]}</h2><button data-house="${f.id}">${T('all')}</button></header><div class="rail">${v.map(x => thumb(x)).join('')}</div></section>`; }).join('')}`;
  deck(cards);
  const st = $('#street'), hills = $('.hills', st);
  st.addEventListener('scroll', () => { hills.style.transform = `translateX(${st.scrollLeft * .55}px)`; }, { passive: true });
  if (me.street) st.scrollLeft = me.street;
  if (fresh.length) {      // walk him to the doorstep where the new kolam is being drawn
    const p = $(`.plot[data-house=${fresh[0]}]`, st); buzz();
    st.scrollTo({ left: p.offsetLeft - st.clientWidth / 2 + 56, behavior: 'smooth' }); fresh = []; store.set('fresh', fresh);
  }
  leave = () => { me.street = st.scrollLeft; clearTimeout(deck.t); };
};
function whyText(v) { const w = TEXT[cfg.lang].why, y = v.why || { kind: 'try' }, t = y.text && y.text.length > 20 ? y.text.slice(0, 18).trim() + '…' : y.text; return fill(w[y.kind] || w.try, { t, f: fname(v.field) }); }
/* A stack of thumbnails he can fling. The top one plays through three frames of its own video. */
function deck(cards) {
  const box = $('#deck'), cap = $('#cap'); let at = 0, drag = null;
  const card = k => cards[(at + k) % cards.length];
  const draw = first => {
    box.innerHTML = [2, 1, 0].map(k => { const v = card(k); shown[v.id] = v; return `<div class="card" data-i="${k}"><span class="pic" style="--wall:${field(v.field).wall}">${img(v.id, true)}<span class="len">${clock(v.secs)}</span></span><button class="go" data-play="${v.id}" aria-label="${T('play')}: ${esc(v.title)}">${ICON.play}</button></div>`; }).join('');
    const v = card(0);
    cap.innerHTML = `<div><span class="why">${esc(whyText(v))}</span><h2 lang="${isTamil(v.title) ? 'ta' : 'en'}">${esc(v.title)}</h2></div><button class="nx" data-do="next" aria-label="${T('next')}">${ICON.next}</button>`;
    if (!first) { cap.classList.remove('swap'); void cap.offsetWidth; cap.classList.add('swap'); }
    clearTimeout(deck.t); if (!calm.matches) deck.t = setTimeout(() => preview(v, 1), 1500);
  };
  const preview = (v, k) => {
    const p = $('.card[data-i="0"] .pic', box); if (!p || drag || card(0) !== v) return;
    if (k > 6) { const l = p.querySelectorAll('img.pre'); l.forEach(x => x.classList.remove('in')); return; }
    const i = new Image(); i.className = 'pre'; i.alt = ''; i.src = `${T_}${v.id}/hq${(k - 1) % 3 + 1}.jpg`;
    i.onload = () => { if (i.naturalWidth <= 120 || !p.isConnected) return; p.insertBefore(i, $('.len', p)); requestAnimationFrame(() => i.classList.add('in')); const old = p.querySelectorAll('img.pre'); if (old.length > 2) old[0].remove(); deck.t = setTimeout(() => preview(v, k + 1), 1150); };
  };
  const fling = async (dir, x) => {
    const c = $('.card[data-i="0"]', box); if (!c || c.gone) return; c.gone = true; clearTimeout(deck.t); buzz();
    ['1', '2'].forEach(k => { const b = $(`.card[data-i="${k}"]`, box); b.classList.add('settle'); b.style.transform = k === '1' ? 'none' : 'translateY(-12px) scale(.935)'; });
    if (!calm.matches) await c.animate([{ transform: `translateX(${x || 0}px) rotate(${(x || 0) / 22}deg)` }, { transform: `translateX(${dir * innerWidth * 1.250}px) rotate(${dir * 20}deg)` }], { duration: 330, easing: 'cubic-bezier(.4,.1,.7,1)', fill: 'forwards' }).finished;
    at++; if (box.isConnected) draw();
  };
  deck.next = () => fling(-1);
  box.onpointerdown = e => { const c = e.target.closest('.card[data-i="0"]'); if (!c || e.target.closest('.go')) return; drag = { x: e.clientX, y: e.clientY, t: e.timeStamp, c, dx: 0 }; c.setPointerCapture(e.pointerId); c.classList.remove('settle'); };
  box.onpointermove = e => { if (!drag) return; drag.dx = e.clientX - drag.x; drag.c.style.transform = `translateX(${drag.dx}px) rotate(${drag.dx / 22}deg)`; };
  box.onpointerup = box.onpointercancel = e => {
    if (!drag) return; const d = drag; drag = null; const v = Math.abs(d.dx) / Math.max(1, e.timeStamp - d.t);
    if (e.type === 'pointerup' && Math.abs(d.dx) < 7 && Math.abs(e.clientY - d.y) < 7) { d.c.style.transform = ''; return play(card(0), d.c); }
    if (Math.abs(d.dx) > 90 || (v > .5 && Math.abs(d.dx) > 28)) return fling(Math.sign(d.dx), d.dx);
    d.c.classList.add('settle'); d.c.style.transform = '';
  };
  draw(true);
}
/* The auto drives him along the street to a house he hasn't visited. */
async function ride() {
  const fresh_ = FIELDS.filter(f => !isSeen(f.id)), f = pick(fresh_.length ? fresh_ : FIELDS), st = $('#street');
  if ($('.rider', st.parentNode) || !st) return;
  const p = $(`.plot[data-house=${f.id}]`, st), to = Math.max(0, Math.min(st.scrollWidth - st.clientWidth, p.offsetLeft - st.clientWidth / 2 + 56)), from = st.scrollLeft;
  if (calm.matches) return go('field', f.id);
  st.scrollIntoView({ block: 'end', behavior: 'smooth' });
  const r = document.createElement('div'); r.className = 'rider'; r.innerHTML = AUTO; st.parentNode.append(r); buzz();
  const back = to < from, T0 = performance.now(), len = 1500, stop = p.offsetLeft - to + 8, start = back ? st.clientWidth + 20 : -110;
  await new Promise(done => (function step(t) {
    const k = Math.min(1, (t - T0) / len), e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    st.scrollLeft = from + (to - from) * e; r.style.transform = `translateX(${start + (stop - start) * e}px)${back ? ' scaleX(-1)' : ''}`;
    k < 1 && st.isConnected ? requestAnimationFrame(step) : done();
  })(T0));
  if (!st.isConnected) return;
  await sleep(160); openDoor($('.door', p), f, () => go('field', f.id));
}

/* ================= inside a house ================= */
VIEW.field = id => {
  const f = field(id), k = cfg.lang === 'ta' ? 0 : 1, v = recommend(pool().filter(x => x.field === id), recOpts({ n: 60 }));
  const rest = pool().filter(x => x.field === id && !v.some(y => y.id === x.id) && (cfg.vlang === 'both' || x.lang === cfg.vlang)), all = v.concat(rest);
  app.innerHTML = `<div style="${paint(f)}"><header class="front${pale(f.wall) ? ' pale' : ''}"><div class="bar"><button class="icon" data-do="back" aria-label="${T('back')}">${ICON.back}</button>${vseg()}</div><h1>${emblem(f)}${f[cfg.lang]}</h1></header>
    <h2 class="sub">${T('openers')}</h2><div class="qs${pale(f.door) ? ' pale' : ''}">${f.qs.map((q, i) => `<button data-q="${id}:${i}">${esc(q[k])}</button>`).join('')}</div>
    <h2 class="sub">${T('shelf')}</h2>${all.length ? `<div class="grid">${all.map((x, i) => thumb(x, !i)).join('')}</div>` : `<p class="note">${T('none')}</p>`}</div>`;
};

/* ================= search ================= */
let mixed = null;
const tile = f => `<div class="tile${pale(f.wall) ? ' pale' : ''}" style="${paint(f)}">${emblem(f)}${f[cfg.lang]}</div>`;
VIEW.search = (_, me) => {
  if (!mixed) { const a = pick(FIELDS); mixed = [a, pick(FIELDS.filter(f => f !== a))]; }
  app.innerHTML = `<div class="srch"><form class="box" data-form="find" role="search"><input id="q" name="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="${T('search')}" aria-label="${T('search')}" value="${esc(me.q || '')}"><button type="button" class="icon" data-do="mic" aria-label="${T('mic')}">${ICON.mic}</button></form>${optRow()}<div id="live"></div></div>`;
  live(me.q || '');
};
const optRow = () => `<div class="opts">${vseg()}<select data-len aria-label="${T('len')[0]}">${TEXT[cfg.lang].len.map((t, i) => `<option value="${i}"${i === cfg.len ? ' selected' : ''}>${t}</option>`).join('')}</select></div>`;
const fits = v => (cfg.vlang === 'both' || v.lang === cfg.vlang) && (!v.secs || [true, v.secs < 240, v.secs >= 240 && v.secs <= 1200, v.secs > 1200][cfg.len]);
function local(q) {
  const w = q.toLowerCase().split(/\s+/).filter(Boolean);
  return pool().filter(fits).map(v => { const f = field(v.field), hay = (v.title + ' ' + v.by + ' ' + f.ta + ' ' + f.en).toLowerCase(); return { v, n: w.filter(x => hay.includes(x)).length }; }).filter(x => x.n === w.length).slice(0, 24).map(x => x.v);
}
/* Results appear as he types, from what's already in the app. Searching all of YouTube is one tap more. */
function live(q) {
  const box = $('#live'); if (!box) return; now().q = q; q = q.trim();
  if (q.length < 2) {
    const past = store.get('past', []);
    box.innerHTML = `<section class="mix"><h2>${T('mixer')}<button data-do="spin">${T('mixSpin')}</button></h2><div class="reels"><button class="reel" data-reel="0">${tile(mixed[0])}</button>+<button class="reel" data-reel="1">${tile(mixed[1])}</button></div><button class="goo" data-do="mix">${esc(T('mixGo', { a: mixed[0][cfg.lang], b: mixed[1][cfg.lang] }))}</button></section>${past.length ? `<section class="recent"><h2>${T('recent')}</h2>${past.map(p => `<button data-past="${esc(p)}">${ICON.past}<span>${esc(p)}</span></button>`).join('')}</section>` : ''}`;
    return;
  }
  const v = local(q);
  box.innerHTML = `<button class="btn all" data-do="all">${T('everywhere')}</button>${v.length ? `<h2 class="sub" style="padding-top:20px">${T('here')}</h2><div class="cards">${v.map(x => thumb(x, true)).join('')}</div>` : ''}`;
}
async function spin(only) {
  const old = mixed.slice(), pickNot = not => pick(FIELDS.filter(f => !not.includes(f)));
  if (only === undefined) { mixed[0] = pickNot(old); mixed[1] = pickNot([mixed[0], old[1]]); } else mixed[only] = pickNot(mixed);
  const jobs = [0, 1].filter(i => only === undefined || i === only).map(async i => {
    const r = $(`[data-reel="${i}"]`), n = 9 + i * 4, col = document.createElement('div');
    col.innerHTML = tile(old[i]) + Array.from({ length: n - 1 }, () => tile(pick(FIELDS))).join('') + tile(mixed[i]); r.replaceChildren(col);
    if (!calm.matches) await col.animate([{ transform: 'none' }, { transform: `translateY(${-122 * n}px)` }], { duration: only === undefined ? 1100 + i * 380 : 700, easing: 'cubic-bezier(.12,.75,.16,1.030)', fill: 'forwards' }).finished;
    r.innerHTML = tile(mixed[i]); buzz();
  });
  await Promise.all(jobs); const g = $('.goo'); if (g) g.textContent = T('mixGo', { a: mixed[0][cfg.lang], b: mixed[1][cfg.lang] });
}
function find(q) {
  q = q.trim(); if (!q) return; if (/^yaadhum:/.test(q) || videoId(q)) return openShared(q);
  store.set('past', [q].concat(store.get('past', []).filter(p => p !== q)).slice(0, 7)); go('results', { title: q, words: q, typed: true });
}
async function toEnglish(q) {
  const c = store.get('words', {}); if (c[q]) return c[q];
  try { const w = (await chat([{ role: 'user', content: 'Turn this Tamil question into 3 to 6 English words for a YouTube search. Reply with only those words.\n' + q }], 30)).replace(/["\n.]/g, ' ').trim().slice(0, 80); c[q] = w; store.set('words', c); return w; } catch (e) { return ''; }
}
async function searchLang(a, lang) {
  let w = a.words;
  if (lang === 'ta' && !isTamil(w) && !/tamil/i.test(w)) w += ' tamil';
  if (lang === 'en') { if (isTamil(w)) { w = hasAi() ? await toEnglish(w) : ''; if (!w) return []; } else if (!a.typed) w += ' explained'; }
  const key = [lang, cfg.len, w.toLowerCase()].join(':'), cache = store.get('cache', {}), week = 7 * 864e5;
  if (cache[key] && Date.now() - cache[key].at < week) return cache[key].v;
  // No topic filter, by choice: safeSearch is off. YouTube itself won't play age-restricted videos in an app.
  const q = { part: 'snippet', type: 'video', videoEmbeddable: 'true', safeSearch: 'none', maxResults: 20, regionCode: 'IN', relevanceLanguage: lang, q: w };
  if (cfg.len) q.videoDuration = ['', 'short', 'medium', 'long'][cfg.len];
  const ids = ((await yt('search', q)).items || []).map(i => i.id.videoId).filter(Boolean); if (!ids.length) return [];
  const d = await yt('videos', { part: 'snippet,contentDetails', id: ids.join(',') });
  const v = d.items.map(i => tidy({ id: i.id, lang, field: a.field || 'science', title: unhtml(i.snippet.title), by: unhtml(i.snippet.channelTitle), secs: isoSecs(i.contentDetails.duration), at: Date.parse(i.snippet.publishedAt) })).filter(i => i.secs >= 90).sort((x, y) => ids.indexOf(x.id) - ids.indexOf(y.id));
  for (const k in cache) if (Date.now() - cache[k].at > week) delete cache[k]; cache[key] = { at: Date.now(), v }; store.set('cache', cache); return v;
}
const weave = l => { const o = [], m = Math.max(...l.map(x => x.length)); for (let i = 0; i < m; i++) l.forEach(x => x[i] && !o.some(y => y.id === x[i].id) && o.push(x[i])); return o; };
VIEW.results = async a => {
  app.innerHTML = `<div class="srch"><div class="bar" style="padding:0 14px 0 4px"><button class="icon" data-do="back" aria-label="${T('back')}">${ICON.back}</button><h1 style="font-size:21px;flex:1">${esc(a.title)}</h1></div>${optRow()}<div id="out">${skeleton(3)}</div></div>`;
  const out = $('#out'), show = v => `<div class="cards">${v.map(x => thumb(x, true)).join('')}</div>`;
  const near = () => { const w = tokens(a.words); return pool().filter(fits).map(v => ({ v, n: (a.field === v.field ? 1 : 0) + (a.pair && a.pair.includes(v.field) ? 1 : 0) + 2 * tokens(v.title).filter(t => w.includes(t)).length })).filter(x => x.n).sort((x, y) => y.n - x.n).slice(0, 12).map(x => x.v); };
  if (!hasYt()) { const v = near(); out.innerHTML = `<div class="note"><p>${T('needYt')}</p><button class="btn line" data-tab="3">${T('openSettings')}</button></div>` + show(v); return; }
  try {
    const langs = cfg.vlang === 'both' ? (cfg.lang === 'ta' ? ['ta', 'en'] : ['en', 'ta']) : [cfg.vlang], v = weave(await Promise.all(langs.map(l => searchLang(a, l))));
    if (out.isConnected) out.innerHTML = v.length ? show(v) : `<p class="note">${T('none')}</p>`;
  } catch (e) { if (out.isConnected) out.innerHTML = `<div class="note"><p>${T(TEXT.en[e.message] ? e.message : 'offline')}</p><button class="btn" data-do="reload">${T('retry')}</button></div>` + show(near()); }
};
async function mic(then) { try { const r = await phone.call('listen', { lang: cfg.lang === 'ta' ? 'ta-IN' : 'en-IN' }); if (r.text) then(r.text); } catch (e) { if (e.message !== 'cancelled') toast(T('noMic')); } }

/* ================= player ================= */
let player = null, ticker = 0, apiReady = null;
function loadApi() {
  return apiReady || (apiReady = new Promise((res, rej) => { window.onYouTubeIframeAPIReady = res; const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = () => { apiReady = null; rej(new Error('offline')); }; document.head.append(s); }));
}
function killPlayer() { clearInterval(ticker); if (player) { try { player.destroy(); } catch (e) {} player = null; store.set('hist', hist); phone.call('awake', { on: false }).catch(() => {}); sync(); } }
VIEW.watch = async (v, me) => {
  killPlayer(); const h = hist[v.id], at = v.start !== undefined ? v.start : h && !h.done && h.t > 15 ? h.t - 3 : 0;
  app.innerHTML = `<div class="watch" id="watch"><div class="bar"><button class="icon" data-do="back" aria-label="${T('back')}">${ICON.back}</button></div><div class="screen" id="screen"><div id="yt"></div></div>
    <div class="under"><h1 id="vt">${esc(v.title)}</h1><small id="vb">${esc(v.by)}</small><div id="more"></div><h2>${T('upnext')}</h2><div class="next">${upNext(pool(), v, recOpts({ n: 7 })).map(x => thumb(x)).join('')}</div>
    <button class="what" data-do="ask"><b>${T('ask')}</b><span>${T('askSub')}</span></button></div></div><div id="ask" hidden></div>`;
  try { await loadApi(); } catch (e) { cover(`<p>${T('offline')}</p><button class="btn" data-do="reload">${T('retry')}</button>`); return; }
  if (now() !== me) return;
  const unveil = () => { const p = $('.poster'); if (p) { p.style.opacity = 0; setTimeout(() => p.remove(), 420); } };
  player = new YT.Player('yt', {
    videoId: v.id, width: '100%', height: '100%', playerVars: { playsinline: 1, autoplay: 1, rel: 0, fs: 0, start: Math.floor(at), hl: cfg.lang, origin: location.origin },
    events: {
      onReady: e => { const d = e.target.getVideoData ? e.target.getVideoData() : {}; if (!v.title && d.title) { v.title = d.title; v.by = d.author; v.lang = isTamil(d.title) ? 'ta' : 'en'; v.field = classify(d.title, '', CLUES); $('#vt').textContent = v.title; $('#vb').textContent = v.by; } setTimeout(unveil, 2500); },
      onStateChange: e => {
        const playing = e.data === YT.PlayerState.PLAYING; phone.call('awake', { on: playing }).catch(() => {}); clearInterval(ticker);
        if (playing) { unveil(); uncover(); ticker = setInterval(tick, 1000); }
        if (e.data === YT.PlayerState.ENDED) ended(v);
      },
      onError: () => { unveil(); cover(`<p>${T('cantPlay')}</p><button class="btn" data-out="https://www.youtube.com/watch?v=${v.id}">${T('openYt')}</button>`); $('#watch').classList.add('done'); }
    }
  });
  function tick() {
    const p = player; if (!p) return;
    const x = hist[v.id] = Object.assign(hist[v.id] || { s: 0 }, { title: v.title, by: v.by, field: v.field, lang: v.lang, secs: v.secs, t: p.getCurrentTime ? p.getCurrentTime() : 0, d: p.getDuration ? p.getDuration() : v.secs, at: Date.now() });
    x.s++; if (x.d && x.t / x.d > .93) x.done = true; if (x.s % 5 === 0) store.set('hist', hist);
    if (!v.field) return;
    const was = isSeen(v.field); seen[v.field] = (seen[v.field] || 0) + 1;
    if (!was && isSeen(v.field)) { fresh.push(v.field); store.set('fresh', fresh); toast(T('kolam', { f: fname(v.field) })); buzz(); sync(); }
    if (seen[v.field] % 5 === 0 || !was) store.set('seen', seen);
  }
};
function cover(html) { uncover(); const d = document.createElement('div'); d.className = 'over'; d.id = 'over'; d.innerHTML = html; $('#screen').append(d); }
function uncover() { const o = $('#over'); if (o) o.remove(); const w = $('#watch'); if (w) { w.classList.remove('done'); $('#more').innerHTML = ''; } }
// Our own doors replace YouTube's wall of unrelated suggestions.
function ended(v) {
  if (hist[v.id]) hist[v.id].done = true; store.set('hist', hist); store.set('seen', seen); sync();
  cover(`<h2>${T('ended')}</h2><button class="btn" data-do="again">${T('again')}</button>`); $('#watch').classList.add('done');
  const asked = mine.find(m => m.id === v.id && m.doors.length); let d;
  if (asked) d = asked.doors;
  else {
    const k = cfg.lang === 'ta' ? 0 : 1, far = pick(FIELDS.filter(f => !isSeen(f.id) && f.id !== v.field).concat(FIELDS.every(f => isSeen(f.id)) ? FIELDS : [])), q = far && pick(far.qs);
    d = (v.field ? field(v.field).qs.slice().sort(() => Math.random() - .5).slice(0, 2) : []).map(x => ({ i: 1, q: x[k], words: x[2], field: v.field })); if (q) d.push({ i: 2, q: q[k], words: q[2], field: far.id });
  }
  $('#more').innerHTML = doorList(d, v.field);
}

/* ================= "What's this?" ================= */
let shot = null;
async function openAsk() {
  const me = now(), box = $('#screen').getBoundingClientRect(), t = player && player.getCurrentTime ? player.getCurrentTime() : 0;
  shot = { t, img: null, ring: [] }; buzz();
  // Copy the picture while it is still playing: pausing first would put YouTube's pause screen on top of it.
  try { const r = await phone.call('capture', { x: box.left, y: box.top, w: box.width, h: box.height, dpr: devicePixelRatio }); if (!r.dark) shot.img = r.image; } catch (e) {}
  if (player && player.pauseVideo) player.pauseVideo();
  if (now() !== me) return; me.asking = true; $('#watch').style.display = 'none';
  const a = $('#ask'); a.hidden = false; a.className = 'ask'; scrollTo(0, 0);
  a.innerHTML = `<div class="bar"><button class="icon" data-do="back" aria-label="${T('back')}">${ICON.back}</button>${clock(t)}</div>${shot.img ? `<div class="frame" id="frame"><img alt="" src="${shot.img}"><canvas></canvas></div>` : ''}<div class="in" id="askIn">${shot.img ? `<div class="hint"><span>${T('circle')}</span><button data-do="redraw" hidden>${T('redraw')}</button></div>` : `<p class="hint">${T('noFrame')}</p>`}
     <div class="chips">${TEXT[cfg.lang].chips.map(c => `<button data-ask="${esc(c)}">${c}</button>`).join('')}</div>
     <form class="own" data-form="own"><input id="own" name="q" autocomplete="off" enterkeyhint="send" placeholder="${T('own')}" aria-label="${T('own')}"><button type="button" class="icon" data-do="mic2" aria-label="${T('mic')}">${ICON.mic}</button><button class="send">${T('send')}</button></form></div>`;
  if (shot.img) ringPad($('#frame canvas'));
}
function ringPad(c) {
  const g = c.getContext('2d'); let on = false, raf = 0;
  const paint_ = ms => {
    const w = c.width, h = c.height; g.clearRect(0, 0, w, h); if (!shot || !shot.ring.length) return;
    if (!on && shot.ring.length > 5) { g.save(); g.fillStyle = 'rgba(8,14,12,.62)'; g.beginPath(); g.rect(0, 0, w, h); trace(g, w, h); g.closePath(); g.fill('evenodd'); g.restore(); }   // everything outside the circle dims
    drawRing(g, w, h, shot.busy ? -(ms || 0) / 14 : null);
  };
  const loop = ms => { paint_(ms); raf = shot && shot.busy && c.isConnected ? requestAnimationFrame(loop) : 0; };
  const fit = () => { c.width = c.clientWidth * devicePixelRatio; c.height = c.clientHeight * devicePixelRatio; paint_(); };
  const at = e => { const b = c.getBoundingClientRect(); return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; };
  c.onpointerdown = e => { if (shot.busy || shot.lock) return; on = true; c.setPointerCapture(e.pointerId); shot.ring = [at(e)]; paint_(); };
  c.onpointermove = e => { if (on) { shot.ring.push(at(e)); paint_(); } };
  c.onpointerup = c.onpointercancel = () => {
    if (!on) return; on = false;
    if (shot.ring.length < 6) { const [x, y] = shot.ring[0]; shot.ring = Array.from({ length: 33 }, (_, i) => [x + .1 * Math.cos(i / 16 * Math.PI), y + .178 * Math.sin(i / 16 * Math.PI)]); }   // a tap becomes a circle
    paint_(); buzz(); const b = $('[data-do=redraw]'); if (b) b.hidden = false;
  };
  shot.clear = () => { shot.ring = []; paint_(); }; shot.repaint = () => { if (!raf) loop(0); };
  new ResizeObserver(fit).observe(c); fit();
}
const trace = (g, w, h) => shot.ring.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0] * w, p[1] * h));
function drawRing(g, w, h, march) {
  if (!shot.ring.length) return; g.beginPath(); trace(g, w, h); g.lineJoin = g.lineCap = 'round';
  g.setLineDash([]); g.lineWidth = w * .017; g.strokeStyle = '#15241f'; g.stroke();
  if (march !== null && march !== undefined) { g.setLineDash([w * .05, w * .035]); g.lineDashOffset = march * (w / 720); }
  g.lineWidth = w * .01; g.strokeStyle = '#ffd21f'; g.stroke(); g.setLineDash([]);
}
async function pictureForAi() {
  if (!shot.img) return null; const im = new Image(); im.src = shot.img; await im.decode();
  const w = Math.min(960, im.naturalWidth), h = Math.round(w * im.naturalHeight / im.naturalWidth), c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(im, 0, 0, w, h); drawRing(g, w, h); return c.toDataURL('image/jpeg', .82);
}
function closeAsk() { now().asking = false; shot = null; $('#ask').hidden = true; $('#ask').className = ''; $('#ask').innerHTML = ''; $('#watch').style.display = ''; if (player && player.playVideo) player.playVideo(); }
function rules(v, ringed) {
  const unseen = FIELDS.filter(f => !isSeen(f.id) && f.id !== v.field).map(f => f.id + ' (' + f.en + ')').join(', '), ta = cfg.lang === 'ta';
  return `You answer questions from a curious 14-year-old in Tamil Nadu, India, who has paused a video to ask about one moment in it.
Write in ${ta ? 'simple, natural Tamil, the way a good older cousin talks. Keep common technical words in English letters (for example DNA, orbit, voltage) and explain them the first time.' : 'plain, clear English.'}
Answer the exact question first, in one sentence. Then explain how or why in 3 to 6 short sentences, with one everyday comparison if it helps. Treat him as capable: do not water it down, and do not avoid a serious subject such as war, death, disease or politics. Be factual, and where people genuinely disagree, say so and give the sides.
${ringed ? 'He drew a yellow circle on the picture. The question is about what is inside or closest to that circle. The circle itself is not part of the video.' : ''}
If you cannot tell what something in the picture is, say so plainly and say what it could be. Never invent a name, number or date.
If he sounds unsafe or in distress, put that first and tell him to talk to an adult he trusts.
No headings, no bullet points, no markdown.
After the answer, write exactly three lines, each a next thing to explore, in this format:
DEEPER|<short question in ${ta ? 'Tamil' : 'English'}>|<YouTube search words in English>
NEAR|<short question>|<search words>
NEW:<field id>|<short question linking this moment to that field>|<search words>
For NEW, choose the field id with the most interesting real link from: ${unseen || FIELDS.map(f => f.id).join(', ')}.`;
}
async function askAi(v, q) {
  const pic = await pictureForAi(), about = `Video title: ${v.title || 'unknown'}\nChannel: ${v.by || 'unknown'}\nTime in video: ${clock(shot.t)}\n${pic ? '' : 'No picture is available, so rely on the title and say if you are guessing.\n'}Question: ${q}`;
  return chat([{ role: 'system', content: rules(v, !!(pic && shot.ring.length)) }, { role: 'user', content: pic ? [{ type: 'text', text: about }, { type: 'image_url', image_url: { url: pic } }] : about }], 1100);
}
function readReply(text) {
  const doors = [], keep = [];
  text.replace(/<think>[\s\S]*?<\/think>/g, '').split('\n').forEach(l => {
    const m = /^\W*(DEEPER|NEAR|NEW)\s*(?::\s*([a-z]+))?[^|]*\|([^|]+)\|(.+)$/i.exec(l.trim()); if (!m) return keep.push(l);
    const kind = m[1].toUpperCase(); doors.push({ i: { DEEPER: 0, NEAR: 1, NEW: 2 }[kind], q: m[3].trim(), words: m[4].replace(/[<>"“”]/g, '').trim(), field: kind === 'NEW' && FIELDS.some(f => f.id === m[2]) ? m[2] : null });
  });
  return { answer: keep.join('\n').replace(/\*\*|^#+\s*/gm, '').replace(/\n{2,}/g, '\n').trim(), doors: doors.sort((a, b) => a.i - b.i) };
}
let doorBox = [];
function doorList(d, home) {
  doorBox = d.map(x => ({ title: x.q, words: x.words, field: x.field || home }));
  return d.length ? `<div class="doors"><h2>${T('doors')}</h2>${d.map((x, i) => { const f = field(x.field || home); return `<button data-door="${i}" style="${paint(f)}"><span class="dr"></span><span><small>${TEXT[cfg.lang].door[x.i]}${x.i === 2 && x.field ? ': ' + f[cfg.lang] : ''}</small><b>${esc(x.q)}</b></span></button>`; }).join('')}</div>` : '';
}
const spoken = s => { const w = s.split(/(\s+)/), n = w.length, gap = Math.min(26, 1500 / n); return w.map((x, i) => /\S/.test(x) ? `<span style="animation-delay:${Math.round(i * gap)}ms">${esc(x)}</span>` : x).join(''); };
async function submit(q) {
  q = q.trim(); if (!q) return; const me = now(), v = me.arg, box = $('#askIn'), mineShot = shot;
  if (!hasAi()) { box.innerHTML = `<p class="asked">${esc(q)}</p><p class="reply">${T('needAi')}</p><button class="btn" data-tab="3">${T('openSettings')}</button><button class="resume" data-do="resume">${T('resume')}</button>`; return; }
  shot.busy = true; if (shot.repaint) shot.repaint(); box.innerHTML = `<p class="asked">${esc(q)}</p><p class="wait" role="status">${T('thinking')}</p>`;
  try {
    const r = readReply(await askAi(v, q)), rec = { k: Date.now(), q, a: r.answer, doors: r.doors, id: v.id, title: v.title, by: v.by, field: v.field, lang: v.lang, t: Math.floor(mineShot.t) };
    mine.unshift(rec); mine = mine.slice(0, 500); store.set('mine', mine); sync(); if (!box.isConnected) return;
    box.innerHTML = `<p class="asked">${esc(q)}</p><p class="reply">${spoken(r.answer)}</p><p class="fine">${T('aiNote')}</p><button class="resume" data-do="resume">${T('resume')}</button>${doorList(r.doors, v.field)}`; buzz();
  } catch (e) {
    if (!box.isConnected) return; const known = TEXT.en[e.message] ? e.message : 'aiFail';
    box.innerHTML = `<p class="asked">${esc(q)}</p><p class="reply">${T(known, { c: e.c || '?' })}</p><button class="btn" data-ask="${esc(q)}">${T('retry')}</button><button class="resume" data-do="resume">${T('resume')}</button>`;
  } finally { mineShot.busy = false; mineShot.lock = true; }
}

/* ================= questions, settings ================= */
VIEW.mine = () => {
  app.innerHTML = `<div class="page"><h1>${T('myTitle')}</h1>${cfg.server ? `<p class="fine" style="color:var(--soft);margin-top:4px">${T('myShared')}</p>` : ''}${mine.length ? mine.map(m => `<article><div class="row"><span class="pic" style="--wall:${field(m.field).wall}">${img(m.id)}</span><div><h2>${esc(m.q)}</h2><small>${esc(m.title)}</small></div></div><p>${esc(m.a)}</p><div class="acts"><button data-again="${m.k}">${T('goTo', { t: clock(m.t) })}</button><button data-del="${m.k}">${T('del')}</button></div></article>`).join('') : `<p style="margin-top:14px">${T('myEmpty')}</p>`}</div>`;
};
const MODELS = [['@cf/google/gemma-4-26b-a4b-it', 'Gemma 4 26B'], ['@cf/aisingapore/gemma-sea-lion-v4-27b-it', 'SEA-LION v4 27B']];
VIEW.settings = () => {
  const inp = (k, l, pw) => `<label>${l}<input data-cfg="${k}" value="${esc(cfg[k])}" autocomplete="off" autocapitalize="off" spellcheck="false" ${pw ? 'type="password"' : ''}></label>`;
  app.innerHTML = `<div class="page"><h1>${T('setTitle')}</h1>
    <section><h2>${T('appLang')}</h2>${seg('lang', cfg.lang, [['ta', 'தமிழ்'], ['en', 'English']], T('appLang'))}</section>
    <section><h2>${T('setupHead')}</h2>${cfg.server ? `<p>${T('connected', { u: esc(cfg.server.replace('https://', '').slice(0, 12)) + '…' })}</p><div class="do"><button class="btn" data-test="1">${T('test')}</button><button class="btn line" data-do="disconnect">${T('disconnect')}</button><output id="o"></output></div>` : `<p>${T('setupHelp')}</p><form data-form="setup"><label>${T('setupLabel')}<input name="q" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="yaadhum:…"></label><button class="btn">${T('connect')}</button></form>`}</section>
    ${cfg.server ? '' : `<section><h2>${T('directHead')}</h2><p>${T('directHelp')}</p>${inp('yt', T('ytKey'), 1)}${inp('acct', T('acct'))}${inp('token', T('token'), 1)}<label>${T('model')}<select data-cfg="model">${MODELS.map(m => `<option value="${m[0]}"${m[0] === cfg.model ? ' selected' : ''}>${m[1]}</option>`).join('')}</select></label><div class="do"><button class="btn" data-test="1">${T('test')}</button><output id="o"></output></div></section>`}
    <section><p class="say">${T('slogan')}</p><p style="margin-top:14px">${T('meaning')}</p></section></div>`;
};
async function test(btn) {
  const o = $('#o'), out = []; o.className = ''; o.textContent = '…'; btn.disabled = true; let bad = false;
  if (hasYt()) try { await yt('videos', { part: 'contentDetails', id: 'e-P5IFTqB98' }); out.push(T('okYt')); } catch (e) { bad = true; out.push(T(TEXT.en[e.message] ? e.message : 'offline')); }
  if (hasAi()) try { await chat([{ role: 'user', content: 'Reply with the single word OK.' }], 20); out.push(T('okAi')); } catch (e) { bad = true; out.push(T(TEXT.en[e.message] ? e.message : 'aiFail', { c: e.c || '?' })); }
  o.className = bad ? 'bad' : ''; o.textContent = [...new Set(out)].join('. ').replace(/\.+\s*\./g, '.'); btn.disabled = false;
}
function connect(s) {
  try {
    const j = JSON.parse(atob(/yaadhum:([\w+/=-]+)/.exec(s)[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (!/^https:\/\/[a-z0-9]+\.lambda-url\.[a-z0-9-]+\.on\.aws$/.test(j.u) || !j.c) throw 0;
    cfg.server = j.u; cfg.code = j.c; saveCfg(); lib.at = 0; toast(T('connected', { u: 'AWS' })); restore(); refreshLibrary(); sync(); return true;
  } catch (e) { toast(T('badCode')); return false; }
}

/* ================= taps ================= */
function openShared(text) {
  if (/yaadhum:/.test(text)) { connect(text); if (stack.length) render(); return; }
  const id = videoId(text); if (!id) return toast(T('badLink'));
  if (!stack.length || stack[0].name === 'enter') stack = [{ name: 'home' }]; if (now().name === 'watch') stack.pop();
  const known = pool().find(v => v.id === id); go('watch', known || { id, title: '', by: '' }); fly(null, id);
}
document.addEventListener('submit', e => {
  e.preventDefault(); const q = e.target.elements.q.value, k = e.target.dataset.form; if (document.activeElement) document.activeElement.blur();
  if (k === 'find') find(q); else if (k === 'own') submit(q); else if (connect(q)) render();
});
document.addEventListener('input', e => { const t = e.target; if (t.id === 'q') return live(t.value); const k = t.dataset && t.dataset.cfg; if (k) { cfg[k] = t.value.trim(); saveCfg(); if (k === 'yt') lib.at = 0; } });
document.addEventListener('change', e => { if (e.target.dataset && e.target.dataset.len !== undefined) { cfg.len = +e.target.value; saveCfg(); render(); } });
document.addEventListener('click', e => {
  const b = e.target.closest('[data-tab],[data-house],[data-q],[data-play],[data-do],[data-ask],[data-door],[data-again],[data-del],[data-lang],[data-vlang],[data-test],[data-out],[data-past],[data-reel]'); if (!b) return;
  const d = b.dataset, k = cfg.lang === 'ta' ? 0 : 1;
  if (d.tab) return reset(['home', 'search', 'mine', 'settings'][d.tab]);
  if (d.house) { const f = field(d.house), door = $('.door', b) || $('.mini', b.parentNode); return openDoor(door, f, () => go('field', f.id)); }
  if (d.q) { const [f, i] = d.q.split(':'), q = field(f).qs[i]; return go('results', { title: q[k], words: q[2], field: f }); }
  if (d.play) return play(shown[d.play], b.closest('.card') || b);
  if (d.ask) return submit(d.ask);
  if (d.door) { const x = doorBox[d.door], f = field(x.field); b.classList.add('ajar'); return void sleep(260).then(() => openDoor($('.dr', b), f, () => go('results', x))); }
  if (d.again) { const m = mine.find(x => x.k == d.again); return play({ id: m.id, title: m.title, by: m.by, field: m.field, lang: m.lang, start: m.t }, b.closest('article')); }
  if (d.del) { mine = mine.filter(x => x.k != d.del); store.set('mine', mine); sync(); return render(); }
  if (d.lang) { cfg.lang = d.lang; saveCfg(); return render(); }
  if (d.vlang) { cfg.vlang = d.vlang; saveCfg(); const y = scrollY; render(); return scrollTo(0, y); }
  if (d.test) return test(b);
  if (d.out) return phone.call('open', { url: d.out });
  if (d.past) return find(d.past);
  if (d.reel) return spin(+d.reel);
  switch (d.do) {
    case 'enter': return openDoor($$('.porch .house .door')[1], MAIN, () => reset('home'));
    case 'back': return goBack();
    case 'reload': return render();
    case 'next': return deck.next();
    case 'ride': return ride();
    case 'spin': return spin();
    case 'mix': return go('results', { title: mixed[0][cfg.lang] + ' + ' + mixed[1][cfg.lang], words: mixed[0].en + ' and ' + mixed[1].en, pair: mixed.map(f => f.id) });
    case 'all': return find($('#q').value);
    case 'mic': return mic(find);
    case 'mic2': return mic(t => { const i = $('#own'); if (i) i.value = t; });
    case 'ask': return b.disabled ? 0 : (b.disabled = true, openAsk().finally(() => { b.disabled = false; }));
    case 'redraw': shot.clear(); b.hidden = true; return;
    case 'resume': return closeAsk();
    case 'again': uncover(); player.seekTo(0); return player.playVideo();
    case 'disconnect': cfg.server = cfg.code = ''; saveCfg(); return render();
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { store.set('hist', hist); store.set('seen', seen); } else refreshLibrary(); });
go('enter'); phone.call('ready').catch(() => {}); restore(); refreshLibrary(); sync();
