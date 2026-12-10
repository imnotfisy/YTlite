'use strict';
/* Channel avatars and pages, comments, transcript, playlists, picture-in-picture, stats, download auto-refresh.
   Loaded after features.js; routes are registered in window.XR (see route() in app.js). */

window.XR = {};
const today = () => new Date().toISOString().slice(0, 10);
const mkView = (id, html) => { const s = document.createElement('section'); s.id = id; s.className = 'view'; s.innerHTML = html; $('#main').insertBefore(s, $('#view-watch')); return s; };
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/* ================================================================ channel avatars */
const AVC = store.get('ytl_av', {});
const avTodo = [], avSeen = new Set(); let avBusy = 0;
function paintAvatar(cid, url) {
  if (!url) return;
  $$(`.avatar[data-cid="${cid}"]`).forEach((el) => {
    if (el.querySelector('img')) return;
    const im = new Image(); im.alt = ''; im.referrerPolicy = 'no-referrer';
    im.onload = () => { el.textContent = ''; el.append(im); el.classList.add('has-img'); };
    im.src = url;
  });
}
function rememberAvatar(cid, url) {
  if (!url) return;
  AVC[cid] = url;
  const k = Object.keys(AVC); if (k.length > 500) delete AVC[k[0]];
  store.set('ytl_av', AVC);
}
function pumpAvatars() {
  while (avBusy < 2 && avTodo.length) {
    const cid = avTodo.shift(); avBusy++;
    call('avatar', { cid }).then((r) => { rememberAvatar(cid, r.url); paintAvatar(cid, r.url); }).catch(() => {}).finally(() => { avBusy--; pumpAvatars(); });
  }
}
function wantAvatar(cid) {
  if (!cid) return;
  if (AVC[cid]) return paintAvatar(cid, AVC[cid]);
  if (avSeen.has(cid) || !navigator.onLine) return;
  avSeen.add(cid); avTodo.push(cid); pumpAvatars();
}
const avIO = new IntersectionObserver((en) => en.forEach((e) => { if (e.isIntersecting) { avIO.unobserve(e.target); wantAvatar(e.target.dataset.cid); } }), { root: $('#main'), rootMargin: '300px' });
function scanAvatars(root) {
  $$('.avatar[data-cid]:not([data-av])', root).forEach((el) => { if (!el.dataset.cid) return; el.dataset.av = '1'; if (AVC[el.dataset.cid]) paintAvatar(el.dataset.cid, AVC[el.dataset.cid]); else avIO.observe(el); });
}
new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches?.('.avatar[data-cid]')) { n.parentNode && scanAvatars(n.parentNode); } else scanAvatars(n); } })
  .observe(document.body, { childList: true, subtree: true });

/* ================================================================ channel page */
const chv = mkView('view-ch', `<div id="chBanner" class="ch-banner" hidden></div>
  <div class="ch-head"><div id="chAv" class="avatar xl"></div>
    <div class="ch-t"><h1 id="chName"></h1><p id="chMeta"></p><p id="chDesc" class="ch-desc"></p></div></div>
  <h3 class="sec-h">Videos</h3><div id="chGrid" class="grid"></div><div id="chEmpty" class="empty" hidden></div><div id="chSent"></div>`);
views.ch = chv;
const CH = { cid: '', next: 0, busy: false, done: false, n: 0 };
async function loadChannel(first) {
  if (CH.busy || CH.done) return;
  CH.busy = true; const n = CH.n, cid = CH.cid;
  const g = $('#chGrid');
  if (first) g.innerHTML = Array.from({ length: 8 }, skelHTML).join('');
  try {
    const r = await call('channel', { cid, start: CH.next, count: 24 });
    if (n !== CH.n) return;
    CH.next = r.next; if (!r.items.length) CH.done = true;
    if (first) {
      g.innerHTML = '';
      $('#chName').textContent = r.name || 'Channel'; document.title = (r.name || 'Channel') + ' · YTlite';
      $('#chMeta').textContent = [r.handle, r.subs != null ? fmtN(r.subs) + ' subscribers' : ''].filter(Boolean).join(' · ');
      const d = (r.description || '').trim(); $('#chDesc').textContent = d; $('#chDesc').hidden = !d;
      const av = $('#chAv'); av.textContent = (r.name || '?')[0]; av.style.setProperty('--ch', hueOf(r.name || ''));
      if (r.avatar) { rememberAvatar(cid, r.avatar); av.dataset.cid = cid; av.dataset.av = '1'; paintAvatar(cid, r.avatar); }
      const b = $('#chBanner'); b.hidden = !r.banner; if (r.banner) b.style.backgroundImage = `url("${r.banner}")`;
      $('#chEmpty').hidden = r.items.length > 0; if (!r.items.length) $('#chEmpty').innerHTML = '<h2>No videos</h2><p>This channel hasn’t uploaded anything public.</p>';
    }
    const have = new Set($$('.card', g).map((c) => c.dataset.id));
    const items = r.items.filter((x) => !have.has(x.id)), base = g.children.length;
    g.insertAdjacentHTML('beforeend', items.map(cardHTML).join(''));
    $$('.card', g).slice(base).forEach((c, i) => reveal(c, i));
  } catch (e) {
    if (n !== CH.n) return;
    CH.done = true;
    if (first) { $('#chGrid').innerHTML = ''; $('#chEmpty').hidden = false; $('#chEmpty').innerHTML = `<h2>Couldn’t load this channel</h2><p>${esc(e.message)}</p>`; } else toast(e.message);
  } finally { if (n === CH.n) CH.busy = false; }
}
new IntersectionObserver((en) => { if (en[0].isIntersecting && curView === chv && $('#chGrid').children.length && !$('#chGrid .skel')) loadChannel(false); }, { root: $('#main'), rootMargin: '600px' }).observe($('#chSent'));
XR.channel = (cid) => {
  if (!/^UC[\w-]{22}$/.test(cid)) { location.replace('#/home'); return; }
  show('ch');
  Object.assign(CH, { cid, next: 0, busy: false, done: false, n: CH.n + 1 });
  $('#chName').textContent = ''; $('#chMeta').textContent = ''; $('#chDesc').textContent = ''; $('#chBanner').hidden = true; $('#chEmpty').hidden = true;
  const av = $('#chAv'); av.textContent = ''; av.className = 'avatar xl'; delete av.dataset.cid; av.querySelectorAll('img').forEach((i) => i.remove());
  document.title = 'Channel · YTlite';
  loadChannel(true);
};

/* ================================================================ comments */
const wcol = $('.wcol');
const cmt = document.createElement('section'); cmt.id = 'comments'; cmt.className = 'cmts'; cmt.hidden = true;
cmt.innerHTML = `<div class="cm-head"><h3 id="cmTitle">Comments</h3><div class="seg-ctl" id="cmSort"><button class="on" data-sort="top">Top</button><button data-sort="new">Newest</button></div></div><div id="cmList"></div>`;
const tx = document.createElement('section'); tx.id = 'tx'; tx.className = 'txp'; tx.hidden = true;
tx.innerHTML = `<div class="cm-head"><h3>Transcript</h3><input id="txQ" type="search" placeholder="Search transcript" aria-label="Search transcript"></div><div id="txList" class="tx-list"></div>`;
wcol.append(tx, cmt);

const CM = { id: '', sort: 'top', loaded: false, busy: false, items: [], shown: 0 };
function commentHTML(c) {
  const t = esc(c.text).replace(/\n/g, '<br>').replace(/(^|\s|>)((?:\d{1,2}:)?\d{1,2}:\d{2})(?=\s|$|<|[.,)])/g, (m, p, t) => `${p}<a class="ts" data-ts="${t}">${t}</a>`);
  return `<div class="cm"><span class="av" style="--s:40px">${c.avatar ? `<img src="${esc(c.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<b>${esc((c.author || '?').replace(/^@/, '')[0] || '?')}</b>`}</span>
    <div class="cm-b"><p class="cm-a"><b class="${c.owner ? 'own' : ''}">${esc(c.author)}</b>${c.pinned ? '<em>Pinned</em>' : ''}<span>${esc(c.when || '')}</span></p><p class="cm-t">${t}</p>${c.likes ? `<p class="cm-l">${fmtN(c.likes)} likes</p>` : ''}</div></div>`;
}
function renderComments(more) {
  const list = $('#cmList');
  if (!more) { list.innerHTML = ''; CM.shown = 0; }
  const next = CM.items.slice(CM.shown, CM.shown + 12); CM.shown += next.length;
  list.querySelector('.cm-more')?.remove();
  list.insertAdjacentHTML('beforeend', next.map(commentHTML).join('') + (CM.shown < CM.items.length ? '<button class="btn cm-more">Show more comments</button>' : ''));
  if (!CM.items.length) list.innerHTML = '<p class="dim">No comments to show.</p>';
}
async function loadComments() {
  if (CM.busy || CM.loaded || !CM.id) return;
  if (!navigator.onLine || P.info?.local) { $('#cmList').innerHTML = '<p class="dim">Comments need an internet connection.</p>'; return; }
  CM.busy = true; const id = CM.id, sort = CM.sort;
  $('#cmList').innerHTML = Array.from({ length: 3 }, () => '<div class="cm skel"><span class="av" style="--s:40px"></span><div class="cm-b" style="flex:1"><div class="l" style="width:30%"></div><div class="l"></div></div></div>').join('');
  try {
    const r = await call('comments', { id, sort });
    if (id !== CM.id || sort !== CM.sort) return;
    CM.items = r.items; CM.loaded = true; $('#cmTitle').textContent = r.total ? `${fmtN(r.total)} comments` : 'Comments'; renderComments(false);
  } catch (e) { if (id === CM.id) $('#cmList').innerHTML = `<p class="dim">Couldn’t load comments (${esc(e.message)}). <button class="btn" id="cmRetry">Retry</button></p>`; }
  finally { if (id === CM.id) CM.busy = false; }
}
new IntersectionObserver((en) => { if (en[0].isIntersecting) loadComments(); }, { root: $('#main'), rootMargin: '200px' }).observe(cmt);
cmt.addEventListener('click', (e) => {
  const s = e.target.closest('[data-sort]');
  if (s) { CM.sort = s.dataset.sort; CM.loaded = false; $$('#cmSort button').forEach((b) => b.classList.toggle('on', b === s)); loadComments(); return; }
  if (e.target.closest('.cm-more')) return renderComments(true);
  if (e.target.id === 'cmRetry') { CM.loaded = false; loadComments(); return; }
  const t = e.target.closest('[data-ts]'); if (t) { seek(toSec(t.dataset.ts)); play(); }
});

/* ================================================================ transcript */
const TX = { id: '', lines: [], loaded: false, open: false, cur: -1 };
function parseVTT(t) {
  const dec = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
  const out = []; let last = '';
  for (const block of t.replace(/\r/g, '').split(/\n\n+/)) {
    const lines = block.split('\n'), i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const m = lines[i].match(/(\d+:)?(\d+):(\d+)[.,](\d+)/); if (!m) continue;
    const sec = (m[1] ? parseInt(m[1]) * 3600 : 0) + +m[2] * 60 + +m[3] + +m[4] / 1000;
    for (const l of lines.slice(i + 1).map((x) => dec(x.replace(/<[^>]+>/g, '')).trim()).filter(Boolean)) if (l !== last) { out.push({ t: sec, x: l }); last = l; }
  }
  return out;
}
function renderTx() {
  const q = $('#txQ').value.trim().toLowerCase();
  $('#txList').innerHTML = TX.lines.map((l, i) => (!q || l.x.toLowerCase().includes(q)) ? `<div class="tl" data-i="${i}" data-t="${l.t}"><b>${fmtT(l.t)}</b><span>${esc(l.x)}</span></div>` : '').join('') || '<p class="dim">No matching lines.</p>';
  TX.cur = -1;
}
async function toggleTx(force) {
  TX.open = force ?? !TX.open;
  tx.hidden = !TX.open; $('#bTx').classList.toggle('on', TX.open);
  if (!TX.open || TX.loaded && TX.id === P.id) return;
  TX.id = P.id; TX.loaded = false; $('#txList').innerHTML = '<p class="dim">Loading transcript…</p>';
  try {
    const r = await call('transcript', { id: P.id });
    if (TX.id !== P.id) return;
    TX.lines = parseVTT(r.vtt); TX.loaded = true; renderTx();
  } catch (e) { if (TX.id === P.id) $('#txList').innerHTML = `<p class="dim">${esc(e.message)}</p>`; }
}
$('#bTx').addEventListener('click', () => toggleTx());
$('#txQ').addEventListener('input', renderTx);
$('#txList').addEventListener('click', (e) => { const l = e.target.closest('.tl'); if (l) { seek(+l.dataset.t); play(); } });
v.addEventListener('timeupdate', () => {
  if (!TX.open || !TX.loaded || $('#txQ').value) return;
  const t = v.currentTime; let i = -1;
  for (let k = 0; k < TX.lines.length && TX.lines[k].t <= t + 0.2; k++) i = k;
  if (i === TX.cur) return; TX.cur = i;
  $$('#txList .tl.on').forEach((e) => e.classList.remove('on'));
  const el = $(`#txList .tl[data-i="${i}"]`); if (el) { el.classList.add('on'); const l = $('#txList'); l.scrollTop = el.offsetTop - l.clientHeight / 2; }
});
function chapterLabel() {
  const ch = P.info?.chapters; if (!ch?.length) return '';
  let name = ''; for (const c of ch) if (v.currentTime >= c.t) name = c.title; return name;
}
v.addEventListener('timeupdate', () => { const n = chapterLabel(); const el = $('#tCur'); if (el) el.title = n ? 'Chapter: ' + n : ''; });

/* ================================================================ lists: watch later + playlists */
const LISTS = store.get('ytl_lists', { later: [], pls: [] });
const saveLists = () => store.set('ytl_lists', LISTS);
const newPlId = () => 'p' + Math.random().toString(36).slice(2, 9);
const miniOf = (id) => { const d = DATA[id] || (P.info?.id === id ? P.info : null) || {}; return { id, title: d.title || id, channel: d.channel || '', cid: d.cid || '', duration: d.duration || 0, views: d.views ?? null, thumb: (d.thumb && !/maxres/.test(d.thumb)) ? d.thumb : `https://i.ytimg.com/vi/${id}/mqdefault.jpg` }; };
const inList = (arr, id) => arr.some((x) => x.id === id);
const isSaved = (id) => inList(LISTS.later, id) || LISTS.pls.some((p) => inList(p.items, id));
function syncSave() {
  const b = $('#bSave'), id = P.id; if (!b) return;
  const s = id && isSaved(id); b.classList.toggle('on', !!s);
  b.innerHTML = `${ic('list')}<span>${s ? 'Saved' : 'Save'}</span>`;
}
function saveDialog() {
  if (!P.id) return;
  const id = P.id;
  const row = (key, name, on, n) => `<label class="srow2 pl-row"><input type="checkbox" data-pl="${key}" ${on ? 'checked' : ''}><span class="tk"></span><span class="st-t"><b>${esc(name)}</b><span>${n} video${n === 1 ? '' : 's'}</span></span></label>`;
  Modal.open(`<div class="smart"><h2>Save to…</h2><div class="smart-list" style="max-height:min(40vh,320px)">
    ${row('later', 'Watch later', inList(LISTS.later, id), LISTS.later.length)}
    ${LISTS.pls.map((p) => row(p.id, p.name, inList(p.items, id), p.items.length)).join('')}</div>
    <form id="plNew" class="pl-new"><input id="plName" maxlength="60" placeholder="New playlist name" aria-label="New playlist name"><button class="btn primary" type="submit">Create</button></form>
    <div class="s-actions between"><span></span><button class="btn" data-act="close">Done</button></div></div>`, 'narrow');
}
Modal.dlg.addEventListener('change', (e) => {
  const c = e.target.closest('[data-pl]'); if (!c || !P.id) return;
  const id = P.id, arr = c.dataset.pl === 'later' ? LISTS.later : LISTS.pls.find((p) => p.id === c.dataset.pl)?.items;
  if (!arr) return;
  const at = arr.findIndex((x) => x.id === id);
  if (c.checked && at < 0) arr.unshift(miniOf(id)); else if (!c.checked && at >= 0) arr.splice(at, 1);
  saveLists(); syncSave();
  c.closest('.srow2').querySelector('.st-t span').textContent = `${arr.length} video${arr.length === 1 ? '' : 's'}`;
});
Modal.dlg.addEventListener('submit', (e) => {
  if (e.target.id !== 'plNew') return;
  e.preventDefault();
  const name = $('#plName').value.trim(); if (!name || !P.id) return;
  LISTS.pls.push({ id: newPlId(), name, items: [miniOf(P.id)] }); saveLists(); syncSave(); saveDialog(); toast(`Saved to “${name}”`);
});
$('#bSave').addEventListener('click', saveDialog);

/* local grids (watch later, playlists) reuse the main grid view */
function localGrid(title, sub, items, { remove, actions } = {}) {
  show('grid');
  Object.assign(G, { key: 'local' + Math.random(), kind: 'local', q: '', next: 0, busy: false, done: true });
  $('#gridTitle').textContent = title; $('#gridSub').textContent = sub; $('#clearHist').hidden = true;
  document.title = title + ' · YTlite';
  const h = $('#gridTitle'); h.style.animation = 'none'; void h.offsetWidth; h.style.animation = '';
  $('#gridActions').innerHTML = actions || '';
  grid.innerHTML = items.map((x) => { const html = cardHTML(x); return remove ? html.replace('<span class="dur', `<button class="dl-x" data-rm="${x.id}" title="Remove" aria-label="Remove from list">${ic('close')}</button><span class="dur`) : html; }).join('');
  $$('.card', grid).forEach((c, i) => reveal(c, i));
  $('#empty').hidden = items.length > 0;
  return items.length;
}
const emptyMsg = (t, s) => { $('#empty').hidden = false; $('#empty').innerHTML = `${ic('list')}<h2>${esc(t)}</h2><p>${esc(s)}</p>`; };
let localCtx = null; // what the grid currently shows, so a remove can re-render it
grid.addEventListener('click', (e) => {
  const rm = e.target.closest('[data-rm]'); if (!rm || !localCtx) return;
  e.preventDefault(); e.stopPropagation();
  const arr = localCtx.arr(); const i = arr.findIndex((x) => x.id === rm.dataset.rm); if (i >= 0) arr.splice(i, 1);
  saveLists(); localCtx.render(); syncSave();
}, true);

XR.later = () => {
  const render = () => { const n = localGrid('Watch later', `${LISTS.later.length} video${LISTS.later.length === 1 ? '' : 's'}`, LISTS.later, { remove: true, actions: LISTS.later.length ? `<button class="btn primary" data-act="plplay" data-pl="later">${ic('play')}Play all</button>` : '' }); if (!n) emptyMsg('Nothing saved yet', 'Use Save on any video to add it here.'); };
  localCtx = { arr: () => LISTS.later, render }; render();
};
XR.playlists = () => {
  localCtx = null; show('grid');
  Object.assign(G, { key: 'pls', kind: 'local', q: '', next: 0, busy: false, done: true });
  $('#gridTitle').textContent = 'Playlists'; $('#gridSub').textContent = `${LISTS.pls.length} playlist${LISTS.pls.length === 1 ? '' : 's'}`; $('#clearHist').hidden = true; document.title = 'Playlists · YTlite';
  $('#gridActions').innerHTML = `<button class="btn primary" data-act="plnew">${ic('plus')}New playlist</button>`;
  grid.innerHTML = LISTS.pls.map((p) => `<a class="card plc" href="#/playlist/${p.id}"><div class="thumb">${p.items[0] ? `<img alt="" src="${esc(p.items[0].thumb)}">` : ''}<span class="dur">${p.items.length} video${p.items.length === 1 ? '' : 's'}</span></div><div class="meta"><div class="txt"><h3>${esc(p.name)}</h3><p class="chn">Playlist</p></div></div></a>`).join('');
  $$('.card', grid).forEach((c, i) => reveal(c, i));
  $('#empty').hidden = LISTS.pls.length > 0; if (!LISTS.pls.length) emptyMsg('No playlists yet', 'Create one here, or use Save on any video.');
};
XR.playlist = (pid) => {
  const p = LISTS.pls.find((x) => x.id === pid);
  if (!p) { location.replace('#/playlists'); return; }
  const render = () => {
    const n = localGrid(p.name, `${p.items.length} video${p.items.length === 1 ? '' : 's'}`, p.items, { remove: true,
      actions: (p.items.length ? `<button class="btn primary" data-act="plplay" data-pl="${p.id}">${ic('play')}Play all</button><button class="btn" data-act="plplay" data-pl="${p.id}" data-shuffle="1">Shuffle</button>` : '') + `<button class="btn" data-act="plrename" data-pl="${p.id}">Rename</button><button class="btn danger" data-act="pldelete" data-pl="${p.id}">Delete</button>` });
    if (!n) emptyMsg('This playlist is empty', 'Use Save on any video to add it.');
  };
  localCtx = { arr: () => p.items, render }; render();
};

/* playback through a list */
let PQ = null;
function playList(key, shuffle) {
  const src = key === 'later' ? LISTS.later : LISTS.pls.find((p) => p.id === key)?.items; if (!src?.length) return;
  const ids = src.map((x) => x.id);
  if (shuffle) for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  PQ = { key, name: key === 'later' ? 'Watch later' : LISTS.pls.find((p) => p.id === key).name, ids, i: 0 };
  location.hash = '#/watch/' + ids[0];
}
const prevWatch = window.onWatch;
window.onWatch = (id) => {
  prevWatch?.(id); syncSave();
  if (PQ) { const i = PQ.ids.indexOf(id); if (i < 0) PQ = null; else PQ.i = i; }
  $('.rel h3').textContent = PQ ? `${PQ.name} · ${PQ.i + 1} of ${PQ.ids.length}` : 'Up next';
  const first = !CM.id || CM.id !== id;
  if (first) { CM.id = id; CM.loaded = false; CM.busy = false; CM.items = []; $('#cmList').innerHTML = ''; $('#cmTitle').textContent = 'Comments'; cmt.hidden = false; CM.sort = 'top'; $$('#cmSort button').forEach((b) => b.classList.toggle('on', b.dataset.sort === 'top')); }
  if (TX.id !== id) { TX.loaded = false; TX.lines = []; if (TX.open) { TX.id = ''; toggleTx(true); } }
};
window.onVideoEnd = (id) => {
  markWatched(id);
  if (!PQ || PQ.ids[PQ.i] !== id) return false;
  const nx = PQ.ids[PQ.i + 1];
  if (!nx) { toast(`Finished “${PQ.name}”`); PQ = null; return true; }
  const m = (LISTS.later.concat(...LISTS.pls.map((p) => p.items))).find((x) => x.id === nx);
  $('#unTitle').textContent = m?.title || 'Next in playlist';
  const u = $('#upnext'); u.classList.remove('show'); void u.offsetWidth; u.classList.add('show');
  clearTimeout(unTimer); unTimer = setTimeout(() => { u.classList.remove('show'); location.hash = '#/watch/' + nx; }, 4000);
  return true;
};
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const k = t.dataset.act, pl = t.dataset.pl;
  if (k === 'plplay') playList(pl, !!t.dataset.shuffle);
  else if (k === 'plnew') {
    Modal.open(`<div class="smart"><h2>New playlist</h2><form id="plNew2" class="pl-new"><input id="plName" maxlength="60" placeholder="Playlist name" data-autofocus aria-label="Playlist name"><button class="btn primary" type="submit">Create</button></form></div>`, 'narrow');
  } else if (k === 'plrename') {
    const p = LISTS.pls.find((x) => x.id === pl); if (!p) return;
    Modal.open(`<div class="smart"><h2>Rename playlist</h2><form id="plRen" data-pl="${p.id}" class="pl-new"><input id="plName" maxlength="60" value="${esc(p.name)}" data-autofocus aria-label="Playlist name"><button class="btn primary" type="submit">Save</button></form></div>`, 'narrow');
  } else if (k === 'pldelete') {
    if (!t.dataset.armed) { t.dataset.armed = '1'; t.textContent = 'Click again to delete'; setTimeout(() => { if (t.isConnected) { delete t.dataset.armed; t.textContent = 'Delete'; } }, 3000); return; }
    LISTS.pls = LISTS.pls.filter((x) => x.id !== pl); saveLists(); location.hash = '#/playlists'; toast('Playlist deleted');
  }
});
Modal.dlg.addEventListener('submit', (e) => {
  const name = $('#plName')?.value.trim();
  if (e.target.id === 'plNew2') { e.preventDefault(); if (!name) return; const p = { id: newPlId(), name, items: [] }; LISTS.pls.push(p); saveLists(); Modal.close(); location.hash = '#/playlist/' + p.id; }
  if (e.target.id === 'plRen') { e.preventDefault(); const p = LISTS.pls.find((x) => x.id === e.target.dataset.pl); if (p && name) { p.name = name; saveLists(); Modal.close(); XR.playlist(p.id); } }
});

/* ================================================================ picture in picture */
const pipOK = !!document.pictureInPictureEnabled;
$('#bPip').innerHTML = `${ic('pip')}<span>Mini window</span>`; $('#bPip').hidden = !pipOK;
$('#bPip').addEventListener('click', async () => {
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else { if (v.readyState < 2) { toast('Wait for the video to load'); return; } await v.requestPictureInPicture(); }
  } catch (e) { toast('Picture-in-picture isn’t available here'); }
});
document.addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'p' && !e.ctrlKey && !e.metaKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && P.info && pipOK) { e.preventDefault(); $('#bPip').click(); } });
$('#bTx').innerHTML = `${ic('text')}<span>Transcript</span>`;

/* ================================================================ stats */
const ST = Object.assign({ days: {}, ch: {}, skipped: 0, vids: {}, total: 0 }, store.get('ytl_stats', {}));
let stDirty = false, stLast = performance.now();
const saveStats = () => { if (!stDirty) return; stDirty = false; const d = Object.keys(ST.days).sort(); while (d.length > 90) delete ST.days[d.shift()]; const c = Object.entries(ST.ch).sort((a, b) => b[1] - a[1]); if (c.length > 60) ST.ch = Object.fromEntries(c.slice(0, 60)); store.set('ytl_stats', ST); };
setInterval(() => {
  const now = performance.now(), dt = Math.min((now - stLast) / 1000, 3); stLast = now;
  if (!P.id || !P.info || v.paused || v.ended || v.readyState < 3) return;
  const rate = 1; // real seconds spent watching, regardless of playback speed
  ST.days[today()] = (ST.days[today()] || 0) + dt * rate; ST.total += dt;
  const c = P.info.channel; if (c) ST.ch[c] = (ST.ch[c] || 0) + dt;
  ST.vids[P.id] = 1; stDirty = true;
  const d = dur(); if (d && v.currentTime / d > 0.9) markWatched(P.id);
}, 1000);
setInterval(saveStats, 10000); addEventListener('beforeunload', saveStats);
window.onSkip = (s) => { ST.skipped += s; stDirty = true; };
const fmtDur = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h} h ${m} min` : m ? `${m} min` : `${s} s`; };
const stv = mkView('view-stats', `<div class="head"><h1>Stats</h1><p>Everything here stays on this device.</p><div class="head-actions"><button class="btn" id="stReset">Reset stats</button></div></div><div id="stBody"></div>`);
views.stats = stv;
function renderStats() {
  saveStats();
  const days = []; for (let i = 6; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); days.push([d.toISOString().slice(0, 10), d.toLocaleDateString(undefined, { weekday: 'short' })]); }
  const vals = days.map(([k]) => ST.days[k] || 0), max = Math.max(60, ...vals);
  const week = vals.reduce((a, b) => a + b, 0), tod = ST.days[today()] || 0;
  const top = Object.entries(ST.ch).sort((a, b) => b[1] - a[1]).slice(0, 8), tmax = top[0]?.[1] || 1;
  const tile = (n, l) => `<div class="tile"><b>${n}</b><span>${l}</span></div>`;
  $('#stBody').innerHTML = `<div class="tiles">${tile(fmtDur(tod), 'Watched today')}${tile(fmtDur(week), 'Last 7 days')}${tile(fmtDur(ST.total), 'All time')}${tile(Object.keys(ST.vids).length, 'Videos watched')}${tile(fmtDur(ST.skipped), 'Sponsor time skipped')}${tile(`${DL.items.length}/${DL.max}`, 'Downloads saved')}</div>
    <h3 class="sec-h">Last 7 days</h3><div class="bars">${days.map(([k, l], i) => `<div class="bcol" title="${fmtDur(vals[i])}"><i style="height:${Math.max(2, (vals[i] / max) * 100)}%"></i><span>${l}</span></div>`).join('')}</div>
    <h3 class="sec-h">Top channels</h3>${top.length ? `<div class="tops">${top.map(([n, s]) => `<div class="top"><span>${esc(n)}</span><div><i style="width:${(s / tmax) * 100}%"></i></div><em>${fmtDur(s)}</em></div>`).join('')}</div>` : '<p class="dim">Watch something and it will show up here.</p>'}`;
}
XR.stats = () => { show('stats'); document.title = 'Stats · YTlite'; renderStats(); };
$('#stReset').addEventListener('click', (e) => {
  const b = e.currentTarget;
  if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Click again to confirm'; setTimeout(() => { delete b.dataset.armed; b.textContent = 'Reset stats'; }, 3000); return; }
  Object.assign(ST, { days: {}, ch: {}, skipped: 0, vids: {}, total: 0 }); stDirty = true; saveStats(); renderStats(); delete b.dataset.armed; b.textContent = 'Reset stats';
});

/* ================================================================ refresh watched downloads */
const WDL = new Set(store.get('ytl_wdl', []));
function markWatched(id) { if (id && DL.items.some((i) => i.id === id) && !WDL.has(id)) { WDL.add(id); store.set('ytl_wdl', [...WDL]); } }
async function autoRefresh() {
  if (!cfg.autorefresh || !navigator.onLine) return;
  const mine = DL.items.filter((i) => WDL.has(i.id));
  if (!mine.length) return;
  for (const i of mine) { await call('dl_delete', { id: i.id }).catch(() => {}); WDL.delete(i.id); }
  store.set('ytl_wdl', [...WDL]);
  await refreshDl();
  const free = Math.min(mine.length, DL.max - dlCount()); if (free <= 0) return;
  const r = await smartCandidates(free); let n = 0;
  for (const x of r.items.slice(0, free)) {
    DATA[x.id] = DATA[x.id] || x;
    try { await call('dl_start', { id: x.id, quality: cfg.dlq, meta: { title: x.title, channel: x.channel, duration: x.duration, thumb: x.thumb } }); DL.active[x.id] = { pct: 0, speed: '', eta: '', meta: x }; n++; } catch { break; }
  }
  renderDlBadge(); renderDlView(true);
  if (n) toast(`Refreshed downloads: removed ${mine.length} watched, added ${n} new`, 5000);
}

/* ================================================================ misc hooks + boot */
window.onInfo = (i) => {
  if (i.cid) { const av = $('#wAvatar'); av.dataset.cid = i.cid; if (AVC[i.cid]) paintAvatar(i.cid, AVC[i.cid]); else { avSeen.delete(i.cid); wantAvatar(i.cid); } }
  syncSave();
};
document.addEventListener('click', (e) => { // channel links inside the watch page should not trigger the card flip logic
  if (e.target.closest('#wAvatar') && P.info?.cid) location.hash = '#/channel/' + P.info.cid;
});
$('#wAvatar').style.cursor = 'pointer';

/* ================================================================ window chrome (title bar is the header) */
const winOp = (op) => { try { window.ipc.postMessage(JSON.stringify({ cmd: 'win', op })); } catch { /* browser preview */ } };
const NODRAG = 'a, button, input, select, textarea, form, kbd, .winctl, .rz';
$('#top').addEventListener('mousedown', (e) => { if (e.button === 0 && !e.target.closest(NODRAG)) winOp('drag'); });
$('#top').addEventListener('dblclick', (e) => { if (!e.target.closest(NODRAG)) winOp('max'); });
$('.sp-drag').addEventListener('mousedown', (e) => { if (e.button === 0) winOp('drag'); });
$('#wMin').addEventListener('click', () => winOp('min'));
$('#wMax').addEventListener('click', () => winOp('max'));
$('#wClose').addEventListener('click', () => winOp('close'));
$$('.rz').forEach((r) => r.addEventListener('mousedown', (e) => { if (e.button === 0) { e.preventDefault(); winOp('rz:' + r.dataset.d); } }));
const MAXI = '<svg viewBox="0 0 12 12"><rect x="2.2" y="2.2" width="7.6" height="7.6" rx="1"/></svg>';
const RESTORE = '<svg viewBox="0 0 12 12"><rect x="1.8" y="3.6" width="6.6" height="6.6" rx="1"/><path d="M3.8 3.6V2.6a.9.9 0 0 1 .9-.9h4.7a.9.9 0 0 1 .9.9v4.7a.9.9 0 0 1-.9.9h-1"/></svg>';

/* ================================================================ first run: splash, setup, welcome */
const splash = $('#splash'), spBody = $('#spBody');
const MB = (n) => (n / 1048576).toFixed(n > 1e8 ? 0 : 1) + ' MB';
let setupHook = null, authHook = null;
const _ev = window.__ev;
window.__ev = (e) => {
  if (e.type === 'win') { document.body.classList.toggle('maxed', !!e.max); $('#wMax').innerHTML = e.max ? RESTORE : MAXI; $('#wMax').setAttribute('aria-label', e.max ? 'Restore' : 'Maximise'); return; }
  if (e.type === 'setup') { setupHook?.(e); return; }
  if (e.type === 'update') { onUpdEvent(e); return; }
  _ev(e);
  if (e.type === 'auth' && e.signed) authHook?.();
};
const setBody = (html) => { spBody.innerHTML = html; splash.classList.toggle('has-body', !!html); spBody.style.animation = 'none'; void spBody.offsetWidth; spBody.style.animation = ''; };

function runSetup(st) {
  const steps = [];
  if (!st.ytdlp) steps.push(['ytdlp', 'Video engine', 'yt-dlp']);
  if (!st.ffmpeg) steps.push(['ffmpeg', 'Video tools', 'ffmpeg, for 1080p and downloads']);
  const row = (id, n, d) => `<div class="sp-step" data-s="${id}"><div class="t"><b>${n} <span style="font-weight:400">· ${d}</span></b><span class="st">Waiting…</span></div><div class="sp-bar"><i></i></div></div>`;
  return new Promise((resolve) => {
    const start = async () => {
      setBody(`<h2 class="sp-h">Getting things ready</h2><p class="sp-p">YTlite is downloading what it needs. This only happens once.</p><div class="sp-steps">${steps.map((s) => row(...s)).join('')}</div><div class="sp-err" id="spErr"></div><div class="sp-act" id="spAct"></div>`);
      setupHook = (e) => {
        const el = $(`.sp-step[data-s="${e.step}"]`), st = el && $('.st', el);
        if (e.step === 'all') {
          setupHook = null;
          if (e.state === 'done') return resolve({ ffmpegFailed: !!e.ffmpegFailed });
          return; // error shown by the ytdlp row; the buttons are added there
        }
        if (!el) return;
        if (e.state === 'start') { st.textContent = 'Downloading…'; el.classList.add('ind'); }
        else if (e.state === 'progress') {
          if (e.unpack) { st.textContent = 'Unpacking…'; el.classList.add('ind'); return; }
          if (e.pct >= 0) { el.classList.remove('ind'); $('.sp-bar i', el).style.width = e.pct + '%'; st.textContent = `${MB(e.done)} of ${MB(e.total)}`; }
          else { el.classList.add('ind'); st.textContent = MB(e.done); }
        } else if (e.state === 'done') { el.classList.remove('ind', 'err'); el.classList.add('done'); st.textContent = 'Ready'; }
        else if (e.state === 'error') {
          el.classList.remove('ind'); el.classList.add('err'); st.textContent = 'Failed';
          if (e.step === 'ytdlp') {
            $('#spErr').textContent = /resolve|connect|network|timed/i.test(e.error || '') ? 'Couldn’t reach the internet. Check your connection and try again.' : (e.error || 'Download failed');
            $('#spAct').innerHTML = '<button class="btn primary" id="spRetry">Try again</button>';
            $('#spRetry').addEventListener('click', start);
          }
        }
      };
      try { await call('setup_run', { only: '' }); } catch (e) { $('#spErr').textContent = e.message; }
    };
    start();
  });
}

function welcome() {
  return new Promise((resolve) => {
    let waiting = false;
    const finish = async () => { authHook = null; await call('welcome_done').catch(() => {}); resolve(); };
    const view = () => setBody(`<h2 class="sp-h">Welcome to YTlite</h2>
      <p class="sp-p">Sign in with Google for your own recommendations and subscriptions, or just carry on as a guest.</p>
      <div class="sp-btns"><button class="btn primary big" id="wgSign" ${waiting ? 'disabled' : ''}>${waiting ? 'Waiting for the sign-in window…' : 'Sign in with Google'}</button>
      <button class="btn big" id="wgGuest">${waiting ? 'Continue as guest instead' : 'Continue as guest'}</button></div>
      <p class="sp-note">Signing in happens on Google’s own page, so YTlite never sees your password. You can sign in or out any time from Settings.</p>`);
    view();
    authHook = finish;
    spBody.addEventListener('click', async (e) => {
      if (e.target.id === 'wgGuest') finish();
      else if (e.target.id === 'wgSign') { waiting = true; view(); try { await call('signin'); } catch (er) { waiting = false; view(); toast(er.message); } }
    });
    addEventListener('focus', () => setTimeout(() => { if (waiting && !AUTH.signed && authHook) { waiting = false; view(); } }, 1200));
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function boot() {
  const t0 = performance.now();
  let st = { ytdlp: true, ffmpeg: true, welcome: true };
  try { st = await call('setup_status'); } catch { /* browser preview */ }
  renderAccount();
  await Promise.allSettled([loadAuth(), refreshDl()]);
  renderDlBadge(); updateOnline();
  // yt-dlp is required; ffmpeg is fetched on first run (or later from Settings)
  let note = '';
  if (!st.ytdlp || (!st.welcome && !st.ffmpeg)) { const r = await runSetup(st); if (r.ffmpegFailed) note = 'ffmpeg couldn’t be installed, so downloads are limited to 720p. You can retry in Settings → Downloads.'; await refreshDl().catch(() => {}); }
  route();
  if (!st.welcome && !AUTH.signed) { await welcome(); route(); }
  else if (!st.welcome) await call('welcome_done').catch(() => {});
  const left = 2100 - (performance.now() - t0); if (left > 0) await wait(left);
  setBody('');
  splash.classList.add('out'); setTimeout(() => splash.remove(), 700);
  if (note) toast(note, 6000);
  if (cfg.autochk !== false && navigator.onLine) setTimeout(() => checkUpdates(false), 2500);
  autoRefresh().catch(() => {});
}
boot();

/* install ffmpeg later from Settings */
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act="getff"]'); if (!b) return;
  b.disabled = true; b.textContent = 'Installing…';
  setupHook = (ev) => {
    if (ev.step === 'ffmpeg' && ev.state === 'progress') b.textContent = ev.unpack ? 'Unpacking…' : ev.pct >= 0 ? `Downloading ${Math.round(ev.pct)}%` : 'Downloading…';
    if (ev.step === 'all') { setupHook = null; if (ev.ffmpegFailed) { toast('Couldn’t install ffmpeg. Check your connection and try again.', 5000); b.disabled = false; b.textContent = 'Try again'; } else { toast('ffmpeg installed. Downloads can now reach 1080p.'); refreshDl().catch(() => {}); } }
  };
  call('setup_run', { only: 'ffmpeg' }).catch((er) => { toast(er.message); b.disabled = false; });
});
/* ================================================================ updates */
const upd = document.createElement('div'); upd.id = 'updcard'; upd.hidden = true; document.body.append(upd);
let UPD = null;
function mdLite(t) {
  const f = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  let html = '', list = false;
  for (const l of String(t).split('\n')) {
    const m = l.match(/^\s*[-*]\s+(.*)/);
    if (m) { if (!list) { html += '<ul>'; list = true; } html += `<li>${f(m[1])}</li>`; }
    else { if (list) { html += '</ul>'; list = false; } if (l.trim()) html += `<p>${f(l)}</p>`; }
  }
  return html + (list ? '</ul>' : '');
}
async function checkUpdates(manual) {
  try {
    const r = await call('update_check');
    if (ABOUT) ABOUT.latest = r;
    if (r.available) { if (!manual && sessionStorage.getItem('ytl_upd_later') === r.version) return r; showUpdate(r); }
    else if (manual) toast(`You’re up to date (v${r.current})`);
    return r;
  } catch (e) { if (manual) toast(e.message, 4000); }
}
function showUpdate(r) {
  UPD = r; upd.hidden = false; upd.classList.remove('busy');
  upd.innerHTML = `<div class="u-h"><span class="u-i">${ic('dl')}</span><div><b>YTlite ${esc(r.version)} is available</b><span>You have ${esc(r.current)}</span></div><button class="u-x" data-u="later" aria-label="Later">${ic('close')}</button></div>
    <div class="u-notes">${mdLite(r.notes || '')}</div><div class="u-bar"><i></i></div>
    <div class="u-act"><button class="btn primary" data-u="go">Update now</button><button class="btn" data-u="later">Later</button></div>`;
  requestAnimationFrame(() => upd.classList.add('show'));
}
function updError(m) { upd.classList.remove('busy'); $('.u-act', upd).innerHTML = `<span class="u-err">${esc(m)}</span><button class="btn" data-u="go">Try again</button>`; }
function onUpdEvent(e) {
  if (e.state === 'progress') { $('.u-bar i', upd).style.width = Math.max(0, e.pct) + '%'; const s = $('#uSt'); if (s) s.textContent = e.pct >= 0 ? `Downloading… ${Math.round(e.pct)}%` : 'Downloading…'; }
  else if (e.state === 'ready') { $('.u-bar i', upd).style.width = '100%'; const s = $('#uSt'); if (s) s.textContent = 'Restarting to install…'; }
  else if (e.state === 'error') updError(e.error || 'The update failed.');
}
upd.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-u]'); if (!b || !UPD) return;
  if (b.dataset.u === 'later') { sessionStorage.setItem('ytl_upd_later', UPD.version); upd.classList.remove('show'); setTimeout(() => { upd.hidden = true; }, 350); return; }
  upd.classList.add('busy'); $('.u-act', upd).innerHTML = '<span class="dim" id="uSt">Downloading…</span>';
  try { await call('update_install', { url: UPD.url }); } catch (er) { updError(er.message); }
});
document.addEventListener('click', async (e) => {
  if (!e.target.closest('[data-act="chkupd"]')) return;
  const r = await checkUpdates(true); if (r?.available) Modal.close();
});