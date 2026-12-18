'use strict';
/* Account, settings modal, downloads and offline mode. Loaded after app.js and shares its globals. */

for (const [k, d] of Object.entries({ theme: 'system', dlq: 720, speed: 1, resume: true, accent: '#ff3e55', density: 'comfortable', autorefresh: false, autochk: true })) if (cfg[k] === undefined) cfg[k] = d;
const ACCENTS = [['#ff3e55', 'Red'], ['#3d8bff', 'Blue'], ['#8b5cf6', 'Violet'], ['#10b981', 'Green'], ['#f59e0b', 'Amber'], ['#ec4899', 'Pink']];

function applyCfg() {
  document.body.classList.toggle('reduce', cfg.reduce);
  stage.classList.toggle('amb-on', cfg.ambient);
  root.dataset.theme = cfg.theme;
  root.dataset.density = cfg.density;
  root.style.setProperty('--acc', ACCENTS.some(([c]) => c === cfg.accent) ? cfg.accent : ACCENTS[0][0]);
}
applyCfg();
if (cfg.speed !== 1) setRate(cfg.speed);

const fmtBytes = (n) => (n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n >= 1e6 ? Math.round(n / 1e6) + ' MB' : n > 0 ? Math.max(1, Math.round(n / 1e3)) + ' KB' : '0 MB');

/* ================================================================ modal shell */
const Modal = {
  el: $('#modal'), dlg: $('#modal .dialog'), opener: null,
  isOpen() { return !this.el.hidden && this.el.classList.contains('open'); },
  open(html, cls = '') {
    if (!this.isOpen()) this.opener = document.activeElement;
    this.dlg.className = 'dialog ' + cls;
    this.dlg.innerHTML = html;
    this.el.hidden = false; void this.el.offsetWidth; this.el.classList.add('open');
    (this.dlg.querySelector('.m-nav button.on, [data-autofocus], button, input') || this.dlg).focus?.({ preventScroll: true });
  },
  close() {
    if (!this.isOpen()) return;
    this.el.classList.remove('open');
    setTimeout(() => { if (!this.el.classList.contains('open')) { this.el.hidden = true; this.dlg.innerHTML = ''; } }, 220);
    this.opener?.focus?.({ preventScroll: true });
  },
};
$('#modal .scrim').addEventListener('click', () => Modal.close());
document.addEventListener('keydown', (e) => {
  if (!Modal.isOpen()) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); Modal.close(); return; }
  if (e.key === 'Tab') { // keep focus inside the dialog
    const f = $$('button:not([disabled]), input:not([disabled]), select, a[href]', Modal.dlg).filter((x) => x.offsetParent);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  e.stopPropagation(); // don't trigger player shortcuts underneath
}, true);

/* ================================================================ account */
const AUTH = { signed: false, name: '', handle: '', photo: '', pending: false };
const avatarHTML = (size = 36) => `<span class="av" style="--s:${size}px">${AUTH.photo ? `<img src="${esc(AUTH.photo)}" alt="" referrerpolicy="no-referrer">` : `<b>${esc((AUTH.name || 'Y')[0])}</b>`}</span>`;

function renderAccount() {
  const b = $('#btnAccount');
  if (AUTH.signed) { b.className = 'acct-avatar'; b.innerHTML = avatarHTML(34); b.title = (AUTH.name || 'Account') + ' · account settings'; }
  else { b.className = 'btn acct-signin'; b.innerHTML = `${ic('user')}<span>Sign in</span>`; b.title = 'Sign in with Google'; }
}
async function loadAuth() { try { Object.assign(AUTH, await call('auth_state')); } catch { /* offline preview */ } renderAccount(); }

async function doSignIn() {
  if (!navigator.onLine) { toast('Connect to the internet to sign in.'); return; }
  AUTH.pending = true; paneRefresh();
  try { await call('signin'); toast('Finish signing in in the new window.'); }
  catch (e) { AUTH.pending = false; toast(e.message); paneRefresh(); }
}
async function doSignOut() {
  try { await call('signout'); } catch (e) { toast(e.message); }
}
addEventListener('focus', () => { if (AUTH.pending) setTimeout(() => { if (AUTH.pending) { AUTH.pending = false; paneRefresh(); } }, 900); });

function onAuthChanged() {
  const kind = (location.hash || '#/home').split('/')[1];
  if (!kind || kind === 'home' || kind === 'subs') route();
}
$('#btnAccount').addEventListener('click', () => (AUTH.signed ? openSettings('account') : doSignIn()));
$('#btnSettings').innerHTML = ic('sliders');
$('#btnSettings').addEventListener('click', () => openSettings());

/* ================================================================ settings modal */
let curTab = 'account', ABOUT = null;
const TABS = [['account', 'Account', 'user'], ['playback', 'Playback', 'play'], ['downloads', 'Downloads', 'dl'], ['appearance', 'Appearance', 'sun'], ['about', 'About', 'info']];

const row = (t, d, c) => `<div class="srow"><div class="s-l"><b>${t}</b>${d ? `<p>${d}</p>` : ''}</div><div class="s-c">${c}</div></div>`;
const sw = (k, t, d) => row(t, d, `<label class="sw"><input type="checkbox" data-cfg="${k}" ${cfg[k] ? 'checked' : ''}><i></i></label>`);
const sel = (k, opts) => `<select class="sel" data-cfg="${k}" data-num>${opts.map(([v, l]) => `<option value="${v}" ${+cfg[k] === +v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
const seg = (k, opts) => `<div class="seg-ctl" role="radiogroup">${opts.map(([v, l]) => `<button role="radio" aria-checked="${cfg[k] === v}" class="${cfg[k] === v ? 'on' : ''}" data-seg="${k}" data-v="${v}">${l}</button>`).join('')}</div>`;

const PANES = {
  account() {
    if (AUTH.signed) {
      return `<h2>Account</h2>
        <div class="acct-card">${avatarHTML(56)}<div class="ac-t"><b>${esc(AUTH.name || 'Signed in')}</b><span>${esc(AUTH.handle || 'Google account')}</span></div><span class="tag ok">Signed in</span></div>
        ${row('Personalised Home', 'Home shows what YouTube recommends for your account, and Subscriptions shows your channels. Smart download picks from your recommendations.', '<span class="tag ok">On</span>')}
        ${row('Sign out', 'Removes the saved session from this device. Your downloads and watch history stay.', '<button class="btn danger" data-act="signout">Sign out</button>')}
        <p class="fine">Your session cookies are stored only on this device and are used to fetch your feeds. They are never sent anywhere except to YouTube.</p>`;
    }
    return `<h2>Account</h2>
      <p class="lead">Sign in with your Google account to personalise YTlite.</p>
      <ul class="checks"><li>Home shows your own recommendations</li><li>A Subscriptions feed from channels you follow</li><li>Smart download picks videos you are likely to want</li></ul>
      <div class="s-actions"><button class="btn primary big" data-act="signin" ${AUTH.pending ? 'disabled' : ''}>${AUTH.pending ? 'Waiting for the sign-in window…' : 'Sign in with Google'}</button></div>
      <p class="fine">A Google sign-in window opens. You type your password there, directly into Google: YTlite never sees it. Only the resulting session cookies are kept, on this device, to load your feeds. Signing out deletes them. Signing in is optional.</p>`;
  },
  playback() {
    return `<h2>Playback</h2>
      ${row('Default quality', 'The highest quality to start with. You can change it per video in the player.', sel('quality', [[1080, '1080p'], [720, '720p'], [480, '480p'], [360, '360p']]))}
      ${row('Default speed', '', sel('speed', [[0.75, '0.75×'], [1, 'Normal'], [1.25, '1.25×'], [1.5, '1.5×'], [2, '2×']]))}
      ${sw('autonext', 'Autoplay next video', 'Shows an “Up next” countdown when a video ends.')}
      ${sw('resume', 'Resume where you left off', 'Continues a partly watched video from its last position.')}
      ${sw('sb', 'Skip sponsor segments', 'Uses the community SponsorBlock database. Only a short hash prefix of the video id is sent.')}`;
  },
  downloads() {
    const used = dlCount();
    return `<h2>Downloads</h2>
      <div class="usage"><div class="usage-t"><b>${used}</b> video${used === 1 ? '' : 's'} · ${fmtBytes(DL.bytes)} on disk${DL.free ? ' · ' + fmtBytes(DL.free) + ' free' : ''}</div>${blocksHTML()}</div>
      ${row('Download quality', 'Higher quality uses more disk space.', sel('dlq', [[360, '360p'], [480, '480p'], [720, '720p'], [1080, '1080p']]))}
      ${sw('autorefresh', 'Refresh watched downloads', 'When you finish a downloaded video it is removed, and Smart download fills the slot with something new the next time the app starts online.')}
      ${DL.ffmpeg ? '' : '<div class="note warn">ffmpeg wasn’t found, so downloads use the best single-file quality YouTube offers (usually up to 720p). Install ffmpeg to enable 1080p. <button class="btn" data-act="getff" style="margin-left:8px">Install ffmpeg</button></div>'}
      ${row('Location', `<code>${esc(DL.dir)}</code>`, `<button class="btn" data-act="openfolder">${ic('folder')}Open folder</button>`)}
      ${row('Remove all downloads', 'Deletes every downloaded video from this device.', `<button class="btn danger" data-act="clearall" ${used ? '' : 'disabled'}>Remove all</button>`)}`;
  },
  appearance() {
    return `<h2>Appearance</h2>
      ${row('Theme', 'Match your system or pick one.', seg('theme', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]))}
      ${row('Accent colour', 'Used for buttons, progress and highlights.', `<div class="swatches" role="radiogroup">${ACCENTS.map(([c, n]) => `<button role="radio" aria-checked="${cfg.accent === c}" aria-label="${n}" title="${n}" class="${cfg.accent === c ? 'on' : ''}" data-seg="accent" data-v="${c}" style="--c:${c}"></button>`).join('')}</div>`)}
      ${row('Layout density', 'Compact fits more videos on screen.', seg('density', [['comfortable', 'Comfortable'], ['compact', 'Compact']]))}
      ${sw('ambient', 'Ambient lighting', 'A soft glow behind the player that follows the video.')}
      ${sw('reduce', 'Reduce motion', 'Turns off most animations.')}`;
  },
  about() {
    const a = ABOUT;
    const sc = [['Space / K', 'Play / pause'], ['J / L', 'Back / forward 10 s'], ['← / →', 'Back / forward 5 s'], ['↑ / ↓', 'Volume'], ['M', 'Mute'], ['F', 'Fullscreen'], ['T', 'Theater mode'], ['I', 'Mini player'], ['P', 'Mini window (picture in picture)'], ['0–9', 'Jump to 0–90 %'], ['/', 'Search'], [',', 'Settings']];
    return `<h2>About</h2>
      ${row('YTlite', 'A private, ad-free YouTube client. Not affiliated with YouTube or Google.', `<span class="tag">${a ? 'v' + esc(a.app) : '…'}</span> <button class="btn" data-act="chkupd">Check for updates</button>`)}
      ${sw('autochk', 'Check for updates automatically', 'Looks for a new version each time YTlite starts.')}
      ${row('yt-dlp', 'Fetches search results and video streams.', `<span class="tag ${a && a.ytdlp ? 'ok' : 'warn'}">${a ? esc(a.ytdlp || 'not found') : '…'}</span> <button class="btn" data-act="ytupdate">Update now</button>`)}
      ${row('Keep yt-dlp up to date', 'Checks once a day so playback keeps working when YouTube changes.', `<label class="sw"><input type="checkbox" data-autoupd ${a && a.autoupdate === false ? '' : 'checked'}><i></i></label>`)}
      ${row('ffmpeg', 'Needed for 1080p downloads.', `<span class="tag ${a && a.ffmpeg ? 'ok' : ''}">${a ? (a.ffmpeg ? 'found' : 'not found') : '…'}</span>`)}
      ${row('Stored on this device', a ? `<code>${esc(a.data)}</code>` : '', '')}
      <h3>Keyboard shortcuts</h3>
      <div class="keys">${sc.map(([k, d]) => `<div><kbd>${k}</kbd><span>${d}</span></div>`).join('')}</div>`;
  },
};
function blocksHTML() {
  const pct = DL.free ? Math.max(DL.bytes ? 2 : 0, (DL.bytes / (DL.bytes + DL.free)) * 100) : DL.bytes ? 8 : 0;
  return `<div class="dbar"><i style="width:${pct}%"></i></div>`;
}
function openSettings(tab) {
  if (tab) curTab = tab;
  Modal.open(`<nav class="m-nav" aria-label="Settings sections"><h2>Settings</h2>${TABS.map(([k, l, i]) => `<button data-tab="${k}" class="${k === curTab ? 'on' : ''}">${ic(i)}<span>${l}</span></button>`).join('')}</nav>
    <div class="m-body" id="mBody"></div><button class="m-x" data-act="close" aria-label="Close">${ic('close')}</button>`, 'wide');
  renderPane(false);
}
function renderPane(animate) {
  const b = $('#mBody'); if (!b) return;
  b.innerHTML = PANES[curTab]();
  if (animate) b.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: motionDuration(220), easing: EASE });
  if (curTab === 'about' && !ABOUT) call('about').then((a) => { ABOUT = a; if (curTab === 'about') renderPane(false); }).catch(() => {});
  if (curTab === 'downloads') refreshDl().catch(() => {});
}
const paneRefresh = () => { if (Modal.isOpen() && $('#mBody')) { const y = $('#mBody').scrollTop; renderPane(false); $('#mBody').scrollTop = y; } };

Modal.dlg.addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]');
  if (tab) { curTab = tab.dataset.tab; $$('.m-nav button').forEach((b) => b.classList.toggle('on', b === tab)); renderPane(true); return; }
  const sg = e.target.closest('[data-seg]');
  if (sg) { cfg[sg.dataset.seg] = sg.dataset.v; saveCfg(); applyCfg(); paneRefresh(); }
});
Modal.dlg.addEventListener('change', (e) => {
  if (e.target.matches('[data-autoupd]')) { call('auto_update', { on: e.target.checked }).catch(() => {}); if (ABOUT) ABOUT.autoupdate = e.target.checked; return; }
  const el = e.target.closest('[data-cfg]'); if (!el) return;
  const k = el.dataset.cfg;
  cfg[k] = el.type === 'checkbox' ? el.checked : el.dataset.num !== undefined ? +el.value : el.value;
  saveCfg(); applyCfg();
  if (k === 'speed') setRate(cfg.speed);
});

/* ================================================================ downloads */
const DL = { items: [], active: {}, max: Infinity, free: 0, bytes: 0, dir: '', ffmpeg: false };
const dlCount = () => DL.items.length + Object.keys(DL.active).length;

async function refreshDl() {
  const r = await call('dl_list');
  DL.items = r.items || []; DL.max = Infinity; DL.free = r.free || 0; DL.bytes = r.bytes || 0; DL.dir = r.dir || ''; DL.ffmpeg = !!r.ffmpeg;
  DL.active = {};
  (r.active || []).forEach((a) => { DL.active[a.id] = { pct: a.pct, speed: a.speed, eta: a.eta, meta: a.meta || {} }; });
  DL.items.forEach((i) => { DATA[i.id] = DATA[i.id] || { id: i.id, title: i.title, channel: i.channel, duration: i.duration, views: i.views, thumb: i.thumb || '' }; });
  renderDlBadge(); syncDlButton(); renderDlView(); paneRefreshDownloads();
  pumpQueue();
}
/* waiting list for when all slots are taken; persisted so it survives a restart */
const DLQ = {
  list: store.get('ytl_dlq', []),
  save() { store.set('ytl_dlq', this.list); },
  has(id) { return this.list.some((x) => x.id === id); },
  add(id, meta) { if (!this.has(id)) { this.list.push({ id, meta }); this.save(); } },
  remove(id) { this.list = this.list.filter((x) => x.id !== id); this.save(); },
};
let pumping = false;
async function pumpQueue() {
  if (pumping || !DLQ.list.length || !navigator.onLine) return;
  pumping = true;
  try {
    while (DLQ.list.length && dlCount() < DL.max) {
      const q = DLQ.list[0]; DLQ.remove(q.id);
      if (DL.items.some((i) => i.id === q.id) || DL.active[q.id]) continue;
      try { await call('dl_start', { id: q.id, ...dlOpts(q.meta?.kind), meta: q.meta }); DL.active[q.id] = { pct: 0, speed: '', eta: '', meta: q.meta }; }
      catch (e) { toast(e.message, 4000); break; }
    }
  } finally { pumping = false; renderDlBadge(); syncDlButton(); renderDlView(true); }
}
const paneRefreshDownloads = () => { if (Modal.isOpen() && curTab === 'downloads' && $('#mBody')) { const y = $('#mBody').scrollTop; $('#mBody').innerHTML = PANES.downloads(); $('#mBody').scrollTop = y; } };

function renderDlBadge() {
  const n = $('.nav[data-h="#/downloads"]'); if (!n) return;
  let b = $('.badge', n);
  if (!b) { b = document.createElement('em'); b.className = 'badge'; n.append(b); }
  const c = dlCount(); b.textContent = c; b.hidden = c === 0; b.classList.toggle('full', c >= DL.max);
}

function localInfo(id) {
  const i = DL.items.find((x) => x.id === id); if (!i) return null;
  return { id, title: i.title, channel: i.channel, subs: null, views: i.views, likes: null, date: i.date, duration: i.duration || 0, description: i.description || '', thumb: i.thumb,
    video: [], audio: null, progressive: { url: i.url, h: i.height || 0 }, chapters: [], local: true, kind: i.kind, subs: i.subs };
}
function localThumb(id) { return DL.items.find((x) => x.id === id)?.thumb || null; }
const localItems = () => DL.items.map((i) => ({ id: i.id, title: i.title, channel: i.channel, duration: i.duration, views: i.views, thumb: i.thumb || '', live: false, verified: false }));
function relatedFor(q, id) {
  if (navigator.onLine) return call('search', { q, count: 16 });
  return Promise.resolve({ items: localItems().filter((x) => x.id !== id) });
}

async function startDownload(id, kind) {
  if (!navigator.onLine) { toast('You’re offline.'); return false; }
  const m = DATA[id] || P.info || {};
  if (dlCount() >= DL.max) {
    if (DLQ.has(id)) { toast('Already in your download queue'); return false; }
    DLQ.add(id, { title: m.title, channel: m.channel, duration: m.duration, thumb: m.thumb, kind });
    toast(`All ${DL.max} slots are full. Added to the queue; it starts when a slot frees up.`, 4500);
    syncDlButton(); renderDlView(true);
    return false;
  }
  try {
    const meta = { title: m.title, channel: m.channel, duration: m.duration, thumb: m.thumb };
    await call('dl_start', { id, ...dlOpts(kind), meta });
    DL.active[id] = { pct: 0, speed: '', eta: '', meta };
    renderDlBadge(); syncDlButton(); renderDlView();
    return true;
  } catch (e) { toast(e.message, 4000); refreshDl().catch(() => {}); return false; }
}

/* the Download button on the watch page */
function syncDlButton() {
  const b = $('#bDl'), id = P.id; if (!b || !id) return;
  const done = DL.items.some((i) => i.id === id), act = DL.active[id];
  b.classList.toggle('busy', !!act); b.style.setProperty('--p', (act ? act.pct : 0) + '%');
  if (done) { b.dataset.s = 'done'; b.title = 'Saved for offline viewing'; b.innerHTML = `${ic('check')}<span>Downloaded</span>`; }
  else if (act) { b.dataset.s = 'act'; b.title = 'Cancel download'; b.innerHTML = `${ic('close')}<span>${Math.round(act.pct)}%</span>`; }
  else if (DLQ.has(id)) { b.dataset.s = 'queued'; b.title = 'Remove from the download queue'; b.innerHTML = `${ic('later')}<span>Queued</span>`; }
  else { b.dataset.s = 'idle'; b.title = 'Save for offline viewing'; b.innerHTML = `${ic('dl')}<span>Download</span><em>${dlCount() || ''}</em>`; }
}
function onWatch() { syncDlButton(); }
$('#bDl').addEventListener('click', async () => {
  const id = P.id, s = $('#bDl').dataset.s;
  if (s === 'done') { location.hash = '#/downloads'; return; }
  if (s === 'queued') { DLQ.remove(id); syncDlButton(); renderDlView(true); toast('Removed from queue'); return; }
  if (s === 'act') { try { await call('dl_cancel', { id }); } catch (e) { toast(e.message); } return; }
  if (await startDownload(id)) toast('Download started');
});

function onDlEvent(e) {
  const id = e.id;
  if (e.state === 'progress') {
    const a = DL.active[id] || (DL.active[id] = { meta: {} });
    Object.assign(a, { pct: e.pct, speed: e.speed, eta: e.eta });
    const c = $(`[data-dlid="${id}"]`);
    if (c) { $('.pr i', c).style.width = e.pct + '%'; $('.pt', c).textContent = progText(a); }
    if (P.id === id) syncDlButton();
    return;
  }
  const title = DL.active[id]?.meta?.title || DATA[id]?.title || 'Video';
  delete DL.active[id];
  if (e.state === 'done') toast(`Downloaded: ${title}`);
  else if (e.state === 'error') toast(`Download failed: ${e.error || 'unknown error'}`, 5000);
  else if (e.state === 'cancelled') toast('Download cancelled');
  refreshDl().catch(() => {});
}
const progText = (a) => `${Math.round(a.pct || 0)}%${a.speed ? ' · ' + a.speed : ''}${a.eta ? ' · ' + a.eta + ' left' : ''}`;

/* the Downloads page */
function openDownloads() {
  show('dl'); document.title = 'Downloads · YTlite';
  renderDlView(true);
  refreshDl().catch(() => {});
}
function dlCardHTML(i) {
  const ch = (i.channel || '?').trim();
  return `<a class="card dl" href="#/watch/${i.id}" data-id="${i.id}" style="--ch:${hueOf(i.channel || i.id)}">
    <div class="thumb">${i.thumb ? `<img alt="" src="${esc(i.thumb)}">` : ''}<span class="dur">${fmtT(i.duration)}</span>
      <button class="dl-x" data-del="${i.id}" title="Remove download" aria-label="Remove download">${ic('trash')}</button></div>
    <div class="meta"><div class="avatar">${esc(ch[0])}</div><div class="txt"><h3>${esc(i.title)}</h3><p class="chn">${esc(ch)}</p>
      <p class="st">${i.kind === 'audio' ? 'Audio · ' + (i.ext || '').toUpperCase() + ' · ' : i.height ? i.height + 'p · ' : ''}${fmtBytes(i.size)}</p></div></div></a>`;
}
function dlActiveHTML(id, a) {
  const m = a.meta || {}, ch = (m.channel || '?').trim();
  return `<div class="card dl busy" data-dlid="${id}" style="--ch:${hueOf(m.channel || id)}">
    <div class="thumb">${m.thumb ? `<img alt="" src="${esc(m.thumb)}">` : ''}<span class="dur">${fmtT(m.duration)}</span>
      <div class="dl-prog"><div class="pr"><i style="width:${a.pct || 0}%"></i></div><span class="pt">${progText(a)}</span></div>
      <button class="dl-x show" data-cancel="${id}" title="Cancel" aria-label="Cancel download">${ic('close')}</button></div>
    <div class="meta"><div class="avatar">${esc(ch[0])}</div><div class="txt"><h3>${esc(m.title || id)}</h3><p class="chn">${esc(ch)}</p><p class="st">Downloading…</p></div></div></div>`;
}
let lastDlSig = '';
function renderDlView(force) {
  if (curView !== views.dl) return;
  const used = dlCount(), act = Object.entries(DL.active);
  $('#dlSub').textContent = `${used} video${used === 1 ? '' : 's'} · ${fmtBytes(DL.bytes)}${DL.free ? ' · ' + fmtBytes(DL.free) + ' free' : ''}`;
  $('#dlMeter').innerHTML = blocksHTML();
  $('#dlSmart').disabled = used >= DL.max;
  const sig = JSON.stringify([act.map(([id]) => id), DL.items.map((i) => i.id), DLQ.list.map((q) => q.id)]);
  if (!force && sig === lastDlSig) return; // progress ticks patch the DOM directly
  lastDlSig = sig;
  const list = $('#dlList'), empty = $('#dlEmpty');
  const qHTML = DLQ.list.map((q) => { const m = q.meta || {}; return `<div class="card dl busy queued" data-qid="${q.id}" style="--ch:${hueOf(m.channel || q.id)}"><div class="thumb">${m.thumb ? `<img alt="" src="${esc(m.thumb)}">` : ''}<span class="dur">${fmtT(m.duration)}</span><div class="dl-prog"><span class="pt">Waiting for a free slot</span></div><button class="dl-x show" data-unqueue="${q.id}" title="Remove from queue" aria-label="Remove from queue">${ic('close')}</button></div><div class="meta"><div class="avatar">${esc((m.channel || '?')[0])}</div><div class="txt"><h3>${esc(m.title || q.id)}</h3><p class="chn">${esc(m.channel || '')}</p><p class="st">Queued</p></div></div></div>`; }).join('');
  list.innerHTML = act.map(([id, a]) => dlActiveHTML(id, a)).join('') + DL.items.map(dlCardHTML).join('') + qHTML;
  $$('.card', list).forEach((c, i) => reveal(c, i));
  empty.hidden = used > 0 || DLQ.list.length > 0;
  if (!used && !DLQ.list.length) empty.innerHTML = `${ic('dl')}<h2>No downloads yet</h2><p>Save videos to watch offline, as many as your disk has room for. Use the Download button on any video, or let Smart download choose for you.</p>
    <div style="margin-top:16px"><button class="btn primary" id="dlSmart2">Smart download</button></div>`;
  $('#dlSmart2')?.addEventListener('click', openSmart);
}
$('#view-dl').addEventListener('click', async (e) => {
  const del = e.target.closest('[data-del]'), can = e.target.closest('[data-cancel]'), unq = e.target.closest('[data-unqueue]');
  if (!del && !can && !unq) return;
  e.preventDefault(); e.stopPropagation(); // don't follow the card link / start a shared-element flip
  if (unq) { DLQ.remove(unq.dataset.unqueue); renderDlView(true); syncDlButton(); return; }
  if (can) { try { await call('dl_cancel', { id: can.dataset.cancel }); } catch (err) { toast(err.message); } return; }
  if (del.dataset.armed) {
    try { await call('dl_delete', { id: del.dataset.del }); toast('Download removed'); } catch (err) { toast(err.message); }
    refreshDl().catch(() => {}); return;
  }
  del.dataset.armed = '1'; del.classList.add('armed'); del.innerHTML = `${ic('trash')}<span>Remove?</span>`;
  setTimeout(() => { if (del.isConnected) { delete del.dataset.armed; del.classList.remove('armed'); del.innerHTML = ic('trash'); } }, 3000);
});
$('#dlFolder').addEventListener('click', () => call('open_folder').catch((e) => toast(e.message)));
$('#dlSmart').addEventListener('click', () => openSmart());

/* ================================================================ smart download */
async function smartCandidates(free) {
  const have = new Set([...DL.items.map((i) => i.id), ...Object.keys(DL.active)]);
  const seen = new Set(hist.map((h) => h.id));
  const lists = []; let source = '';
  if (AUTH.signed) {
    try { const r = await call('feed', { kind: 'rec', start: 0, count: 40 }); lists.push(r.items); source = 'your YouTube recommendations'; } catch { /* fall back to history */ }
  }
  if (!lists.length || lists[0].length < free * 2) {
    const freq = {};
    hist.slice(0, 40).forEach((h) => { if (h.channel) freq[h.channel] = (freq[h.channel] || 0) + 1; });
    const top = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c]) => c);
    const got = await Promise.allSettled(top.map((c) => call('search', { q: c, count: 10 })));
    got.forEach((g) => g.status === 'fulfilled' && lists.push(g.value.items));
    if (top.length) source = source ? 'your recommendations and watch history' : 'channels you watch most';
  }
  // round-robin so one channel doesn't dominate, then filter
  const merged = [], max = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < max; i++) lists.forEach((l) => l[i] && merged.push(l[i]));
  const ok = (v, allowSeen) => !v.live && v.duration && v.duration >= 60 && v.duration <= 2700 && !have.has(v.id) && (allowSeen || !seen.has(v.id));
  const out = []; const ids = new Set();
  for (const pass of [false, true]) for (const v of merged) if (!ids.has(v.id) && ok(v, pass)) { ids.add(v.id); out.push(v); }
  return { items: out.slice(0, Math.min(free + 5, 12)), source };
}
async function openSmart() {
  if (!navigator.onLine) { toast('You’re offline.'); return; }
  await refreshDl().catch(() => {});
  const free = 10; // videos offered per batch
  Modal.open(`<div class="smart"><h2>Smart download</h2><p class="lead">Choosing videos you’ll probably want…</p>
    <div class="smart-skel">${'<div class="srow2 skel"><div class="thumb"></div><div style="flex:1"><div class="l"></div><div class="l" style="width:50%"></div></div></div>'.repeat(4)}</div></div>`, 'narrow');
  let res;
  try { res = await smartCandidates(free); } catch (e) { res = { items: [], source: '', err: e.message }; }
  if (!Modal.isOpen()) return;
  renderSmart(res, free);
}
function renderSmart(res, free) {
  if (!res.items.length) {
    Modal.dlg.innerHTML = `<div class="smart"><h2>Smart download</h2><p class="lead">${AUTH.signed ? 'No suitable videos found right now.' : 'Not enough to go on yet.'}</p>
      <p class="fine">Smart download picks from your YouTube recommendations (when signed in) and the channels you watch most. ${AUTH.signed ? '' : 'Watch a few videos, or sign in, and try again.'}</p>
      <div class="s-actions">${AUTH.signed ? '' : '<button class="btn primary" data-act="signin">Sign in with Google</button>'}<button class="btn" data-act="close">Close</button></div></div>`;
    return;
  }
  const pre = new Set(res.items.slice(0, free).map((v) => v.id));
  Modal.dlg.innerHTML = `<div class="smart"><h2>Smart download</h2>
    <p class="lead">Based on ${esc(res.source || 'what’s popular')}. Pick up to <b>${free}</b> to save for offline.</p>
    <div class="smart-list">${res.items.map((v) => `<label class="srow2"><input type="checkbox" data-sid="${v.id}" ${pre.has(v.id) ? 'checked' : ''}>
      <span class="tk"></span><span class="thumb"><img alt="" src="${esc(v.thumb)}"><span class="dur">${fmtT(v.duration)}</span></span>
      <span class="st-t"><b>${esc(v.title)}</b><span>${esc(v.channel)}${v.views != null ? ' · ' + fmtN(v.views) + ' views' : ''}</span></span></label>`).join('')}</div>
    <div class="s-actions between"><span id="smartCount" class="dim"></span><div><button class="btn" data-act="close">Cancel</button> <button class="btn primary" id="smartGo">Download</button></div></div></div>`;
  const boxes = $$('[data-sid]', Modal.dlg);
  const upd = () => {
    const n = boxes.filter((b) => b.checked).length;
    boxes.forEach((b) => { b.disabled = !b.checked && n >= free; });
    $('#smartCount').textContent = `${n} of ${free} slot${free === 1 ? '' : 's'} selected`;
    $('#smartGo').disabled = n === 0; $('#smartGo').textContent = n ? `Download ${n}` : 'Download';
  };
  boxes.forEach((b) => b.addEventListener('change', upd)); upd();
  $('#smartGo').addEventListener('click', async () => {
    const ids = boxes.filter((b) => b.checked).map((b) => b.dataset.sid);
    $('#smartGo').disabled = true; $('#smartGo').textContent = 'Starting…';
    let ok = 0;
    for (const id of ids) {
      const v = res.items.find((x) => x.id === id); DATA[id] = DATA[id] || v;
      try { await call('dl_start', { id, ...dlOpts(), meta: { title: v.title, channel: v.channel, duration: v.duration, thumb: v.thumb } }); DL.active[id] = { pct: 0, speed: '', eta: '', meta: v }; ok++; }
      catch (e) { toast(e.message, 4000); break; }
    }
    Modal.close(); renderDlBadge(); syncDlButton();
    if (ok) { toast(`Started ${ok} download${ok === 1 ? '' : 's'}`); location.hash = '#/downloads'; }
    refreshDl().catch(() => {});
  });
}

/* ================================================================ global wiring */
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  ({
    signin: doSignIn, signout: doSignOut, close: () => Modal.close(), smart: openSmart,
    ytupdate: () => { t.disabled = true; t.textContent = 'Updating…'; call('ytdlp_update').then((r) => { toast(r.message || 'Updated'); ABOUT = null; paneRefresh(); }).catch((er) => { toast(er.message, 4000); t.disabled = false; t.textContent = 'Update now'; }); },
    openfolder: () => call('open_folder').catch((er) => toast(er.message)),
    clearall: () => {
      if (!t.dataset.armed) { t.dataset.armed = '1'; t.textContent = 'Click again to confirm'; setTimeout(() => { if (t.isConnected) { delete t.dataset.armed; t.textContent = 'Remove all'; } }, 3500); return; }
      call('dl_clear').then(() => { toast('All downloads removed'); return refreshDl(); }).catch((er) => toast(er.message));
    },
  })[t.dataset.act]?.();
});
document.addEventListener('keydown', (e) => {
  if (e.key === ',' && !e.ctrlKey && !e.metaKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); openSettings(); }
});

window.__ev = (e) => {
  if (e.type === 'dl') return onDlEvent(e);
  if (e.type !== 'auth') return;
  AUTH.pending = false;
  if (e.signed) { Object.assign(AUTH, { signed: true, name: e.name || '', handle: e.handle || '', photo: e.photo || '' }); toast(e.name ? `Signed in as ${e.name}` : 'Signed in'); }
  else { Object.assign(AUTH, { signed: false, name: '', handle: '', photo: '' }); if (e.error) toast(e.error, 4000); else toast('Signed out'); }
  renderAccount(); paneRefresh(); onAuthChanged();
};

function updateOnline() {
  document.body.classList.toggle('offline', !navigator.onLine);
  $('#offline').hidden = navigator.onLine;
  if (!navigator.onLine && !['watch', 'downloads', 'history', 'ytlite-news'].includes((location.hash || '').split('/')[1])) location.replace('#/downloads');
}
addEventListener('offline', updateOnline);
addEventListener('online', () => { updateOnline(); toast('Back online'); });

/* start-up lives at the end of extras.js */
