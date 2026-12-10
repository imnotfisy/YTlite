'use strict';
/* YTlite 1.1: more ways to watch, a local library (following, queue, backup), better search, richer downloads,
   app settings (tray, notifications, startup, portable) and languages. Loaded last; shares the other scripts' globals. */

Object.assign(ICONS, {
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 20a1.9 1.9 0 0 0 3.4 0"/>',
  queue: '<path d="M3 6h13M3 12h13M3 18h7"/><path class="f" d="M17 14v6l5-3z"/>',
  moon: '<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/>',
  loop: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  phones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><path d="M4 15h3v5H5a1 1 0 0 1-1-1zM20 15h-3v5h2a1 1 0 0 0 1-1z"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  cc: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3"/>',
  up: '<path d="M12 4v11m0-11L7.5 8.5M12 4l4.5 4.5M5 20h14"/>',
  magnify: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  top: '<path d="M12 19V6m0 0l-5 5m5-5l5 5"/>',
});
const J = (k, d) => store.get(k, d);
const inBackground = () => document.hidden || !document.hasFocus();
const idleTag = (t) => /INPUT|TEXTAREA|SELECT/.test(t.tagName) && t.type !== 'range';
const APPX = { startup: false };

/* ================================================================ watching: sleep timer */
const SL = { until: 0, end: false, t: 0, pick: 0 };
const mSleep = (() => { const w = document.createElement('div'); w.className = 'mwrap'; w.innerHTML = `<button class="cb" id="cSleep" title="Sleep timer"></button><div class="menu" id="mSleep"></div>`; $('#cSpeed').parentElement.before(w); return w; })();
$('#cSleep').innerHTML = ic('moon');
function buildSleepMenu() { mkMenu($('#mSleep'), [[0, 'Off'], [15, '15 minutes'], [30, '30 minutes'], [45, '45 minutes'], [60, '1 hour'], ['end', 'End of video']], SL.pick, (x) => setSleep(x === 'end' ? 'end' : +x)); }
function setSleep(x) {
  clearInterval(SL.t); SL.until = 0; SL.end = false; SL.pick = x; a.volume = v.volume = cfg.vol;
  if (x === 'end') { SL.end = true; toast('Sleep timer: stops after this video'); }
  else if (x > 0) { SL.until = Date.now() + x * 60000; SL.t = setInterval(sleepTick, 1000); toast(`Sleep timer: ${x} minutes`); }
  else toast('Sleep timer off');
  $('#cSleep').classList.toggle('lit', !!(SL.until || SL.end)); buildSleepMenu();
}
function sleepTick() {
  const left = SL.until - Date.now();
  if (left <= 0) { pause(); setSleep(0); toast('Sleep timer: paused'); return; }
  if (left < 10000) { const f = left / 10000; a.volume = v.volume = cfg.vol * f; } // gentle fade out
}
buildSleepMenu();
$('#cSleep').addEventListener('click', (e) => { e.stopPropagation(); const m = $('#mSleep'), o = m.classList.contains('open'); closeMenus(); m.classList.toggle('open', !o); });

/* ================================================================ watching: A–B loop */
const AB = { a: null, b: null, t: 0 };
{ const b = document.createElement('button'); b.className = 'cb'; b.id = 'cLoop'; b.title = 'Loop a section: press to set start, again to set end, again to clear  ( [  ]  \\ )'; b.innerHTML = ic('loop'); $('#cSpeed').parentElement.before(b); }
const abMark = document.createElement('div'); abMark.id = 'abmark'; bar.append(abMark);
function abUpdate() {
  const d = dur() || 1;
  abMark.style.display = AB.a == null ? 'none' : 'block';
  if (AB.a != null) { abMark.style.left = (AB.a / d) * 100 + '%'; abMark.style.width = (AB.b != null ? ((AB.b - AB.a) / d) * 100 : 0.5) + '%'; }
  $('#cLoop').classList.toggle('lit', AB.a != null);
  clearInterval(AB.t);
  if (AB.b != null) AB.t = setInterval(() => { if (!v.paused && v.currentTime >= AB.b) seek(AB.a); }, 80);
}
function abStep() {
  if (!P.info) return;
  if (AB.a == null) { AB.a = v.currentTime; toast(`Loop starts at ${fmtT(AB.a)}. Press again to set the end`); }
  else if (AB.b == null) { if (v.currentTime - AB.a < 1) { toast('Pick an end point later in the video'); return; } AB.b = v.currentTime; toast(`Looping ${fmtT(AB.a)} to ${fmtT(AB.b)}`); seek(AB.a); }
  else { AB.a = AB.b = null; toast('Loop cleared'); }
  abUpdate();
}
$('#cLoop').addEventListener('click', (e) => { e.stopPropagation(); abStep(); });

/* ================================================================ watching: audio only */
const AO = { on: false, prev: 0 };
{ const b = document.createElement('button'); b.className = 'cb'; b.id = 'cAudio'; b.title = 'Audio only (a): saves data by loading the lowest picture quality'; b.innerHTML = ic('phones'); $('#cSpeed').parentElement.before(b); }
const aoArt = document.createElement('div'); aoArt.id = 'aoArt'; aoArt.innerHTML = '<img alt=""><div class="eq"><i></i><i></i><i></i><i></i><i></i></div><p>Audio only</p>'; $('.frame').append(aoArt);
const _pq = pickQuality; pickQuality = (list) => (AO.on ? list[0] : _pq(list));
function aoApply() { stage.classList.toggle('aonly', AO.on || !!P.info?.audioOnly); $('#cAudio').classList.toggle('lit', AO.on); $('img', aoArt).src = poster.src || ''; }
function aoSet(on) {
  AO.on = on;
  if (P.split && P.info?.video.length > 1) {
    const keep = cfg.quality;
    if (on) { AO.prev = P.qh; setQuality(P.info.video[0].h); } else if (AO.prev) setQuality(AO.prev);
    cfg.quality = keep; saveCfg();
  }
  aoApply(); toast(on ? 'Audio only on' : 'Audio only off');
}
$('#cAudio').addEventListener('click', (e) => { e.stopPropagation(); aoSet(!AO.on); });

/* ================================================================ watching: captions for downloaded videos */
{ const b = document.createElement('button'); b.className = 'cb'; b.id = 'cCC'; b.title = 'Captions (c)'; b.hidden = true; b.innerHTML = ic('cc'); $('#cSpeed').parentElement.before(b); }
let ccURL = '';
async function loadCaptions(i) {
  $$('track', v).forEach((t) => t.remove()); $('#cCC').hidden = true; $('#cCC').classList.remove('lit');
  if (ccURL) { URL.revokeObjectURL(ccURL); ccURL = ''; }
  if (!i.local || !i.subs) return;
  try {
    const txt = await (await fetch(i.subs)).text();
    if (P.info !== i) return;
    ccURL = URL.createObjectURL(new Blob([txt], { type: 'text/vtt' }));
    const t = document.createElement('track'); t.kind = 'subtitles'; t.label = 'English'; t.srclang = 'en'; t.src = ccURL; v.append(t);
    t.track.mode = 'hidden'; $('#cCC').hidden = false;
  } catch { /* no captions */ }
}
function ccToggle() { const t = v.textTracks[0]; if (!t) return; const on = t.mode !== 'showing'; t.mode = on ? 'showing' : 'hidden'; $('#cCC').classList.toggle('lit', on); toast(on ? 'Captions on' : 'Captions off'); }
$('#cCC').addEventListener('click', (e) => { e.stopPropagation(); ccToggle(); });

/* ================================================================ watching: hooks + media keys + more shortcuts */
const prevOnInfo = window.onInfo;
window.onInfo = (i) => {
  prevOnInfo?.(i);
  i.audioOnly = !!(i.local && i.kind === 'audio');
  if (AB.a != null) { AB.a = AB.b = null; abUpdate(); }
  loadCaptions(i); setMediaMeta(i);
  queueMicrotask(() => { aoApply(); syncFollowButtons(); syncQueueButton(); }); // the player records the new video right after this hook
};
const msOK = 'mediaSession' in navigator;
function setMediaMeta(i) {
  if (!msOK) return;
  try { navigator.mediaSession.metadata = new MediaMetadata({ title: i.title, artist: i.channel, album: 'YTlite', artwork: [{ src: i.thumb, sizes: '1280x720' }] }); } catch { /* unsupported */ }
}
if (msOK) {
  const ms = navigator.mediaSession, set = (n, f) => { try { ms.setActionHandler(n, f); } catch { /* unsupported action */ } };
  set('play', () => play()); set('pause', () => pause());
  set('seekbackward', () => seek(v.currentTime - 10)); set('seekforward', () => seek(v.currentTime + 10));
  set('seekto', (d) => seek(d.seekTime)); set('nexttrack', () => playNext());
  v.addEventListener('play', () => { ms.playbackState = 'playing'; }); v.addEventListener('pause', () => { ms.playbackState = 'paused'; });
  v.addEventListener('timeupdate', () => { try { if (isFinite(v.duration)) ms.setPositionState({ duration: v.duration, position: Math.min(v.currentTime, v.duration), playbackRate: v.playbackRate }); } catch { /* ignore */ } });
}
function playNext() {
  if (QUEUE.length) return qPlay(QUEUE[0].id);
  if (typeof PQ !== 'undefined' && PQ && PQ.ids[PQ.i + 1]) { location.hash = '#/watch/' + PQ.ids[PQ.i + 1]; return; }
  if (P.related[0]) location.hash = '#/watch/' + P.related[0].id;
}
const SHORTCUTS = [['Space / K', 'Play / pause'], ['J / L', 'Back / forward 10 s'], ['← / →', 'Back / forward 5 s'], ['↑ / ↓', 'Volume'], ['< / >', 'Slower / faster'], ['M', 'Mute'], ['F', 'Fullscreen'], ['T', 'Theater mode'], ['I', 'Mini player'],
  ['P', 'Mini window (picture in picture)'], ['A', 'Audio only'], ['C', 'Captions (downloaded videos)'], ['[ / ] / \\', 'Loop start / end / clear'], ['Q', 'Add to queue'], ['Shift + N', 'Next video'], ['0–9', 'Jump to 0–90 %'], ['/', 'Search'], ['?', 'This list']];
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || idleTag(document.activeElement)) return;
  if (Modal.isOpen()) return;
  const k = e.key;
  if (k === '?') { e.preventDefault(); Modal.open(`<div class="m-single"><h2>Keyboard shortcuts</h2><div class="keys">${SHORTCUTS.map(([a, d]) => `<div><kbd>${a}</kbd><span>${d}</span></div>`).join('')}</div><div class="s-actions"><button class="btn primary" data-act="mclose">Done</button></div></div>`, 'narrow'); return; }
  if (!P.info || S.mode === 'hidden') return;
  const act = { '<': () => { const r = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]; setRate(r[Math.max(0, r.indexOf(P.rate) - 1)] ?? 1); toast(`Speed ${P.rate}×`); },
    '>': () => { const r = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]; setRate(r[Math.min(r.length - 1, r.indexOf(P.rate) + 1)] ?? 1); toast(`Speed ${P.rate}×`); },
    a: () => aoSet(!AO.on), c: ccToggle, q: () => qAddCurrent(), N: playNext,
    '[': () => { AB.a = v.currentTime; AB.b = null; abUpdate(); toast(`Loop starts at ${fmtT(AB.a)}`); },
    ']': () => { if (AB.a == null) AB.a = 0; if (v.currentTime - AB.a < 1) return; AB.b = v.currentTime; abUpdate(); toast(`Looping ${fmtT(AB.a)} to ${fmtT(AB.b)}`); seek(AB.a); },
    '\\': () => { AB.a = AB.b = null; abUpdate(); toast('Loop cleared'); } }[k];
  if (act) { e.preventDefault(); act(); }
});
document.addEventListener('click', (e) => { if (e.target.closest('[data-act="mclose"]')) Modal.close(); });

/* ================================================================ library: queue */
const QUEUE = J('ytl_queue', []);
const qSave = () => { store.set('ytl_queue', QUEUE); renderQueue(); };
const slim = (v) => ({ id: v.id, title: v.title, channel: v.channel, cid: v.cid || '', duration: v.duration || 0, views: v.views ?? null, thumb: v.thumb || `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, verified: !!v.verified });
function qAdd(v, next) {
  if (!v?.id) return;
  const i = QUEUE.findIndex((x) => x.id === v.id); if (i >= 0) QUEUE.splice(i, 1);
  next ? QUEUE.unshift(slim(v)) : QUEUE.push(slim(v));
  qSave(); toast(next ? 'Playing next' : `Added to queue (${QUEUE.length})`);
}
function qAddCurrent() { const i = P.info; if (!i) return; qAdd({ id: i.id, title: i.title, channel: i.channel, cid: i.cid, duration: i.duration, views: i.views, thumb: DATA[i.id]?.thumb || i.thumb }); syncQueueButton(); }
function qPlay(id) { const i = QUEUE.findIndex((x) => x.id === id); if (i >= 0) { QUEUE.splice(i, 1); qSave(); } location.hash = '#/watch/' + id; }
function syncQueueButton() { const b = $('#bQueue'); if (!b) return; const on = P.id && QUEUE.some((x) => x.id === P.id); b.innerHTML = `${ic('queue')}<span>${on ? 'In queue' : 'Queue'}</span>`; b.classList.toggle('lit', !!on); }
const qBtn = $('#btnQueue');
qBtn.innerHTML = ic('queue') + '<em class="badge" hidden></em>';
const qp = document.createElement('aside'); qp.id = 'qpanel'; qp.innerHTML = `<div class="qp-h"><b>Queue</b><span id="qCount"></span><button class="btn" id="qClear">Clear</button><button class="u-x" id="qX" aria-label="Close">${ic('close')}</button></div><div id="qList"></div>`;
document.body.append(qp);
let qDrag = -1;
function renderQueue() {
  const n = QUEUE.length, bd = $('.badge', qBtn); bd.textContent = n; bd.hidden = !n;
  $('#qCount').textContent = n ? `${n} video${n === 1 ? '' : 's'}` : '';
  $('#qList').innerHTML = n ? QUEUE.map((x, i) => `<div class="qi" draggable="true" data-i="${i}" data-id="${x.id}"><img alt="" src="${esc(x.thumb)}"><div class="qt"><b>${esc(x.title)}</b><span>${esc(x.channel)}${x.duration ? ' · ' + fmtT(x.duration) : ''}</span></div>
    <button class="qa" data-qa="top" title="Play next">${ic('top')}</button><button class="qa" data-qa="rm" title="Remove">${ic('close')}</button></div>`).join('') : `<p class="dim q-empty">Nothing queued. Press <kbd>Q</kbd> on a video, or the + on any video card, and they play in this order when the current one ends.</p>`;
  syncQueueButton();
}
qBtn.addEventListener('click', () => qp.classList.toggle('open'));
$('#qX').addEventListener('click', () => qp.classList.remove('open'));
$('#qClear').addEventListener('click', () => { QUEUE.length = 0; qSave(); });
$('#qList').addEventListener('click', (e) => {
  const it = e.target.closest('.qi'); if (!it) return;
  const qa = e.target.closest('[data-qa]');
  if (qa?.dataset.qa === 'rm') { QUEUE.splice(+it.dataset.i, 1); qSave(); return; }
  if (qa?.dataset.qa === 'top') { QUEUE.unshift(...QUEUE.splice(+it.dataset.i, 1)); qSave(); return; }
  qPlay(it.dataset.id);
});
$('#qList').addEventListener('dragstart', (e) => { const it = e.target.closest('.qi'); if (!it) return; qDrag = +it.dataset.i; it.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', it.dataset.id); });
$('#qList').addEventListener('dragover', (e) => { if (qDrag < 0) return; e.preventDefault(); $$('.qi.over', qp).forEach((x) => x.classList.remove('over')); e.target.closest('.qi')?.classList.add('over'); });
$('#qList').addEventListener('drop', (e) => { const it = e.target.closest('.qi'); if (qDrag < 0 || !it) return; e.preventDefault(); const to = +it.dataset.i; QUEUE.splice(to, 0, ...QUEUE.splice(qDrag, 1)); qDrag = -1; qSave(); });
$('#qList').addEventListener('dragend', () => { qDrag = -1; $$('.qi', qp).forEach((x) => x.classList.remove('drag', 'over')); });
document.addEventListener('click', (e) => { // + on a video card (shift = play next)
  const b = e.target.closest('.cq'); if (!b) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const v0 = DATA[b.dataset.q]; if (v0) { qAdd(v0, e.shiftKey); b.classList.add('ok'); setTimeout(() => b.classList.remove('ok'), 900); }
}, true);

const prevEnd = window.onVideoEnd;
window.onVideoEnd = (id) => {
  if (SL.end) { setSleep(0); toast('Sleep timer: stopped after this video'); if (typeof markWatched === 'function') markWatched(id); return true; }
  if (QUEUE.length) {
    if (typeof markWatched === 'function') markWatched(id);
    const nx = QUEUE[0]; $('#unTitle').textContent = nx.title;
    const u = $('#upnext'); u.classList.remove('show'); void u.offsetWidth; u.classList.add('show');
    clearTimeout(unTimer); unTimer = setTimeout(() => { u.classList.remove('show'); qPlay(nx.id); }, 5000);
    return true;
  }
  const r = prevEnd ? prevEnd(id) : false;
  if (!r && cfg.autodelplayed && P.info?.local) call('dl_delete', { id }).then(() => refreshDl()).catch(() => {});
  return r;
};

/* ================================================================ library: following (no account needed) */
const FW = { list: J('ytl_subs', []), feed: J('ytl_feed', {}), seen: J('ytl_seen', {}), fresh: J('ytl_new', []), busy: false, here: false };
const fwSave = () => { store.set('ytl_subs', FW.list); store.set('ytl_feed', FW.feed); store.set('ytl_seen', FW.seen); store.set('ytl_new', FW.fresh); };
const isFollowing = (cid) => FW.list.some((x) => x.cid === cid);
function follow(cid, name) {
  if (!cid) return;
  if (isFollowing(cid)) { FW.list = FW.list.filter((x) => x.cid !== cid); delete FW.feed[cid]; delete FW.seen[cid]; fwSave(); toast(`Unfollowed ${name || 'channel'}`); }
  else { FW.list.push({ cid, name: name || cid, t: Date.now() }); fwSave(); toast(`Following ${name || 'channel'}`); refreshChannel(cid, true).then(() => { if (FW.here) XR.following(); }); }
  syncFollowButtons(); renderFwBadge();
}
{
  const b = document.createElement('button'); b.className = 'btn'; b.id = 'bFollow'; $('.chan').append(b);
  b.addEventListener('click', () => { if (P.info?.cid) follow(P.info.cid, P.info.channel); });
  const c = document.createElement('button'); c.className = 'btn'; c.id = 'chFollow'; $('#chMeta').after(c);
  c.addEventListener('click', () => { if (CH.cid) follow(CH.cid, $('#chName').textContent); });
  new MutationObserver(() => syncFollowButtons()).observe($('#chName'), { childList: true, characterData: true, subtree: true });
}
function syncFollowButtons() {
  const set = (el, cid) => { if (!el) return; el.hidden = !cid; const on = isFollowing(cid); el.innerHTML = `${ic('bell')}<span>${on ? 'Following' : 'Follow'}</span>`; el.classList.toggle('lit', on); };
  set($('#bFollow'), P.info?.cid && !P.info.local ? P.info.cid : ''); set($('#chFollow'), CH.cid);
}
function renderFwBadge() {
  const n = $('.nav[data-h="#/following"]'); if (!n) return;
  let b = $('.badge', n); if (!b) { b = document.createElement('em'); b.className = 'badge'; n.append(b); }
  b.textContent = FW.fresh.length; b.hidden = !FW.fresh.length; b.classList.toggle('new', !!FW.fresh.length);
}
{ const sub = $('.nav[data-h="#/subs"]'); const a2 = document.createElement('a'); a2.className = 'nav'; a2.href = '#/following'; a2.dataset.h = '#/following'; a2.innerHTML = `${ic('bell')}<span>Following</span>`; sub.after(a2); renderFwBadge(); }
async function refreshChannel(cid, quiet) {
  try {
    const r = await call('channel', { cid, tab: 'videos', start: 0, count: 8 });
    const prev = FW.seen[cid], seen = prev || {}, now = Date.now(), found = [];
    r.items.forEach((x) => { if (!seen[x.id]) { seen[x.id] = now; if (prev && !quiet) found.push(slim(x)); } });
    const keep = {}; Object.keys(seen).sort((p, q) => seen[q] - seen[p]).slice(0, 40).forEach((i) => { keep[i] = seen[i]; }); FW.seen[cid] = keep;
    FW.feed[cid] = { t: now, items: r.items.map(slim) };
    const f = FW.list.find((x) => x.cid === cid); if (f && r.name) f.name = r.name;
    found.forEach((x) => { if (!FW.fresh.includes(x.id)) FW.fresh.push(x.id); });
    fwSave(); return found;
  } catch { return []; }
}
async function refreshAll(force) {
  if (FW.busy || !navigator.onLine || !FW.list.length) return;
  FW.busy = true;
  const todo = FW.list.filter((f) => force || !FW.feed[f.cid] || Date.now() - FW.feed[f.cid].t > 25 * 60000), found = []; let i = 0;
  const worker = async () => { while (i < todo.length) { const f = todo[i++]; found.push(...(await refreshChannel(f.cid))); } };
  await Promise.all([worker(), worker()]);
  FW.busy = false; renderFwBadge();
  if (found.length) announceNew(found);
  if (FW.here) XR.following();
}
function announceNew(found) {
  const n = found.length;
  if (cfg.notif !== false && inBackground()) call('notify', { title: n === 1 ? found[0].channel : `${n} new videos`, body: found.slice(0, 3).map((x) => x.title).join(' · ') }).catch(() => {});
  else toast(`${n} new video${n === 1 ? '' : 's'} from channels you follow`, 4000);
}
XR.following = () => {
  FW.here = true; localCtx = null;
  const fresh = new Set(FW.fresh), all = [];
  for (const f of FW.list) (FW.feed[f.cid]?.items || []).forEach((x, idx) => all.push({ x, idx, t: FW.seen[f.cid]?.[x.id] || 0 }));
  all.sort((p, q) => (fresh.has(q.x.id) - fresh.has(p.x.id)) || p.idx - q.idx || q.t - p.t);
  const n = localGrid('Following', `${FW.list.length} channel${FW.list.length === 1 ? '' : 's'}${FW.busy ? ' · checking for new videos…' : ''}`, all.map((o) => o.x),
    { actions: `<button class="btn" data-m="fwrefresh">${ic('replay')}Refresh</button><button class="btn" data-m="fwmanage">Channels</button>` });
  if (!n) emptyMsg(FW.list.length ? 'Checking your channels…' : 'Not following anyone yet', FW.list.length ? 'New videos appear here in a moment.' : 'Open a channel or a video and press Follow. You get their newest videos here without signing in. You can also import a YouTube Takeout subscriptions file in Settings → Library.');
  $$('.card', grid).forEach((c) => { if (fresh.has(c.dataset.id)) c.querySelector('.thumb')?.insertAdjacentHTML('beforeend', '<span class="newtag">NEW</span>'); });
  if (FW.fresh.length) { FW.fresh = []; fwSave(); renderFwBadge(); }
  if (FW.list.some((f) => !FW.feed[f.cid])) refreshAll(false);
};
addEventListener('hashchange', () => { FW.here = location.hash.startsWith('#/following'); });
function openFollowManager() {
  Modal.open(`<div class="m-single"><h2>Channels you follow</h2>${FW.list.length ? `<div class="fw-list">${FW.list.map((f) => `<div class="fw-row"><a href="#/channel/${esc(f.cid)}" data-act="mclose">${esc(f.name)}</a><button class="btn danger" data-m="unfollow" data-cid="${esc(f.cid)}">Unfollow</button></div>`).join('')}</div>` : '<p class="lead">No channels yet.</p>'}
    <div class="s-actions"><button class="btn primary" data-act="mclose">Done</button></div></div>`, 'narrow');
}

/* ================================================================ search: suggestions, history, filters */
let SH = J('ytl_sh', []);
const pushSH = (q) => { SH = [q, ...SH.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 15); store.set('ytl_sh', SH); };
const sugg = document.createElement('div'); sugg.id = 'sugg'; $('#searchForm').append(sugg);
let sIdx = -1, sItems = [], sHist = false, sTimer = 0, sTok = 0, sTyped = '';
const sgIcon = (h) => ic(h ? 'later' : 'magnify');
function showSugg(items, hist) {
  sItems = items; sHist = hist; sIdx = -1;
  if (!items.length) { sugg.classList.remove('open'); return; }
  sugg.innerHTML = (hist ? '<div class="sg-h">Recent searches</div>' : '') + items.map((t, i) => `<div class="sg" data-i="${i}">${sgIcon(hist)}<span>${esc(t)}</span>${hist ? `<button class="sx" data-del="${i}" aria-label="Remove">${ic('close')}</button>` : ''}</div>`).join('');
  sugg.classList.add('open');
}
function suggestNow() {
  const q = $('#q').value.trim(); sTyped = $('#q').value;
  clearTimeout(sTimer);
  if (!q) { showSugg(SH.slice(0, 8), true); return; }
  if (!navigator.onLine) { showSugg(SH.filter((x) => x.toLowerCase().includes(q.toLowerCase())).slice(0, 6), true); return; }
  const tok = ++sTok;
  sTimer = setTimeout(async () => { try { const r = await call('suggest', { q }); if (tok === sTok && document.activeElement === $('#q')) showSugg(r.slice(0, 8), false); } catch { /* none */ } }, 150);
}
$('#q').addEventListener('input', suggestNow);
$('#q').addEventListener('focus', suggestNow);
$('#q').addEventListener('blur', () => setTimeout(() => sugg.classList.remove('open'), 150));
$('#q').addEventListener('keydown', (e) => {
  if (!sugg.classList.contains('open')) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); const n = sItems.length; sIdx = e.key === 'ArrowDown' ? (sIdx + 1) % (n + 1) : (sIdx - 1 + (n + 1)) % (n + 1);
    if (sIdx === n) { sIdx = -1; } $$('.sg', sugg).forEach((el, i) => el.classList.toggle('on', i === sIdx));
    $('#q').value = sIdx >= 0 ? sItems[sIdx] : sTyped;
  } else if (e.key === 'Escape') sugg.classList.remove('open');
});
sugg.addEventListener('mousedown', (e) => {
  e.preventDefault();
  const x = e.target.closest('.sx');
  if (x) { SH.splice(+x.dataset.del, 1); store.set('ytl_sh', SH); showSugg(SH.slice(0, 8), true); return; }
  const it = e.target.closest('.sg'); if (!it) return;
  $('#q').value = sItems[+it.dataset.i]; sugg.classList.remove('open'); $('#searchForm').requestSubmit();
});
$('#searchForm').addEventListener('submit', () => { const q = $('#q').value.trim(); if (q) pushSH(q); sugg.classList.remove('open'); });

window.SF = { sort: 0, date: 0, kind: 0, dur: 0 };
const fbar = document.createElement('div'); fbar.id = 'sfilters'; fbar.hidden = true;
const fsel = (k, label, opts) => `<label class="fsel"><span>${label}</span><select class="sel" data-sf="${k}">${opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>`;
fbar.innerHTML = fsel('sort', 'Sort by', [[0, 'Relevance'], [2, 'Upload date'], [3, 'View count'], [1, 'Rating']]) + fsel('date', 'Uploaded', [[0, 'Any time'], [1, 'Last hour'], [2, 'Today'], [3, 'This week'], [4, 'This month'], [5, 'This year']])
  + fsel('dur', 'Length', [[0, 'Any'], [1, 'Under 4 minutes'], [3, '4 to 20 minutes'], [2, 'Over 20 minutes']]) + fsel('kind', 'Type', [[0, 'All'], [1, 'Videos']]);
$('#view-grid .head').after(fbar);
fbar.addEventListener('change', (e) => { const k = e.target.dataset.sf; if (!k) return; SF[k] = +e.target.value; route(); });
const _openGrid = openGrid;
openGrid = function (kind, key, ...rest) { fbar.hidden = kind !== 'search'; if (kind === 'search') $$('select', fbar).forEach((s) => { s.value = SF[s.dataset.sf]; }); return _openGrid(kind, key, ...rest); };

/* ================================================================ downloads: audio, options, storage */
function dlOpts(kind) { return { kind: kind || 'video', quality: Math.min(cfg.dlq || 720, DL.ffmpeg ? 2160 : 720), afmt: cfg.afmt || 'm4a', subs: !!cfg.dlsubs && kind !== 'audio', embed: !!cfg.dlembed }; }
{ const b = document.createElement('button'); b.id = 'bDlA'; b.className = 'btn'; b.title = 'Download just the audio (MP3 or M4A)'; b.innerHTML = `${ic('phones')}<span>Audio</span>`; $('#bDl').after(b); b.addEventListener('click', () => { if (P.id) startDownload(P.id, 'audio'); }); }
{ const b = document.createElement('button'); b.id = 'bQueue'; b.className = 'btn'; b.title = 'Add to queue (q)'; $('#bSave').before(b); b.addEventListener('click', qAddCurrent); syncQueueButton(); }
const _sync = syncDlButton;
syncDlButton = function () { _sync(); const b = $('#bDlA'); if (!b || !P.id) return; const busy = DL.items.some((i) => i.id === P.id) || DL.active[P.id] || DLQ.has(P.id) || !!P.info?.local; b.disabled = !!busy; };
async function applyAutoDelete() {
  if (!cfg.dlage || !navigator.onLine) return;
  const cut = Date.now() / 1000 - cfg.dlage * 86400;
  const old = DL.items.filter((i) => (i.added || 0) < cut);
  for (const i of old) await call('dl_delete', { id: i.id }).catch(() => {});
  if (old.length) { await refreshDl(); toast(`Removed ${old.length} old download${old.length === 1 ? '' : 's'}`); }
}
async function updateDisk() {
  try {
    const d = await call('disk'), el = $('#dskInfo'); if (!el) return;
    const used = DL.bytes, pct = d.total ? Math.max(1.5, ((d.total - d.free) / d.total) * 100) : 0;
    el.textContent = d.total ? `${fmtBytes(used)} used by YTlite downloads · ${fmtBytes(d.free)} free of ${fmtBytes(d.total)}` : `${fmtBytes(used)} used by YTlite downloads`;
    const bar = $('#dskBar'); if (bar) { bar.style.width = pct + '%'; bar.parentElement.hidden = !d.total; }
  } catch { /* offline preview */ }
}

/* ================================================================ library: backup and import */
function exportBackup() {
  const data = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^(ytl_|ytb_)/.test(k) && k !== 'ytl_av') data[k] = localStorage.getItem(k); }
  return JSON.stringify({ app: 'YTlite', v: 1, saved: new Date().toISOString(), data });
}
function applyBackup(o) {
  const d = o.data || {}; let n = 0;
  const merge = (key, kf, cap) => { if (d[key] == null) return; let inc; try { inc = JSON.parse(d[key]); } catch { return; } const cur = J(key, []), have = new Set(cur.map(kf)); inc.forEach((x) => { if (!have.has(kf(x))) { cur.push(x); n++; } }); store.set(key, cap ? cur.slice(0, cap) : cur); };
  merge('ytl_subs', (x) => x.cid); merge('ytb_hist', (x) => x.id, 200); merge('ytl_sh', (x) => String(x).toLowerCase(), 15); merge('ytl_queue', (x) => x.id);
  if (d.ytl_lists) { try { const inc = JSON.parse(d.ytl_lists), cur = J('ytl_lists', { later: [], pls: [] }); cur.later = cur.later || []; cur.pls = cur.pls || [];
    (inc.later || []).forEach((x) => { if (!cur.later.some((y) => y.id === x.id)) { cur.later.push(x); n++; } }); (inc.pls || []).forEach((p) => { if (!cur.pls.some((q) => q.id === p.id)) { cur.pls.push(p); n++; } }); store.set('ytl_lists', cur); } catch { /* skip */ } }
  for (const k of Object.keys(d)) if (['ytb_cfg', 'ytb_pos', 'ytl_stats', 'ytl_wdl', 'ytl_dlq', 'ytl_feed', 'ytl_seen', 'ytl_new'].includes(k) && localStorage.getItem(k) == null) localStorage.setItem(k, d[k]);
  return n;
}
const csvRows = (t) => t.replace(/^﻿/, '').split(/\r?\n/).filter(Boolean).map((l) => { const o = []; let cur = '', q = false; for (const c of l) { if (c === '"') q = !q; else if (c === ',' && !q) { o.push(cur); cur = ''; } else cur += c; } o.push(cur); return o; });
async function importPicked(f) {
  const name = f.name || 'Imported';
  let obj = null; try { obj = JSON.parse(f.text); } catch { /* maybe csv */ }
  if (obj?.app === 'YTlite') { const n = applyBackup(obj); toast(`Imported ${n} item${n === 1 ? '' : 's'}. Reloading…`, 2500); setTimeout(() => location.reload(), 900); return; }
  const rows = csvRows(f.text), head = (rows[0] || []).join(',').toLowerCase();
  if (head.includes('channel id')) {
    let n = 0; rows.slice(1).forEach((r) => { if (/^UC[\w-]{22}$/.test(r[0]) && !isFollowing(r[0])) { FW.list.push({ cid: r[0], name: r[2] || r[0], t: Date.now() }); n++; } });
    fwSave(); renderFwBadge(); toast(`Now following ${n} channel${n === 1 ? '' : 's'}`, 3500); if (n) setTimeout(() => refreshAll(true), 800); return;
  }
  if (head.includes('video id') || head.includes('video_id')) {
    const ids = rows.slice(1).map((r) => r[0]).filter((x) => /^[\w-]{11}$/.test(x));
    if (!ids.length) { toast('No videos found in that file'); return; }
    const later = /watch later/i.test(name); const pl = later ? null : { id: 'pl' + Math.random().toString(36).slice(2, 8), name: name.replace(/-videos$/i, '') || 'Imported', items: [] };
    const dest = later ? LISTS.later : pl.items; if (pl) LISTS.pls.push(pl);
    toast(`Importing ${ids.length} videos…`, 3000); let i = 0; const got = new Array(ids.length);
    const worker = async () => { while (i < ids.length) { const k = i++, id = ids[k]; try { const m = await call('oembed', { id }); got[k] = { id, title: m.title, channel: m.channel, cid: '', duration: 0, views: null, thumb: m.thumb }; } catch { got[k] = { id, title: id, channel: '', cid: '', duration: 0, views: null, thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` }; } } };
    await Promise.all([worker(), worker(), worker(), worker()]);
    got.forEach((x) => { if (!dest.some((y) => y.id === x.id)) dest.push(x); }); // keeps the file's order, skips duplicates
    saveLists(); toast(`Imported ${ids.length} videos`, 3000); return;
  }
  toast('That file isn’t a YTlite backup or a YouTube Takeout list.', 4500);
}
(async () => { try { const t = await call('take_import'); if (t) { const n = applyBackup(JSON.parse(t)); console.log('restored', n); location.reload(); } } catch { /* nothing to restore */ } })();

/* ================================================================ settings: new panes and rows */
const LANGS = [['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português']];
for (const [k, d] of Object.entries({ notif: true, tray: false, afmt: 'm4a', dlsubs: false, dlembed: false, dlage: 0, autodelplayed: false, lang: 'en', dlq: cfg.dlq })) if (cfg[k] === undefined) cfg[k] = d;
TABS.splice(1, 0, ['general', 'General', 'sliders']); TABS.splice(TABS.findIndex((t) => t[0] === 'about'), 0, ['library', 'Library & backup', 'list']);
PANES.general = () => `<h2>General</h2>
  ${row('Language', 'Menus, buttons and labels. Longer explanations stay in English.', `<select class="sel" data-cfg="lang">${LANGS.map(([c, n]) => `<option value="${c}" ${cfg.lang === c ? 'selected' : ''}>${n}</option>`).join('')}</select>`)}
  ${sw('notif', 'Notifications', 'Tells you about new videos from channels you follow and finished downloads while YTlite is in the background.')}
  ${row('Test notification', '', '<button class="btn" data-m="testnotif">Send a test</button>')}
  ${sw('tray', 'Keep running in the system tray', 'Closing the window hides YTlite instead of quitting, so music, downloads and notifications carry on. Quit from the tray icon.')}
  ${row('Start with Windows', 'Opens YTlite when you sign in. With the tray option on, it starts hidden.', `<label class="sw"><input type="checkbox" data-m="startup" ${APPX.startup ? 'checked' : ''}><i></i></label>`)}
  ${row('Portable mode', APPX.portable ? `Your data lives in <code>${esc(APPX.portableDir || '')}</code> next to the app. Turn this off to use the normal location again.` : 'Keep your settings, downloads and tools in a folder next to YTlite.exe, so the whole thing can live on a USB drive. Your current data is copied across.', `<button class="btn" data-m="${APPX.portable ? 'portoff' : 'porton'}">${APPX.portable ? 'Turn off' : 'Make portable'}</button>`)}`;
PANES.library = () => `<h2>Library & backup</h2>
  ${row('Following', `${FW.list.length} channel${FW.list.length === 1 ? '' : 's'}. New videos from them show up on the Following page.`, '<button class="btn" data-m="fwmanage">Manage</button>')}
  ${row('Search history', `${SH.length} saved search${SH.length === 1 ? '' : 'es'}`, `<button class="btn" data-m="clearsh" ${SH.length ? '' : 'disabled'}>Clear</button>`)}
  ${row('Export library', 'Saves your following list, playlists, watch later, history, stats and settings to one file.', `<button class="btn" data-m="export">${ic('up')}Export</button>`)}
  ${row('Import', 'Restore a YTlite backup, or bring in a Google Takeout <code>subscriptions.csv</code> or a playlist <code>.csv</code>.', '<button class="btn" data-m="import">Import a file</button>')}`;
const _dl = PANES.downloads;
PANES.downloads = () => { setTimeout(updateDisk, 30); return _dl() + `<h3>Format</h3>
  ${row('Audio format', 'Used by the Audio download button. MP3 needs ffmpeg.', seg('afmt', [['m4a', 'M4A'], ['mp3', 'MP3']]))}
  ${sw('dlsubs', 'Save captions with videos', 'Downloads English captions so you can turn them on (C) when watching offline.')}
  ${sw('dlembed', 'Also embed captions in the file', 'Bakes them into the MP4 so other players show them too. Needs ffmpeg.')}
  <h3>Storage</h3>
  <div class="disk"><div class="disk-t" id="dskInfo">…</div><div class="disk-b"><i id="dskBar"></i></div></div>
  ${row('Remove old downloads', 'Deletes downloads once they are older than this.', sel('dlage', [[0, 'Never'], [7, '7 days'], [30, '30 days'], [90, '90 days']]))}
  ${sw('autodelplayed', 'Remove a download after I finish it', 'Frees the slot straight away.')}
  ${DL.items.length ? `<div class="st-list">${[...DL.items].sort((x, y) => y.size - x.size).map((i) => `<div class="st-row"><span>${esc(i.title)}</span><em>${i.kind === 'audio' ? 'Audio · ' : ''}${fmtBytes(i.size)}</em><button class="btn" data-m="dldel" data-id="${i.id}" aria-label="Remove">${ic('trash')}</button></div>`).join('')}</div>` : ''}`; };
{ // 1440p and 4K options, after 1080p
  const more = (k, tail) => '1080p</option>' + [[1440, '1440p'], [2160, '4K']].map(([h, l]) => '<option value="' + h + '" ' + (+cfg[k] === h ? 'selected' : '') + '>' + l + tail + '</option>').join('');
  const pb = PANES.playback; PANES.playback = () => pb().replace('1080p</option>', more('quality', ''));
  const dp = PANES.downloads; PANES.downloads = () => dp().replace('1080p</option>', more('dlq', ' (needs ffmpeg)'));
}
Modal.dlg.addEventListener('change', (e) => {
  const el = e.target, k = el.dataset.cfg;
  if (k === 'tray') call('set_tray', { on: el.checked }).catch(() => {});
  if (k === 'lang') { setLang(el.value); renderPane?.(false); }
  if (el.dataset.m === 'startup') call('startup_set', { on: el.checked }).then((v) => { APPX.startup = v; }).catch(() => {});
});
Modal.dlg.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-m]'); if (!b) return;
  const m = b.dataset.m;
  if (m === 'testnotif') { call('notify', { title: 'YTlite', body: 'Notifications are working.' }).catch((er) => toast(er.message)); }
  else if (m === 'fwmanage') openFollowManager();
  else if (m === 'unfollow') { follow(b.dataset.cid); openFollowManager(); }
  else if (m === 'clearsh') { SH = []; store.set('ytl_sh', SH); toast('Search history cleared'); paneRefresh(); }
  else if (m === 'dldel') { await call('dl_delete', { id: b.dataset.id }).catch((er) => toast(er.message)); refreshDl().catch(() => {}); }
  else if (m === 'export') { try { const p = await call('export_save', { text: exportBackup() }); if (p) toast('Saved to ' + p, 4000); } catch (er) { toast(er.message); } }
  else if (m === 'import') { try { const f = await call('import_pick'); if (f) { Modal.close(); await importPicked(f); } } catch (er) { toast(er.message); } }
  else if (m === 'porton') { if (!confirm('Make YTlite portable?\n\nYour data is copied to a "YTlite-data" folder next to the app and YTlite restarts. Downloads and tools are copied too, which can take a moment.')) return; b.disabled = true; b.textContent = 'Copying…'; try { await call('portable_enable', { backup: exportBackup() }); toast('Restarting…', 5000); } catch (er) { toast(er.message, 5000); b.disabled = false; b.textContent = 'Make portable'; } }
  else if (m === 'portoff') { if (!confirm('Go back to the normal data location?\n\nYTlite restarts. Data kept in the portable folder is left where it is.')) return; try { await call('portable_disable'); toast('Restarting…', 5000); } catch (er) { toast(er.message, 5000); } }
});
document.addEventListener('click', (e) => { // Following page buttons (outside the modal)
  const b = e.target.closest('[data-m="fwrefresh"]'); if (b) { toast('Checking for new videos…'); refreshAll(true); }
  const c = e.target.closest('#gridActions [data-m="fwmanage"]'); if (c) openFollowManager();
});
// the shortcut list in Settings → About
{ const ab = PANES.about; PANES.about = () => ab().replace(/<div class="keys">[\s\S]*?<\/div>\s*$/, `<div class="keys">${SHORTCUTS.map(([a2, d]) => `<div><kbd>${a2}</kbd><span>${d}</span></div>`).join('')}</div>`); }

/* ================================================================ app: tray, notifications, background */
const prevEv = window.__ev;
window.__ev = (e) => {
  if (e.type === 'tray') { if (e.op === 'pp') (v.paused ? play() : pause()); else if (e.op === 'next') playNext(); return; }
  let title = '';
  if (e.type === 'dl' && e.state === 'done') title = DL.active[e.id]?.meta?.title || DATA[e.id]?.title || '';
  prevEv?.(e);
  if (e.type === 'dl' && e.state === 'done' && cfg.notif !== false && inBackground()) call('notify', { title: 'Download finished', body: title || 'A video is ready to watch offline.' }).catch(() => {});
};
(async () => {
  try { cfg.tray = !!(await call('tray_get')); APPX.startup = !!(await call('startup_get')); const ps = await call('portable_state'); APPX.portable = ps.on; APPX.portableDir = ps.dir; } catch { /* browser preview */ }
  setTimeout(() => { refreshAll(false); applyAutoDelete(); }, 6000);
  setInterval(() => refreshAll(false), 30 * 60000);
})();
renderQueue(); syncFollowButtons();

/* ================================================================ languages */
const I18N = {
  es: { Home: 'Inicio', Subscriptions: 'Suscripciones', Music: 'Música', Gaming: 'Juegos', Tech: 'Tecnología', Science: 'Ciencia', Movies: 'Películas', News: 'Noticias', History: 'Historial', 'Watch later': 'Ver más tarde', Playlists: 'Listas', Downloads: 'Descargas', Stats: 'Estadísticas', Following: 'Siguiendo',
    Search: 'Buscar', 'Sign in': 'Iniciar sesión', Settings: 'Ajustes', Download: 'Descargar', Downloaded: 'Descargado', Save: 'Guardar', Saved: 'Guardado', Theater: 'Cine', 'Copy link': 'Copiar enlace', 'Open on YouTube': 'Abrir en YouTube', 'Show more': 'Mostrar más', 'Show less': 'Mostrar menos', Cancel: 'Cancelar', Remove: 'Quitar',
    'Open folder': 'Abrir carpeta', 'Check for updates': 'Buscar actualizaciones', 'Update now': 'Actualizar ahora', Later: 'Más tarde', 'Play all': 'Reproducir todo', Shuffle: 'Aleatorio', Rename: 'Renombrar', Delete: 'Eliminar', 'New playlist': 'Nueva lista', Account: 'Cuenta', Playback: 'Reproducción', Appearance: 'Apariencia', About: 'Acerca de',
    General: 'General', 'Library & backup': 'Biblioteca y copia', 'Up next': 'A continuación', Comments: 'Comentarios', Transcript: 'Transcripción', Top: 'Destacados', Newest: 'Recientes', 'Smart download': 'Descarga inteligente', 'Clear history': 'Borrar historial', Queue: 'Cola', 'In queue': 'En cola', Clear: 'Vaciar', Audio: 'Audio', Follow: 'Seguir', Refresh: 'Actualizar',
    Channels: 'Canales', Manage: 'Gestionar', Export: 'Exportar', 'Import a file': 'Importar archivo', Import: 'Importar', Language: 'Idioma', Notifications: 'Notificaciones', Theme: 'Tema', System: 'Sistema', Light: 'Claro', Dark: 'Oscuro', 'Accent colour': 'Color de acento', 'Layout density': 'Densidad', Comfortable: 'Cómoda', Compact: 'Compacta',
    'Ambient lighting': 'Luz ambiental', 'Reduce motion': 'Reducir movimiento', 'Default quality': 'Calidad predeterminada', 'Default speed': 'Velocidad predeterminada', 'Autoplay next video': 'Reproducir siguiente vídeo', 'Resume where you left off': 'Continuar donde lo dejaste', 'Skip sponsor segments': 'Saltar patrocinios', 'Download quality': 'Calidad de descarga', Location: 'Ubicación',
    'Remove all downloads': 'Quitar todas las descargas', 'Remove all': 'Quitar todo', 'Sign out': 'Cerrar sesión', Normal: 'Normal', Off: 'Desactivado', Discover: 'Descubrir', 'For you': 'Para ti', 'Popular right now': 'Popular ahora', Retry: 'Reintentar', Close: 'Cerrar', Done: 'Hecho', 'Try again': 'Reintentar', 'Check for updates automatically': 'Buscar actualizaciones automáticamente',
    'Keep running in the system tray': 'Mantener en la bandeja del sistema', 'Start with Windows': 'Iniciar con Windows', 'Portable mode': 'Modo portátil', 'Keyboard shortcuts': 'Atajos de teclado', 'Audio format': 'Formato de audio', Storage: 'Almacenamiento', Format: 'Formato', 'Search history': 'Historial de búsqueda', 'Export library': 'Exportar biblioteca', 'Test notification': 'Probar notificación', 'Start with Windows ': 'Iniciar con Windows',
    'Sort by': 'Ordenar por', Uploaded: 'Subido', Length: 'Duración', Type: 'Tipo', Relevance: 'Relevancia', 'Upload date': 'Fecha', 'View count': 'Visualizaciones', Rating: 'Valoración', 'Any time': 'Cualquier fecha', 'Last hour': 'Última hora', Today: 'Hoy', 'This week': 'Esta semana', 'This month': 'Este mes', 'This year': 'Este año', Any: 'Cualquiera', Videos: 'Vídeos', All: 'Todo', 'Recent searches': 'Búsquedas recientes', 'Sleep timer': 'Temporizador', 'Keep yt-dlp up to date': 'Mantener yt-dlp actualizado', 'Playing next': 'Se reproduce a continuación' },
  fr: { Home: 'Accueil', Subscriptions: 'Abonnements', Music: 'Musique', Gaming: 'Jeux', Tech: 'Tech', Science: 'Sciences', Movies: 'Films', News: 'Actualités', History: 'Historique', 'Watch later': 'À regarder plus tard', Playlists: 'Playlists', Downloads: 'Téléchargements', Stats: 'Statistiques', Following: 'Suivis',
    Search: 'Rechercher', 'Sign in': 'Se connecter', Settings: 'Paramètres', Download: 'Télécharger', Downloaded: 'Téléchargé', Save: 'Enregistrer', Saved: 'Enregistré', Theater: 'Cinéma', 'Copy link': 'Copier le lien', 'Open on YouTube': 'Ouvrir sur YouTube', 'Show more': 'Afficher plus', 'Show less': 'Afficher moins', Cancel: 'Annuler', Remove: 'Retirer',
    'Open folder': 'Ouvrir le dossier', 'Check for updates': 'Rechercher des mises à jour', 'Update now': 'Mettre à jour', Later: 'Plus tard', 'Play all': 'Tout lire', Shuffle: 'Aléatoire', Rename: 'Renommer', Delete: 'Supprimer', 'New playlist': 'Nouvelle playlist', Account: 'Compte', Playback: 'Lecture', Appearance: 'Apparence', About: 'À propos',
    General: 'Général', 'Library & backup': 'Bibliothèque et sauvegarde', 'Up next': 'À suivre', Comments: 'Commentaires', Transcript: 'Transcription', Top: 'Populaires', Newest: 'Récents', 'Smart download': 'Téléchargement intelligent', 'Clear history': "Effacer l'historique", Queue: "File d'attente", 'In queue': "Dans la file", Clear: 'Vider', Audio: 'Audio', Follow: 'Suivre', Refresh: 'Actualiser',
    Channels: 'Chaînes', Manage: 'Gérer', Export: 'Exporter', 'Import a file': 'Importer un fichier', Import: 'Importer', Language: 'Langue', Notifications: 'Notifications', Theme: 'Thème', System: 'Système', Light: 'Clair', Dark: 'Sombre', 'Accent colour': "Couleur d'accent", 'Layout density': 'Densité', Comfortable: 'Confortable', Compact: 'Compact',
    'Ambient lighting': 'Éclairage ambiant', 'Reduce motion': 'Réduire les animations', 'Default quality': 'Qualité par défaut', 'Default speed': 'Vitesse par défaut', 'Autoplay next video': 'Lire la vidéo suivante', 'Resume where you left off': 'Reprendre où vous en étiez', 'Skip sponsor segments': 'Passer les sponsors', 'Download quality': 'Qualité de téléchargement', Location: 'Emplacement',
    'Remove all downloads': 'Supprimer tous les téléchargements', 'Remove all': 'Tout supprimer', 'Sign out': 'Se déconnecter', Normal: 'Normal', Off: 'Désactivé', Discover: 'Découvrir', 'For you': 'Pour vous', 'Popular right now': 'Populaire en ce moment', Retry: 'Réessayer', Close: 'Fermer', Done: 'Terminé', 'Try again': 'Réessayer', 'Check for updates automatically': 'Rechercher les mises à jour automatiquement',
    'Keep running in the system tray': 'Garder dans la zone de notification', 'Start with Windows': 'Démarrer avec Windows', 'Portable mode': 'Mode portable', 'Keyboard shortcuts': 'Raccourcis clavier', 'Audio format': 'Format audio', Storage: 'Stockage', Format: 'Format', 'Search history': 'Historique de recherche', 'Export library': 'Exporter la bibliothèque', 'Test notification': 'Tester la notification',
    'Sort by': 'Trier par', Uploaded: 'Mise en ligne', Length: 'Durée', Type: 'Type', Relevance: 'Pertinence', 'Upload date': 'Date', 'View count': 'Vues', Rating: 'Note', 'Any time': 'Toute date', 'Last hour': 'Dernière heure', Today: "Aujourd'hui", 'This week': 'Cette semaine', 'This month': 'Ce mois-ci', 'This year': 'Cette année', Any: 'Toutes', Videos: 'Vidéos', All: 'Tout', 'Recent searches': 'Recherches récentes', 'Sleep timer': 'Minuterie', 'Keep yt-dlp up to date': 'Garder yt-dlp à jour', 'Playing next': 'Lecture ensuite' },
  de: { Home: 'Start', Subscriptions: 'Abos', Music: 'Musik', Gaming: 'Gaming', Tech: 'Technik', Science: 'Wissenschaft', Movies: 'Filme', News: 'Nachrichten', History: 'Verlauf', 'Watch later': 'Später ansehen', Playlists: 'Playlists', Downloads: 'Downloads', Stats: 'Statistik', Following: 'Folge ich',
    Search: 'Suchen', 'Sign in': 'Anmelden', Settings: 'Einstellungen', Download: 'Herunterladen', Downloaded: 'Heruntergeladen', Save: 'Speichern', Saved: 'Gespeichert', Theater: 'Kino', 'Copy link': 'Link kopieren', 'Open on YouTube': 'Auf YouTube öffnen', 'Show more': 'Mehr anzeigen', 'Show less': 'Weniger anzeigen', Cancel: 'Abbrechen', Remove: 'Entfernen',
    'Open folder': 'Ordner öffnen', 'Check for updates': 'Nach Updates suchen', 'Update now': 'Jetzt aktualisieren', Later: 'Später', 'Play all': 'Alle abspielen', Shuffle: 'Zufall', Rename: 'Umbenennen', Delete: 'Löschen', 'New playlist': 'Neue Playlist', Account: 'Konto', Playback: 'Wiedergabe', Appearance: 'Darstellung', About: 'Info',
    General: 'Allgemein', 'Library & backup': 'Bibliothek & Backup', 'Up next': 'Als Nächstes', Comments: 'Kommentare', Transcript: 'Transkript', Top: 'Top', Newest: 'Neueste', 'Smart download': 'Smarter Download', 'Clear history': 'Verlauf löschen', Queue: 'Warteschlange', 'In queue': 'In Warteschlange', Clear: 'Leeren', Audio: 'Audio', Follow: 'Folgen', Refresh: 'Aktualisieren',
    Channels: 'Kanäle', Manage: 'Verwalten', Export: 'Exportieren', 'Import a file': 'Datei importieren', Import: 'Importieren', Language: 'Sprache', Notifications: 'Benachrichtigungen', Theme: 'Design', System: 'System', Light: 'Hell', Dark: 'Dunkel', 'Accent colour': 'Akzentfarbe', 'Layout density': 'Dichte', Comfortable: 'Komfortabel', Compact: 'Kompakt',
    'Ambient lighting': 'Ambientelicht', 'Reduce motion': 'Animationen reduzieren', 'Default quality': 'Standardqualität', 'Default speed': 'Standardtempo', 'Autoplay next video': 'Nächstes Video automatisch', 'Resume where you left off': 'Dort fortsetzen, wo du aufgehört hast', 'Skip sponsor segments': 'Sponsoren überspringen', 'Download quality': 'Download-Qualität', Location: 'Speicherort',
    'Remove all downloads': 'Alle Downloads entfernen', 'Remove all': 'Alle entfernen', 'Sign out': 'Abmelden', Normal: 'Normal', Off: 'Aus', Discover: 'Entdecken', 'For you': 'Für dich', 'Popular right now': 'Gerade beliebt', Retry: 'Erneut versuchen', Close: 'Schließen', Done: 'Fertig', 'Try again': 'Erneut versuchen', 'Check for updates automatically': 'Automatisch nach Updates suchen',
    'Keep running in the system tray': 'Im Infobereich weiterlaufen', 'Start with Windows': 'Mit Windows starten', 'Portable mode': 'Portabler Modus', 'Keyboard shortcuts': 'Tastenkürzel', 'Audio format': 'Audioformat', Storage: 'Speicher', Format: 'Format', 'Search history': 'Suchverlauf', 'Export library': 'Bibliothek exportieren', 'Test notification': 'Benachrichtigung testen',
    'Sort by': 'Sortieren nach', Uploaded: 'Hochgeladen', Length: 'Dauer', Type: 'Typ', Relevance: 'Relevanz', 'Upload date': 'Datum', 'View count': 'Aufrufe', Rating: 'Bewertung', 'Any time': 'Beliebig', 'Last hour': 'Letzte Stunde', Today: 'Heute', 'This week': 'Diese Woche', 'This month': 'Diesen Monat', 'This year': 'Dieses Jahr', Any: 'Beliebig', Videos: 'Videos', All: 'Alle', 'Recent searches': 'Letzte Suchen', 'Sleep timer': 'Schlaftimer', 'Keep yt-dlp up to date': 'yt-dlp aktuell halten', 'Playing next': 'Wird als Nächstes abgespielt' },
  pt: { Home: 'Início', Subscriptions: 'Inscrições', Music: 'Música', Gaming: 'Jogos', Tech: 'Tecnologia', Science: 'Ciência', Movies: 'Filmes', News: 'Notícias', History: 'Histórico', 'Watch later': 'Assistir mais tarde', Playlists: 'Playlists', Downloads: 'Downloads', Stats: 'Estatísticas', Following: 'Seguindo',
    Search: 'Pesquisar', 'Sign in': 'Entrar', Settings: 'Configurações', Download: 'Baixar', Downloaded: 'Baixado', Save: 'Salvar', Saved: 'Salvo', Theater: 'Cinema', 'Copy link': 'Copiar link', 'Open on YouTube': 'Abrir no YouTube', 'Show more': 'Mostrar mais', 'Show less': 'Mostrar menos', Cancel: 'Cancelar', Remove: 'Remover',
    'Open folder': 'Abrir pasta', 'Check for updates': 'Verificar atualizações', 'Update now': 'Atualizar agora', Later: 'Depois', 'Play all': 'Reproduzir tudo', Shuffle: 'Aleatório', Rename: 'Renomear', Delete: 'Excluir', 'New playlist': 'Nova playlist', Account: 'Conta', Playback: 'Reprodução', Appearance: 'Aparência', About: 'Sobre',
    General: 'Geral', 'Library & backup': 'Biblioteca e backup', 'Up next': 'A seguir', Comments: 'Comentários', Transcript: 'Transcrição', Top: 'Principais', Newest: 'Mais recentes', 'Smart download': 'Download inteligente', 'Clear history': 'Limpar histórico', Queue: 'Fila', 'In queue': 'Na fila', Clear: 'Limpar', Audio: 'Áudio', Follow: 'Seguir', Refresh: 'Atualizar',
    Channels: 'Canais', Manage: 'Gerenciar', Export: 'Exportar', 'Import a file': 'Importar arquivo', Import: 'Importar', Language: 'Idioma', Notifications: 'Notificações', Theme: 'Tema', System: 'Sistema', Light: 'Claro', Dark: 'Escuro', 'Accent colour': 'Cor de destaque', 'Layout density': 'Densidade', Comfortable: 'Confortável', Compact: 'Compacta',
    'Ambient lighting': 'Iluminação ambiente', 'Reduce motion': 'Reduzir movimento', 'Default quality': 'Qualidade padrão', 'Default speed': 'Velocidade padrão', 'Autoplay next video': 'Reproduzir próximo vídeo', 'Resume where you left off': 'Continuar de onde parou', 'Skip sponsor segments': 'Pular patrocínios', 'Download quality': 'Qualidade do download', Location: 'Local',
    'Remove all downloads': 'Remover todos os downloads', 'Remove all': 'Remover tudo', 'Sign out': 'Sair', Normal: 'Normal', Off: 'Desligado', Discover: 'Descobrir', 'For you': 'Para você', 'Popular right now': 'Popular agora', Retry: 'Tentar de novo', Close: 'Fechar', Done: 'Concluir', 'Try again': 'Tentar de novo', 'Check for updates automatically': 'Verificar atualizações automaticamente',
    'Keep running in the system tray': 'Manter na bandeja do sistema', 'Start with Windows': 'Iniciar com o Windows', 'Portable mode': 'Modo portátil', 'Keyboard shortcuts': 'Atalhos de teclado', 'Audio format': 'Formato de áudio', Storage: 'Armazenamento', Format: 'Formato', 'Search history': 'Histórico de pesquisa', 'Export library': 'Exportar biblioteca', 'Test notification': 'Testar notificação',
    'Sort by': 'Ordenar por', Uploaded: 'Enviado', Length: 'Duração', Type: 'Tipo', Relevance: 'Relevância', 'Upload date': 'Data', 'View count': 'Visualizações', Rating: 'Avaliação', 'Any time': 'Qualquer data', 'Last hour': 'Última hora', Today: 'Hoje', 'This week': 'Esta semana', 'This month': 'Este mês', 'This year': 'Este ano', Any: 'Qualquer', Videos: 'Vídeos', All: 'Tudo', 'Recent searches': 'Pesquisas recentes', 'Sleep timer': 'Temporizador', 'Keep yt-dlp up to date': 'Manter o yt-dlp atualizado', 'Playing next': 'Reproduzindo a seguir' },
};
const ORIG = new WeakMap(), SHOWN = new WeakMap(), ATTR = ['title', 'placeholder', 'aria-label'];
function trText(n, d) {
  const cur = n.nodeValue; let o = ORIG.get(n);
  if (o === undefined || SHOWN.get(n) !== cur) { o = cur; ORIG.set(n, o); }
  const t = o.trim(), r = t && d && d[t] ? o.replace(t, d[t]) : o;
  if (r !== cur) n.nodeValue = r; SHOWN.set(n, r);
}
function trAttrs(el, d) {
  for (const a of ATTR) {
    if (!el.hasAttribute?.(a)) continue; const key = 'o' + a; const cur = el.getAttribute(a);
    if (el[key] === undefined || el[key + 's'] !== cur) { el[key] = cur; }
    const r = d && d[el[key]] ? d[el[key]] : el[key]; if (r !== cur) el.setAttribute(a, r); el[key + 's'] = r;
  }
}
function trWalk(root) {
  const d = I18N[cfg.lang]; if (!d && !root._tr) return;
  if (root.nodeType === 3) { trText(root, d); return; }
  if (root.nodeType !== 1 || /^(SCRIPT|STYLE|CODE|KBD|INPUT|TEXTAREA)$/.test(root.tagName)) { if (root.nodeType === 1 && root.tagName === 'INPUT') trAttrs(root, d); return; }
  trAttrs(root, d);
  for (const c of root.childNodes) trWalk(c);
}
let trBusy = false;
const trObs = new MutationObserver((ms) => {
  if (trBusy || !I18N[cfg.lang]) return; trBusy = true;
  try { for (const m of ms) { if (m.type === 'childList') m.addedNodes.forEach((n) => trWalk(n)); else if (m.type === 'characterData') trWalk(m.target); else if (m.type === 'attributes') trAttrs(m.target, I18N[cfg.lang]); } } finally { trBusy = false; }
});
function setLang(l) {
  cfg.lang = l; saveCfg(); document.documentElement.lang = l;
  trBusy = true; try { const all = document.createTreeWalker(document.body, NodeFilter.SHOW_ALL); let n; const d = I18N[l]; while ((n = all.nextNode())) { if (n.nodeType === 3) { if (ORIG.has(n) || d) trText(n, d); } else if (n.nodeType === 1) trAttrs(n, d); } } finally { trBusy = false; }
}
trObs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTR });
if (cfg.lang && cfg.lang !== 'en') setLang(cfg.lang);
