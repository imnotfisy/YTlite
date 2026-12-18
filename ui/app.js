'use strict';
/* YTlite frontend. No frameworks, no CDNs: everything animates with CSS, WAAPI and canvas. */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const root = document.documentElement;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const EASE = 'cubic-bezier(.2,.7,.2,1)';
const motionDuration = (ms) => cfg.reduce || matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms;

/* ---------------------------------------------------------------- icons */
const ICONS = {
  home: '<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  game: '<path d="M6 12h4m-2-2v4m7-1h.01M18 11h.01"/><path d="M17.3 5H6.7a4 4 0 0 0-3.9 3.1l-1.6 7A3 3 0 0 0 4.1 19c.8 0 1.5-.4 2-1l1.4-2h9l1.4 2c.5.6 1.2 1 2 1a3 3 0 0 0 2.9-3.9l-1.6-7A4 4 0 0 0 17.3 5z"/>',
  tech: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
  sci: '<path d="M10 2v7.3L4.5 19a2 2 0 0 0 1.7 3h11.6a2 2 0 0 0 1.7-3L14 9.3V2M8.5 2h7M7 16h10"/>',
  movie: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4M3 12h18M3 16h4M17 8h4M17 16h4"/>',
  news: '<path d="M4 22h14a2 2 0 0 0 2-2V7l-4-4H8a2 2 0 0 0-2 2v2M4 22a2 2 0 0 1-2-2V10h4M10 8h4M10 12h6M10 16h6"/>',
  hist: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  play: '<path class="f" d="M7 4.5v15l13-7.5z"/>',
  pause: '<path class="f" d="M6 4h4.2v16H6zM13.8 4H18v16h-4.2z"/>',
  replay: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/>',
  volH: '<path class="f" d="M3 9v6h4l5 4V5L7 9z"/><path d="M16 8.5a5 5 0 0 1 0 7M18.8 5.7a9 9 0 0 1 0 12.6"/>',
  volL: '<path class="f" d="M3 9v6h4l5 4V5L7 9z"/><path d="M16 8.5a5 5 0 0 1 0 7"/>',
  volX: '<path class="f" d="M3 9v6h4l5 4V5L7 9z"/><path d="M16 9l5 6M21 9l-5 6"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  mini: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><rect class="f" x="12" y="11" width="7" height="6" rx="1.2"/>',
  expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path class="f" d="M12 2l2.4 2.1 3.2-.3 1 3 2.8 1.7-1 3 1 3-2.8 1.7-1 3-3.2-.3L12 22l-2.4-2.1-3.2.3-1-3-2.8-1.7 1-3-1-3 2.8-1.7 1-3 3.2.3z"/><path d="M8.5 12l2.4 2.4L15.5 9.5" style="stroke:#0a0a12;stroke-width:2.2;fill:none"/>',
  bolt: '<path d="M4 14l9-12v7h7l-9 12v-7z"/>',
  subs: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M7 4h10M5 6h14M10.5 11.5v5l4-2.5z"/>',
  dl: '<path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M4 20h16"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.2 4.2-6 8-6s7 1.8 8 6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-5M12 8h.01"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  folder: '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  later: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5M9 2h6"/>',
  list: '<path d="M3 6h12M3 12h12M3 18h8M18 14v6l4-3z"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  pip: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect class="f" x="12" y="12" width="7" height="5" rx="1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.7 7L3 21l2-5.5A8 8 0 1 1 21 12z"/>',
  text: '<path d="M4 6h16M4 11h16M4 16h10"/>',
};
const ic = (n, extra = '') => `<svg class="ic ${extra}" viewBox="0 0 24 24">${ICONS[n]}</svg>`;
const icf = (n) => ic(n);

/* ---------------------------------------------------------------- settings */
const cfg = Object.assign({ ambient: false, reduce: false, sb: true, autonext: true, quality: 1080, vol: 1 },
  JSON.parse(localStorage.getItem('ytb_cfg') || '{}'));
const saveCfg = () => localStorage.setItem('ytb_cfg', JSON.stringify(cfg));
function applyCfg() {
  document.body.classList.toggle('reduce', cfg.reduce);
  stage.classList.toggle('amb-on', cfg.ambient);
}
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};

/* ---------------------------------------------------------------- formatting */
const fmtT = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0');
};
const fmtN = (n) => {
  if (n == null) return '';
  const f = (v, u) => (v >= 100 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '')) + u;
  return n >= 1e9 ? f(n / 1e9, 'B') : n >= 1e6 ? f(n / 1e6, 'M') : n >= 1e3 ? f(n / 1e3, 'K') : String(n);
};
const fmtDate = (d) => (d && d.length === 8 ? new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '');
const hueOf = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

/* ---------------------------------------------------------------- bridge to Rust */
let rid = 0;
const pending = new Map();
window.__rx = (m) => {
  const p = pending.get(m.id);
  if (!p) return;
  pending.delete(m.id);
  m.ok ? p.res(m.data) : p.rej(new Error(m.err));
};
function call(cmd, args = {}) {
  if (!window.ipc) return mockCall(cmd, args); // plain-browser preview
  return new Promise((res, rej) => {
    const id = ++rid;
    pending.set(id, { res, rej });
    window.ipc.postMessage(JSON.stringify({ ...args, cmd, _r: id })); // _r: request id (args may carry their own "id")
  });
}
function mockCall(cmd, a) {
  if (cmd === 'take_import') return Promise.resolve(null);
  if (cmd === 'setup_status') return Promise.resolve({ ytdlp: true, ffmpeg: true, welcome: true });
  const ids = ['dQw4w9WgXcQ', 'jfKfPfyJRdk', '9bZkp7q19f0', 'kJQP7kiw5Fk', 'JGwWNGJdvx8', 'fJ9rUzIMcZQ', 'RgKAFK5djSk', 'OPf0YbXqDm0', '60ItHLz5WEA', 'hT_nvWreIhg', 'CevxZvSJLk8', 'YQHsXMglC9A'];
  const wait = (ms, v) => new Promise((r, j) => setTimeout(() => (v instanceof Error ? j(v) : r(v)), ms));
  if (cmd === 'search') {
    const items = Array.from({ length: a.count || 24 }, (_, i) => {
      const id = ids[(i + (a.start || 0)) % ids.length];
      return { id, title: `${a.q} - sample video number ${i + 1 + (a.start || 0)} with a reasonably long title`, channel: ['Lofi Girl', 'Fireship', 'Veritasium', 'Kurzgesagt'][i % 4], duration: 120 + i * 97, views: 1200 * (i + 3) * 311, verified: i % 3 === 0, live: false, thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
    });
    return wait(700, { items, next: (a.start || 0) + items.length });
  }
  if (cmd === 'info') {
    return wait(900, { id: a.id, title: 'Sample video: the quick brown fox jumps over the lazy dog', channel: 'Preview Channel', subs: 1234567, views: 9876543, likes: 123456, date: '20240115', duration: 5,
      description: 'Preview description.\n0:00 Intro\n0:02 Middle\nThis is only shown when running in a plain browser.', thumb: `https://i.ytimg.com/vi/${a.id}/mqdefault.jpg`, video: [], audio: null,
      progressive: { url: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4', h: 360 }, chapters: [{ t: 0, e: 2, title: 'Intro' }, { t: 2, e: 5, title: 'Middle' }] });
  }
  const demo = location.search.includes('demo');
  if (cmd === 'auth_state') return wait(30, demo ? { signed: true, name: 'Alex Morgan', handle: '@alexmorgan', photo: '' } : { signed: false });
  if (cmd === 'feed') return mockCall('search', { ...a, q: a.kind === 'subs' ? 'subscriptions' : 'recommended for you' });
  if (cmd === 'dl_list') {
    const t = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
    return wait(30, { max: 10, bytes: demo ? 412e6 : 0, dir: 'C:\\Users\\you\\AppData\\Local\\ytblock\\downloads', ffmpeg: true,
      items: demo ? [{ id: 'dQw4w9WgXcQ', title: 'Rick Astley - Never Gonna Give You Up (Official Video)', channel: 'Rick Astley', duration: 213, height: 720, size: 98e6, thumb: t('dQw4w9WgXcQ'), url: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4', date: '20091025', views: 1.8e9 },
        { id: 'jfKfPfyJRdk', title: 'lofi hip hop radio - beats to relax/study to', channel: 'Lofi Girl', duration: 3600, height: 720, size: 210e6, thumb: t('jfKfPfyJRdk'), url: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4' },
        { id: '9bZkp7q19f0', title: 'PSY - GANGNAM STYLE', channel: 'officialpsy', duration: 253, height: 720, size: 104e6, thumb: t('9bZkp7q19f0'), url: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4' }] : [],
      active: demo ? [{ id: 'kJQP7kiw5Fk', pct: 42, speed: '3.1 MB/s', eta: '0:41', meta: { title: 'Luis Fonsi - Despacito ft. Daddy Yankee', channel: 'Luis Fonsi', duration: 282, thumb: t('kJQP7kiw5Fk') } }] : [] });
  }
  return wait(10, true);
}

/* ---------------------------------------------------------------- toasts */
function toast(msg, ms = 2600) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 450); }, ms);
}

/* ---------------------------------------------------------------- cards */
const DATA = {};
const pos = store.get('ytb_pos', {});
let hist = store.get('ytb_hist', []);

function cardHTML(v) {
  DATA[v.id] = v;
  const p = pos[v.id] && v.duration ? clamp(pos[v.id] / v.duration, 0, 1) : 0;
  const ch = (v.channel || '?').trim();
  return `<a class="card" href="#/watch/${v.id}" data-id="${v.id}" style="--ch:${hueOf(v.channel || v.id)}">
    <div class="thumb"><img alt="" decoding="async" src="${esc(v.thumb)}">
      <button class="cq" data-q="${v.id}" title="Add to queue (Shift: play next)" aria-label="Add to queue">${ic('queue')}</button>
      <span class="dur ${v.live ? 'live' : ''}">${v.live ? 'LIVE' : fmtT(v.duration)}</span>
      ${p > 0.02 ? `<div class="prog"><i style="width:${p * 100}%"></i></div>` : ''}</div>
    <div class="meta"><div class="avatar" data-cid="${esc(v.cid || '')}">${esc(ch[0])}</div>
      <div class="txt"><h3>${esc(v.title)}</h3>
        <p class="chn">${esc(ch)}${v.verified ? ic('check') : ''}</p>
        <p class="st">${v.views != null ? fmtN(v.views) + ' views' : ''}</p></div></div></a>`;
}
const skelHTML = () => `<div class="card skel"><div class="thumb"></div><div class="meta"><div class="avatar" style="background:#1a1a28"></div><div class="txt" style="flex:1"><div class="l" style="width:90%"></div><div class="l" style="width:55%"></div></div></div></div>`;

function reveal(el, i) {
  el.animate(
    [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }],
    { duration: motionDuration(420), delay: motionDuration(Math.min(i, 12) * 28), easing: EASE, fill: 'backwards' });
}

document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('ld'); }, true);

/* ---------------------------------------------------------------- views + routing */
const views = { grid: $('#view-grid'), watch: $('#view-watch'), dl: $('#view-dl') };
const main = $('#main');
let curView = null;
function show(name) {
  const next = views[name];
  if (curView === next) return;
  const prev = curView;
  curView = next;
  // Finish any earlier transition before starting another navigation.
  for (const view of Object.values(views)) {
    view.getAnimations().forEach((a) => a.cancel());
    view.style.cssText = '';
    if (view !== prev && view !== next) view.classList.remove('on');
  }
  main.style.scrollBehavior = 'auto'; main.scrollTop = 0; main.style.scrollBehavior = '';
  if (prev) {
    prev.style.cssText = 'position:absolute;left:0;right:0;top:0;pointer-events:none';
    prev.animate([{ opacity: 1 }, { opacity: 0 }], { duration: motionDuration(120), easing: 'ease-out' })
      .finished.then(() => { if (curView !== prev) { prev.classList.remove('on'); prev.style.cssText = ''; } }).catch(() => {});
  }
  next.classList.add('on');
  next.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: motionDuration(320), delay: motionDuration(prev ? 90 : 0), easing: EASE, fill: 'backwards' });
}

const CATS = {
  music: ['Music', 'new music videos official'], gaming: ['Gaming', 'gaming highlights'], tech: ['Tech', 'tech reviews and news'],
  science: ['Science', 'science explained'], movies: ['Movies', 'movie trailers'], news: ['News', 'world news today'],
};
const NAV = [['home', 'Home', '#/home'], ['subs', 'Subscriptions', '#/subs'], ['music', 'Music', '#/cat/music'], ['game', 'Gaming', '#/cat/gaming'], ['tech', 'Tech', '#/cat/tech'],
  ['sci', 'Science', '#/cat/science'], ['movie', 'Movies', '#/cat/movies'], ['news', 'News', '#/cat/news'], ['hist', 'History', '#/history'], ['later', 'Watch later', '#/later'], ['list', 'Playlists', '#/playlists'], ['dl', 'Downloads', '#/downloads'], ['chart', 'Stats', '#/stats']];
$('#side .items').innerHTML = NAV.map(([i, t, h]) => (i === 'hist' ? '<div class="nav-sep"></div>' : '') + `<a class="nav" href="${h}" data-h="${h}">${ic(i)}<span>${t}</span></a>`).join('');

function setNav(hash) {
  $$('.nav').forEach((n) => n.classList.toggle('on', n.dataset.h === hash));
}

const G = { key: '', q: '', next: 0, busy: false, done: false, kind: '', rec: false, ti: 0 };
/* The account's "For you" feed ends after a while. When it does, carry on with videos from topics you watch, so the page never runs dry. */
function nextTopic() {
  if (!G.rec) return false;
  if (!G.topics) {
    const ch = [...new Set(hist.map((h) => h.channel).filter(Boolean))].slice(0, 8);
    G.topics = [...ch, 'trending videos', 'popular today', 'new releases this week', 'best videos of the month', 'documentary', 'live performance', 'tutorial', 'podcast highlights'];
  }
  if (G.ti >= G.topics.length) { G.ti = 0; G.cycle = (G.cycle || 0) + 1; }
  if (G.cycle > 2) return false;
  G.q = G.topics[G.ti++]; G.next = 0;
  return true;
}
const grid = $('#grid');

async function loadMore(first) {
  if (G.busy || G.done) return;
  G.busy = true;
  const key = G.key;
  if (first) { grid.innerHTML = Array.from({ length: 12 }, skelHTML).join(''); $('#empty').hidden = true; }
  try {
    const r = typeof G.q === 'object' ? await call('feed', { kind: G.q.feed, start: G.next, count: 20 }) : await call('search', { q: G.q, start: G.next, count: 20, f: window.SF });
    if (key !== G.key) return;
    G.next = r.next;
    if (!r.items.length && !nextTopic()) G.done = true;
    if (first) grid.innerHTML = '';
    const seen = new Set($$('.card', grid).map((c) => c.dataset.id));
    const items = r.items.filter((v) => !seen.has(v.id));
    const base = grid.children.length;
    grid.insertAdjacentHTML('beforeend', items.map(cardHTML).join(''));
    $$('.card', grid).slice(base).forEach((c, i) => reveal(c, i));
    if (first && !items.length) showEmpty('Nothing found', 'Try a different search.');
    requestAnimationFrame(() => { if (key === G.key && !G.done && $('#sentinel').getBoundingClientRect().top < innerHeight + 600) loadMore(false); }); // still room on screen: keep filling
  } catch (e) {
    if (key !== G.key) return;
    if (!first && nextTopic()) { G.busy = false; return setTimeout(() => loadMore(false), 300); }
    G.done = true;
    if (first) { grid.innerHTML = ''; if (/Sign in/.test(e.message)) showEmpty('Sign in to see this', 'Your recommendations and subscriptions appear here once you sign in.', '<button class="btn on" data-act="signin">Sign in with Google</button>'); else showEmpty('Couldn\'t load videos', e.message); } else toast(e.message);
  } finally { if (key === G.key) G.busy = false; }
}
function showEmpty(t, s, extra = '') {
  const el = $('#empty'); el.hidden = false;
  el.innerHTML = `<svg class="ic" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg><h2>${esc(t)}</h2><p>${esc(s)}</p>${extra ? `<div style="margin-top:16px">${extra}</div>` : ''}`;
}
new IntersectionObserver((en) => { if (en[0].isIntersecting && G.kind !== 'history' && grid.children.length && !$('.skel', grid)) loadMore(false); }, { root: main, rootMargin: '600px' }).observe($('#sentinel'));

function openGrid(kind, key, title, sub, q) {
  show('grid');
  Object.assign(G, { key, kind, q, next: 0, busy: false, done: false, rec: !!(q && q.feed === 'rec'), ti: 0, topics: null, cycle: 0 });
  $('#gridTitle').textContent = title;
  $('#gridSub').textContent = sub || '';
  $('#clearHist').hidden = kind !== 'history'; { const ga = $('#gridActions'); if (ga) ga.innerHTML = ''; }
  document.title = title + ' · YTlite';
  // restart the underline animation
  const h = $('#gridTitle'); h.style.animation = 'none'; void h.offsetWidth; h.style.animation = '';
  if (kind === 'history') {
    $('#empty').hidden = hist.length > 0;
    if (!hist.length) showEmpty('No history yet', 'Videos you watch will show up here.');
    grid.innerHTML = hist.map(cardHTML).join('');
    $$('.card', grid).forEach((c, i) => reveal(c, i));
    G.done = true;
  } else loadMore(true);
}

async function route() {
  const hash = location.hash || '#/home';
  const [, kind, ...rest] = hash.split('/');
  const arg = decodeURIComponent(rest.join('/'));
  closeMenus();
  if (!navigator.onLine && !['watch', 'downloads', 'history', 'ytlite-news'].includes(kind)) { location.replace('#/downloads'); return; }
  if (kind === 'watch') { setNav(''); return routeWatch(arg); }
  leaveWatch();
  if (kind === 'downloads') { setNav(hash); return openDownloads(); }
  if (window.XR && XR[kind]) { setNav(hash); return XR[kind](arg, rest); }
  if (kind === 'search') { setNav(''); $('#q').value = arg; return openGrid('search', 's:' + arg + JSON.stringify(window.SF || {}), `Results for “${arg}”`, '', arg); }
  if (kind === 'cat' && CATS[arg]) { setNav(hash); return openGrid('cat', 'c:' + arg, CATS[arg][0], 'Fresh picks', CATS[arg][1]); }
  if (kind === 'history') { setNav(hash); return openGrid('history', 'h', 'History', `${hist.length} videos`, ''); }
  if (kind === 'subs') { setNav(hash); return openGrid('subs', 'subs', 'Subscriptions', 'Latest from channels you follow', { feed: 'subs' }); }
  setNav('#/home');
  if (AUTH.signed) return openGrid('home', 'home:rec', 'For you', 'Recommended by your account', { feed: 'rec' });
  openGrid('home', 'home', 'Discover', 'Popular right now', 'popular videos today');
}
addEventListener('hashchange', route);

document.addEventListener('click', (e) => {
  const a = e.target.closest('a.card, a.rrow');
  if (!a) return;
  const t = a.querySelector('.thumb');
  if (t) { const r = t.getBoundingClientRect(); S.flip = { l: r.left, t: r.top, w: r.width, h: r.height, rad: parseFloat(getComputedStyle(t).borderTopLeftRadius) }; }
});
$('#searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('#q').value.trim();
  if (q) { location.hash = '#/search/' + encodeURIComponent(q); $('#q').blur(); }
});
$('#clearHist').addEventListener('click', () => { hist = []; store.set('ytb_hist', hist); openGrid('history', 'h', 'History', '0 videos', ''); });

/* ---------------------------------------------------------------- stage (the persistent player) */
const stage = $('#stage'), v = $('#v'), a = $('#a'), ph = $('#ph'), poster = $('#poster');
const S = { mode: 'hidden', rect: null, anim: null, flip: null };
const P = { id: null, info: null, split: false, qh: 0, userPaused: false, drag: false, segs: [], related: [], retried: false, started: false, muted: false, rate: 1, tok: 0 };

function targetRect() {
  if (S.mode === 'watch') { const r = ph.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height, rad: 22 }; }
  if (S.mode === 'mini') { const w = clamp(innerWidth * 0.3, 280, 400), h = (w * 9) / 16; return { l: innerWidth - w - 26, t: innerHeight - h - 26, w, h, rad: 18 }; }
  return null;
}
function layoutStage(from) {
  if (document.fullscreenElement === stage) return;
  const r = targetRect();
  if (!r) return;
  stage.style.cssText = `left:${r.l}px;top:${r.t}px;width:${r.w}px;height:${r.h}px`;
  const prev = from || null;
  S.rect = r;
  if (prev) {
    S.anim?.cancel();
    const f = (q) => ({ left: q.l + 'px', top: q.t + 'px', width: q.w + 'px', height: q.h + 'px', borderRadius: (q.rad ?? 22) + 'px' });
    S.anim = stage.animate([f(prev), f(r)], { duration: motionDuration(720), easing: 'cubic-bezier(.2,.95,.2,1)' });
    S.anim.finished.then(() => (S.anim = null)).catch(() => {});
  }
}
function setMode(m, from) {
  const prev = S.mode;
  if (!from && S.rect && prev !== 'hidden') from = S.rect;
  S.mode = m;
  stage.classList.toggle('mini', m === 'mini');
  stage.classList.toggle('hidden', m === 'hidden');
  if (m !== 'hidden') layoutStage(from);
  if (m === 'hidden') S.rect = null;
}
main.addEventListener('scroll', () => { if (S.mode === 'watch') layoutStage(); }, { passive: true });
addEventListener('resize', () => layoutStage());
new ResizeObserver(() => { if (S.mode === 'watch') layoutStage(); }).observe(ph);
/* Fullscreen can't animate the stage itself (the browser pins its size), so the inner frame is flown between the small rect and the full screen. */
function fsAnim(entering) {
  const fr = stage.querySelector('.frame'), r = S.rect;
  if (!fr || !r || !motionDuration(1)) return;
  const vw = innerWidth, vh = innerHeight;
  const small = `translate(${r.l}px, ${r.t}px) scale(${r.w / vw}, ${r.h / vh})`;
  const big = `translate(${-r.l}px, ${-r.t}px) scale(${vw / r.w}, ${vh / r.h})`;
  const rad = entering ? [`${(r.rad ?? 22) * (vw / r.w)}px`, '0px'] : ['0px', getComputedStyle(fr).borderRadius];
  fr.getAnimations().forEach((x) => x.cancel());
  fr.animate(entering ? [{ transform: small, borderRadius: rad[0] }, { transform: 'none', borderRadius: rad[1] }] : [{ transform: big, borderRadius: rad[0] }, { transform: 'none', borderRadius: rad[1] }],
    { duration: entering ? 520 : 460, easing: 'cubic-bezier(.2,.95,.2,1)' });
}
document.addEventListener('fullscreenchange', () => { const entering = !!document.fullscreenElement; if (!entering) { stage.style.cssText = ''; layoutStage(); } fsAnim(entering); window.ipc && window.ipc.postMessage(JSON.stringify({ cmd: 'win', op: document.fullscreenElement ? 'fs-on' : 'fs-off' })); renderCtl(); });

/* ---- player core */
const master = v; // video element is the clock; audio follows it in split mode
function resetPlayer() {
  P.tok++;
  v.pause(); a.pause();
  v.removeAttribute('src'); a.removeAttribute('src'); v.load(); a.load();
  Object.assign(P, { info: null, split: false, userPaused: false, segs: [], related: [], retried: false, started: false, drag: false });
  stage.classList.remove('playing', 'started', 'paused', 'busy', 'failed');
  $('#upnext').classList.remove('show'); clearTimeout(unTimer);
  $('#segs').innerHTML = ''; $('#chs').innerHTML = '';
  $('.bar .played').style.width = '0'; $('.bar .buf').style.width = '0';
  renderCtl();
}
function pickQuality(list) {
  const ok = list.filter((x) => x.h <= cfg.quality);
  return (ok.length ? ok[ok.length - 1] : list[0]) || null;
}
function startMedia(info) {
  P.info = info;
  PLAY_DIAG.mediaAt = performance.now();
  $('#fsTitle').textContent = info.title || '';
  $('#fsChannel').textContent = info.channel || '';
  P.split = !!(info.video.length && info.audio);
  v.muted = P.split ? true : P.muted;
  a.muted = P.muted; a.volume = v.volume = cfg.vol; v.playbackRate = a.playbackRate = P.rate;
  let src;
  if (P.split) { const q = initialQuality(info); P.qh = q.h; src = q.url; a.src = info.audio; }
  else if (info.progressive) { P.qh = info.progressive.h; src = info.progressive.url; }
  else { const q = pickQuality(info.video); P.qh = q.h; src = q.url; }
  const resume = cfg.resume !== false && pos[info.id] > 8 && pos[info.id] < info.duration - 15 ? pos[info.id] : 0;
  v.src = src;
  v.addEventListener('loadedmetadata', () => { if (resume) seek(resume); play(); }, { once: true });
  buildQualityMenu(); buildSpeedMenu();
  $('#chs').innerHTML = (info.chapters || []).filter((c) => c.t > 0.5).map((c) => `<i style="left:${(c.t / info.duration) * 100}%"></i>`).join('');
  stage.classList.add('busy');
  renderCtl();
}
async function play() { P.userPaused = false; try { await v.play(); } catch { stage.classList.remove('busy'); stage.classList.add('paused'); } }
function pause() { P.userPaused = true; v.pause(); a.pause(); }
function toggle(burst = true) {
  if (!P.info) return;
  if (v.ended) { seek(0); play(); } else v.paused ? play() : pause();
  if (burst) doBurst(v.paused ? 'pause' : 'play');
}
function seek(t) {
  const d = P.info?.duration || v.duration || 0;
  t = clamp(t, 0, d || t);
  v.currentTime = t;
  if (P.split) a.currentTime = t;
}
function doBurst(icon) {
  const b = $('.burst'); b.innerHTML = icf(icon);
  b.classList.remove('go'); void b.offsetWidth; b.classList.add('go');
}
function ripple(side) { const r = $('.ripple.' + side); r.classList.remove('go'); void r.offsetWidth; r.classList.add('go'); }
function setVol(x) {
  cfg.vol = clamp(x, 0, 1); saveCfg();
  v.volume = a.volume = cfg.vol;
  if (cfg.vol > 0 && P.muted) setMute(false);
  renderCtl();
}
function setMute(m) { P.muted = m; a.muted = m; v.muted = P.split ? true : m; renderCtl(); }
function setRate(r) { P.rate = r; v.playbackRate = a.playbackRate = r; $('#cSpeed').textContent = (r === 1 ? '1' : r) + '×'; buildSpeedMenu(); }
function setQuality(h) { return changeStreamQuality(h, false); }
function changeStreamQuality(h, automatic = false) {
  if (!P.split || h === P.qh) return;
  const f = P.info.video.find((x) => x.h === h); if (!f) return;
  const cur = v.currentTime, was = !v.paused;
  P.qh = h; stage.classList.add('busy'); a.pause();
  v.src = f.url;
  v.addEventListener('loadedmetadata', () => { v.currentTime = cur; a.currentTime = cur; if (was) play(); stage.classList.remove('busy'); }, { once: true });
  if (automatic) { PLAY_DIAG.lastAdjust = performance.now(); }
  else { cfg.quality = h; saveCfg(); }
  buildQualityMenu(); toast(`Quality: ${h}p`);
}

/* media events */
v.addEventListener('playing', () => {
  stage.classList.add('playing', 'started'); stage.classList.remove('busy', 'paused', 'failed'); P.started = true;
  if (P.split && !P.userPaused) { if (Math.abs(a.currentTime - v.currentTime) > 0.1) a.currentTime = v.currentTime; a.play().catch(() => {}); }
  addHistory(); renderCtl();
});
v.addEventListener('pause', () => { stage.classList.remove('playing'); if (P.started) stage.classList.add('paused'); a.pause(); renderCtl(); });
v.addEventListener('waiting', () => { stage.classList.add('busy'); if (P.split) a.pause(); });
v.addEventListener('canplay', () => stage.classList.remove('busy'));
v.addEventListener('seeked', () => { if (P.split) a.currentTime = v.currentTime; });
v.addEventListener('ended', onEnded);
v.addEventListener('error', async () => {
  if (!P.info) return;
  if (!P.retried) { // stream URLs expire: fetch fresh ones once and resume
    P.retried = true; const t = v.currentTime, id = P.info.id, tok = P.tok;
    try {
      VIDEO_CACHE.delete(id);
      const info = await videoInfo(id);
      if (tok !== P.tok) return;
      const keep = { retried: true }; startMedia(info); Object.assign(P, keep);
      v.addEventListener('loadedmetadata', () => seek(t), { once: true });
      return;
    } catch { /* fall through */ }
  }
  fail('Playback error', 'This stream could not be played.');
});
function fail(t, s) {
  stage.classList.remove('busy'); stage.classList.add('failed');
  const err = $('#perr'); err.innerHTML = `<div><b>${esc(t)}</b>${esc(s)}<p><button class="btn" type="button">Try again</button></p></div>`;
  err.querySelector('button').onclick = (e) => {
    e.stopPropagation(); const id = P.id; if (!id) return;
    VIDEO_CACHE.delete(id); resetPlayer(); P.id = null; routeWatch(id);
  };
}

function addHistory() {
  const i = P.info; if (!i) return;
  hist = [{ id: i.id, title: i.title, channel: i.channel, duration: i.duration, views: i.views, thumb: DATA[i.id]?.thumb || `https://i.ytimg.com/vi/${i.id}/mqdefault.jpg`, verified: DATA[i.id]?.verified }, ...hist.filter((h) => h.id !== i.id)].slice(0, 200);
  store.set('ytb_hist', hist);
}

/* up next */
let unTimer = 0;
function onEnded() {
  stage.classList.remove('playing'); stage.classList.add('paused');
  if (P.id) delete pos[P.id], store.set('ytb_pos', pos);
  if (window.onVideoEnd?.(P.id)) { renderCtl(); return; }
  const nx = P.related[0];
  if (cfg.autonext && nx && S.mode !== 'hidden') {
    $('#unTitle').textContent = nx.title;
    const u = $('#upnext'); u.classList.remove('show'); void u.offsetWidth; u.classList.add('show');
    unTimer = setTimeout(() => { u.classList.remove('show'); location.hash = '#/watch/' + nx.id; }, 6000);
  }
  renderCtl();
}
$('#unCancel').addEventListener('click', (e) => { e.stopPropagation(); clearTimeout(unTimer); $('#upnext').classList.remove('show'); });

/* ---- controls */
function renderCtl() {
  const paused = v.paused || v.ended;
  $('#cPlay').innerHTML = icf(v.ended ? 'replay' : paused ? 'play' : 'pause');
  $('#mPlay').innerHTML = icf(paused ? 'play' : 'pause');
  const vol = P.muted ? 0 : cfg.vol;
  $('#cMute').innerHTML = icf(vol === 0 ? 'volX' : vol < 0.5 ? 'volL' : 'volH');
  const sl = $('#cVol'); sl.value = vol; sl.style.setProperty('--p', vol * 100 + '%');
  $('#cMini').innerHTML = icf('mini'); $('#cFull').innerHTML = icf('full');
  $('#mExpand').innerHTML = icf('expand'); $('#mClose').innerHTML = icf('close');
  $('#cQual').textContent = P.split ? P.qh + 'p' : P.qh ? P.qh + 'p' : 'HD';
}
const mkMenu = (el, items, cur, fn) => {
  el.innerHTML = items.map(([val, lab]) => `<button data-v="${val}" class="${val == cur ? 'on' : ''}">${lab}</button>`).join('');
  $$('button', el).forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); fn(b.dataset.v); closeMenus(); }));
};
function buildSpeedMenu() { mkMenu($('#mSpeed'), [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((x) => [x, x === 1 ? 'Normal' : x + '×']), P.rate, (x) => setRate(+x)); }
function buildQualityMenu() {
  const list = P.split ? [...P.info.video].reverse().map((q) => [q.h, q.h + 'p']) : [[P.qh, (P.qh || 'Auto') + 'p']];
  mkMenu($('#mQual'), list, P.qh, (x) => { PLAY_DIAG.manual = true; setQuality(+x); });
}
function closeMenus() { $$('.menu.open').forEach((m) => m.classList.remove('open')); }
$('#cSpeed').addEventListener('click', (e) => { e.stopPropagation(); const m = $('#mSpeed'), o = m.classList.contains('open'); closeMenus(); m.classList.toggle('open', !o); });
$('#cQual').addEventListener('click', (e) => { e.stopPropagation(); const m = $('#mQual'), o = m.classList.contains('open'); closeMenus(); m.classList.toggle('open', !o); });
$('#cPlay').addEventListener('click', (e) => { e.stopPropagation(); toggle(false); });
$('#mPlay').addEventListener('click', (e) => { e.stopPropagation(); toggle(false); });
$('#cMute').addEventListener('click', (e) => { e.stopPropagation(); setMute(!P.muted); });
$('#cVol').addEventListener('input', (e) => { e.stopPropagation(); setVol(+e.target.value); });
$('#cFull').addEventListener('click', (e) => { e.stopPropagation(); toggleFull(); });
$('#cMini').addEventListener('click', (e) => { e.stopPropagation(); location.hash = '#/home'; });
$('#mExpand').addEventListener('click', (e) => { e.stopPropagation(); if (P.id) location.hash = '#/watch/' + P.id; });
$('#mClose').addEventListener('click', (e) => { e.stopPropagation(); P.id = null; resetPlayer(); setMode('hidden'); });
$('.ctl').addEventListener('click', (e) => e.stopPropagation());
function toggleFull() { document.fullscreenElement ? document.exitFullscreen() : stage.requestFullscreen().catch(() => {}); }

/* click = play/pause, double-click sides = ±10s, double-click centre = fullscreen */
let clickT = 0;
$('.frame').addEventListener('click', (e) => {
  if (S.mode === 'mini' || !P.info) return;
  closeMenus();
  clearTimeout(clickT);
  clickT = setTimeout(() => toggle(), 230);
});
$('.frame').addEventListener('dblclick', (e) => {
  if (S.mode === 'mini' || !P.info) return;
  clearTimeout(clickT);
  const r = stage.getBoundingClientRect(), x = (e.clientX - r.left) / r.width;
  if (x < 0.33) { seek(v.currentTime - 10); ripple('l'); } else if (x > 0.67) { seek(v.currentTime + 10); ripple('r'); } else toggleFull();
});
let idleT = 0;
stage.addEventListener('pointermove', () => {
  stage.classList.add('show-ctl'); stage.classList.remove('hide-cursor'); clearTimeout(idleT);
  idleT = setTimeout(() => { stage.classList.remove('show-ctl'); if (!v.paused) stage.classList.add('hide-cursor'); }, 2600);
});
stage.addEventListener('pointerleave', () => { clearTimeout(idleT); stage.classList.remove('show-ctl'); });

/* scrub bar */
const track = $('#track'), bar = $('.bar', track), tip = $('#tip');
const dur = () => P.info?.duration || v.duration || 0;
const chapterAt = (t) => (P.info?.chapters || []).find((c) => t >= c.t && t < c.e);
function frac(e) { const r = bar.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); }
function scrubUI(f) {
  $('.bar .played').style.width = f * 100 + '%'; $('.thumbdot').style.left = f * 100 + '%';
  $('#tCur').textContent = fmtT(f * dur());
}
track.addEventListener('pointermove', (e) => {
  const f = frac(e), t = f * dur();
  tip.style.left = f * 100 + '%'; $('#tipT').textContent = fmtT(t); $('#tipC').textContent = chapterAt(t)?.title || '';
  if (P.drag) scrubUI(f);
});
track.addEventListener('pointerdown', (e) => { track.setPointerCapture(e.pointerId); P.drag = true; track.classList.add('drag'); scrubUI(frac(e)); });
track.addEventListener('pointerup', (e) => { if (!P.drag) return; P.drag = false; track.classList.remove('drag'); seek(frac(e) * dur()); });

/* ui loop: progress, buffer, sponsor skip, audio sync, ambient glow */
const amb = $('#amb'), ambX = amb.getContext('2d');
let lastAmb = 0, lastSync = 0, lastSave = 0, lastSkip = -1;
function uiLoop(t) {
  requestAnimationFrame(uiLoop);
  if (S.mode === 'hidden' || !P.info) return;
  const d = dur(), cur = v.currentTime || 0;
  if (!P.drag && d) {
    const f = cur / d;
    $('.bar .played').style.width = f * 100 + '%'; $('.thumbdot').style.left = f * 100 + '%'; $('.mini-prog i').style.width = f * 100 + '%';
    $('#tCur').textContent = fmtT(cur);
    let be = 0; const b = v.buffered;
    for (let i = 0; i < b.length; i++) if (cur >= b.start(i) - 0.3 && cur <= b.end(i) + 0.3) be = b.end(i);
    $('.bar .buf').style.width = (be / d) * 100 + '%';
  }
  $('#tDur').textContent = fmtT(d);
  if (v.paused) return;
  if (cfg.sb) for (const s of P.segs) if (cur >= s.a && cur < s.b - 0.4 && lastSkip !== s.a) { lastSkip = s.a; seek(s.b); window.onSkip?.(s.b - s.a); toast(`Skipped ${s.c === 'sponsor' ? 'sponsor' : s.c}  ›› ${fmtT(s.b - s.a)}`); break; }
  if (P.split && t - lastSync > 250) { lastSync = t; if (Math.abs(a.currentTime - v.currentTime) > 0.25 && !a.seeking) a.currentTime = v.currentTime; }
  if (cfg.ambient && S.mode === 'watch' && t - lastAmb > 90 && v.readyState >= 2) { lastAmb = t; try { ambX.drawImage(v, 0, 0, 64, 36); } catch {} }
  if (t - lastSave > 5000 && P.id) { lastSave = t; pos[P.id] = cur; store.set('ytb_pos', pos); }
}

/* SponsorBlock: only the first 4 hex chars of the video-id hash are sent (k-anonymity) */
async function loadSegments(id, tok) {
  try {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id));
    const prefix = [...new Uint8Array(bytes)].slice(0, 2).map((b) => b.toString(16).padStart(2, '0')).join('');
    const cats = encodeURIComponent('["sponsor","selfpromo","interaction","intro","outro"]');
    const r = await fetch(`https://sponsor.ajay.app/api/skipSegments/${prefix}?categories=${cats}&actionTypes=${encodeURIComponent('["skip"]')}`);
    if (!r.ok || tok !== P.tok) return;
    const e = (await r.json()).find((x) => x.videoID === id);
    if (!e) return;
    P.segs = e.segments.map((s) => ({ a: s.segment[0], b: s.segment[1], c: s.category }));
    const d = dur();
    $('#segs').innerHTML = P.segs.map((s) => `<i class="seg ${s.c}" style="left:${(s.a / d) * 100}%;width:${((s.b - s.a) / d) * 100}%"></i>`).join('');
  } catch { /* offline or no segments */ }
}

/* ---------------------------------------------------------------- watch page */
function reveal_title(el, text) { el.textContent = text; el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: motionDuration(350), easing: EASE }); }
function relRow(v) {
  DATA[v.id] = DATA[v.id] || v;
  return `<a class="rrow card" href="#/watch/${v.id}" data-id="${v.id}" style="--ch:${hueOf(v.channel || v.id)}"><div class="thumb"><img alt="" src="${esc(v.thumb)}"><span class="dur">${v.live ? 'LIVE' : fmtT(v.duration)}</span></div>
    <div><h4>${esc(v.title)}</h4><p>${esc(v.channel)}</p><p>${v.views != null ? fmtN(v.views) + ' views' : ''}</p></div></a>`;
}
function leaveWatch() {
  if (S.mode === 'watch') {
    if (P.info && !v.ended) setMode('mini'); else { P.id = null; resetPlayer(); setMode('hidden'); }
  }
}
function linkTimes(text) {
  return esc(text).replace(/(^|\s)((?:\d{1,2}:)?\d{1,2}:\d{2})(?=\s|$|[.,)])/g, (m, p, t) => `${p}<a data-t="${t}">${t}</a>`);
}
const toSec = (t) => t.split(':').reduce((s, x) => s * 60 + +x, 0);

async function routeWatch(id) {
  const same = P.id === id && P.info;
  const flip = S.flip; S.flip = null;
  show('watch');
  clearTimeout(unTimer); $('#upnext').classList.remove('show');
  if (same) { setMode('watch'); window.onWatch?.(id); return; } // back from the mini player: setMode animates mini -> watch
  if (P.id) resetPlayer();
  P.id = id; const tok = P.tok; resetDiagnostics(id); window.onWatch?.(id);
  const k = DATA[id];
  poster.src = (window.localThumb && localThumb(id)) || k?.thumb || `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
  $('.wmeta').classList.remove('in'); $('#wDesc').classList.remove('in', 'open');
  $('#descMore').textContent = 'Show more';
  reveal_title($('#wTitle'), k?.title || 'Loading…');
  $('#wChannel').textContent = k?.channel || ''; $('#wAvatar').textContent = (k?.channel || '·')[0];
  $('#wSubs').textContent = ''; $('#related').innerHTML = Array.from({ length: 6 }, () => `<div class="card skel" style="display:flex;gap:12px;margin-bottom:14px"><div class="thumb" style="width:168px;flex:none;border-radius:12px"></div><div style="flex:1"><div class="l"></div><div class="l" style="width:60%"></div></div></div>`).join('');
  document.title = (k?.title || 'Watching') + ' · YTlite';
  stage.classList.remove('started', 'playing', 'paused', 'failed'); stage.classList.add('busy');
  setMode('watch', flip || null);
  if (!flip) requestAnimationFrame(() => { layoutStage(); stage.animate([{ opacity: 0, transform: 'scale(.94) translateY(30px)' }, { opacity: 1, transform: 'none' }], { duration: motionDuration(700), easing: EASE }); });
  try {
    const info = (window.localInfo && localInfo(id)) || await videoInfo(id);
    if (tok !== P.tok) return;
    fillInfo(info);
    startMedia(info);
    if (cfg.sb) loadSegments(id, tok);
    const rq = info.title.replace(/[\[\(【].*?[\]\)】]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
    relatedFor(rq || info.title, id).then((r) => {
      if (tok !== P.tok) return;
      P.related = r.items.filter((x) => x.id !== id);
      $('#related').innerHTML = P.related.map(relRow).join('');
      $$('#related .rrow').forEach((c, i) => reveal(c, i));
    }).catch(() => { $('#related').innerHTML = '<p style="color:var(--dim)">Couldn\'t load suggestions.</p>'; });
  } catch (e) {
    if (tok !== P.tok) return;
    fail('Can\'t play this video', e.message);
  }
}
function fillInfo(i) {
  const t = $('#wTitle'); if (t.textContent.replace(/\s/g, '') !== i.title.replace(/\s/g, '')) reveal_title(t, i.title);
  document.title = i.title + ' · YTlite';
  $('#wChannel').textContent = i.channel; $('#wChannel').href = i.cid ? '#/channel/' + i.cid : '#/search/' + encodeURIComponent(i.channel);
  $('#wAvatar').textContent = (i.channel || '?')[0]; $('#wAvatar').dataset.cid = i.cid || ''; delete $('#wAvatar').dataset.av;
  window.onInfo?.(i);
  $('#wAvatar').style.setProperty('--ch', hueOf(i.channel || ''));
  $('#wSubs').textContent = i.subs != null ? fmtN(i.subs) + ' subscribers' : '';
  $('#wViews').textContent = i.views != null ? i.views.toLocaleString() + ' views' : '';
  $('#wDate').textContent = fmtDate(i.date); $('#wLikes').textContent = i.likes != null ? fmtN(i.likes) + ' likes' : '';
  $('#descText').innerHTML = linkTimes(i.description || '');
  $('#chapters').innerHTML = (i.chapters || []).map((c) => `<div class="chp" data-t="${c.t}"><b>${fmtT(c.t)}</b><span>${esc(c.title)}</span></div>`).join('');
  requestAnimationFrame(() => { $('.wmeta').classList.add('in'); $('#wDesc').classList.add('in'); });
}
$('#wDesc').addEventListener('click', (e) => {
  const tt = e.target.closest('[data-t]');
  if (tt) { seek(+tt.dataset.t || toSec(tt.dataset.t)); play(); return; }
  if (e.target.id === 'descMore') {
    const d = $('#wDesc'), open = d.classList.toggle('open');
    $('#descText').style.maxHeight = open ? $('#descText').scrollHeight + 'px' : '';
    e.target.textContent = open ? 'Show less' : 'Show more';
  }
});
$('#bTheater').addEventListener('click', () => toggleTheater());
function toggleTheater() {
  if (S.mode !== 'watch') return;
  const from = S.rect, w = $('#view-watch');
  w.classList.toggle('theater'); $('#bTheater').classList.toggle('on', w.classList.contains('theater'));
  layoutStage(from);
}
$('#bShare').addEventListener('click', async () => { try { await navigator.clipboard.writeText(`https://youtu.be/${P.id}`); toast('Link copied'); } catch { toast('Couldn\'t copy link'); } });
$('#bOpen').addEventListener('click', () => { call('open', { id: P.id }).catch((e) => toast(e.message)); });

/* ---------------------------------------------------------------- keyboard + settings UI */
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const typing = /INPUT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.type !== 'range';
  if (e.key === 'Escape') { closeMenus(); if (typing) document.activeElement.blur(); return; }
  if (typing) return;
  if (e.key === '/') { e.preventDefault(); $('#q').focus(); $('#q').select(); return; }
  if (!P.info || S.mode === 'hidden') return;
  const k = e.key.toLowerCase();
  const act = {
    ' ': () => toggle(), k: () => toggle(), j: () => { seek(v.currentTime - 10); ripple('l'); }, l: () => { seek(v.currentTime + 10); ripple('r'); },
    arrowleft: () => { seek(v.currentTime - 5); ripple('l'); }, arrowright: () => { seek(v.currentTime + 5); ripple('r'); },
    arrowup: () => setVol(cfg.vol + 0.05), arrowdown: () => setVol(cfg.vol - 0.05),
    m: () => setMute(!P.muted), f: toggleFull, t: toggleTheater,
    i: () => { if (S.mode === 'watch') location.hash = '#/home'; else if (P.id) location.hash = '#/watch/' + P.id; },
  }[k] || ((/^[0-9]$/.test(k)) && (() => seek((+k / 10) * dur())));
  if (act) { e.preventDefault(); act(); }
});
document.addEventListener('click', (e) => { closeMenus(); e.target.closest('button')?.blur(); });

/* ---------------------------------------------------------------- boot */
applyCfg(); renderCtl(); requestAnimationFrame(uiLoop);
// route() is started by features.js once account + downloads state are known.
