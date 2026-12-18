'use strict';
/* Playback diagnostics and bounded, short-lived prefetching. */
const VIDEO_CACHE = new Map();
const PLAY_DIAG = { id: '', requested: 0, started: 0, stalls: 0, waiting: 0, waitMs: 0, recoveries: 0, lastMove: 0, lastTime: 0, stable: 0, manual: false, lastAdjust: 0 };
let speculative = false, hoverTimer = 0, hoverId = '', lastSpec = 0, audioHold = false;
function videoInfo(id, speculativeRequest = false) {
  const now = Date.now(), old = VIDEO_CACHE.get(id);
  if (old && now - old.at < 120000) return old.promise;
  if (old) VIDEO_CACHE.delete(id);
  const entry = { at: now, promise: null };
  entry.promise = call('info', { id }).catch((e) => { if (VIDEO_CACHE.get(id) === entry) VIDEO_CACHE.delete(id); throw e; });
  VIDEO_CACHE.set(id, entry);
  while (VIDEO_CACHE.size > 12) VIDEO_CACHE.delete(VIDEO_CACHE.keys().next().value);
  return entry.promise;
}
function initialQuality(info) {
  const preferred = pickQuality(info.video);
  if (!preferred || info.local || cfg.adaptive === false || AO.on || preferred.h <= 720) return preferred;
  return [...info.video].reverse().find((q) => q.h <= 720) || preferred;
}
document.addEventListener('pointerover', (e) => {
  const card = e.target.closest('a.card[data-id]');
  if (!card || card.contains(e.relatedTarget) || cfg.prefetch === false || !navigator.onLine) return;
  clearTimeout(hoverTimer); hoverId = card.dataset.id;
  hoverTimer = setTimeout(() => {
    if (speculative || Date.now() - lastSpec < 4000 || !hoverId || VIDEO_CACHE.has(hoverId)) return;
    speculative = true; lastSpec = Date.now();
    videoInfo(hoverId, true).catch(() => {}).finally(() => { speculative = false; });
  }, 600);
});
document.addEventListener('pointerout', (e) => {
  const card = e.target.closest('a.card[data-id]');
  if (card && !card.contains(e.relatedTarget)) { clearTimeout(hoverTimer); hoverId = ''; }
});
function resetDiagnostics(id) {
  audioHold = false;
  Object.assign(PLAY_DIAG, { id, requested: performance.now(), started: 0, stalls: 0, waiting: 0, waitMs: 0, recoveries: 0, lastMove: performance.now(), lastTime: 0, stable: 0, manual: false, lastAdjust: 0 });
}
v.addEventListener('waiting', () => {
  if (!P.info || P.userPaused || !PLAY_DIAG.started || PLAY_DIAG.waiting) return;
  PLAY_DIAG.waiting = performance.now(); PLAY_DIAG.stalls++; PLAY_DIAG.stable = 0;
});
v.addEventListener('playing', () => {
  if (!P.info) return;
  const now = performance.now();
  if (!PLAY_DIAG.started) PLAY_DIAG.started = now;
  if (PLAY_DIAG.waiting) { PLAY_DIAG.waitMs += now - PLAY_DIAG.waiting; PLAY_DIAG.waiting = 0; }
  PLAY_DIAG.lastMove = now; PLAY_DIAG.lastTime = v.currentTime;
});
v.addEventListener('pause', () => { if (PLAY_DIAG.waiting && P.userPaused) { PLAY_DIAG.waitMs += performance.now() - PLAY_DIAG.waiting; PLAY_DIAG.waiting = 0; } });
// A stalled audio track can otherwise leave the video running silently.
a.addEventListener('waiting', () => {
  if (!P.split || P.userPaused || v.paused || !PLAY_DIAG.started) return;
  audioHold = true; v.pause(); stage.classList.add('busy');
});
a.addEventListener('canplay', () => {
  if (audioHold) {
    audioHold = false;
    if (P.split && !P.userPaused) { a.currentTime = v.currentTime; play(); }
  } else if (P.split && !v.paused && !P.userPaused && a.paused) { a.currentTime = v.currentTime; a.play().catch(() => {}); }
});
setInterval(() => {
  if (P.info && !PLAY_DIAG.started && !P.userPaused && !P.retried && performance.now() - PLAY_DIAG.mediaAt > 30000) {
    v.dispatchEvent(new Event('error')); return;
  }
  if (!P.info || !PLAY_DIAG.started || P.userPaused || v.ended || (v.paused && !PLAY_DIAG.waiting)) return;
  const now = performance.now();
  if (Math.abs(v.currentTime - PLAY_DIAG.lastTime) > 0.1) {
    PLAY_DIAG.lastTime = v.currentTime; PLAY_DIAG.lastMove = now;
    if (!PLAY_DIAG.waiting) PLAY_DIAG.stable++;
  }
  if (PLAY_DIAG.waiting && now - PLAY_DIAG.waiting > 6000 && !v.seeking) {
    if (cfg.adaptive !== false && !PLAY_DIAG.manual && P.split && P.info.video) {
      const lower = [...P.info.video].reverse().find((q) => q.h < P.qh);
      if (lower) { PLAY_DIAG.recoveries++; changeStreamQuality(lower.h, true); PLAY_DIAG.waiting = 0; return; }
    }
    if (now - PLAY_DIAG.waiting > 15000 && PLAY_DIAG.recoveries < 2) {
      PLAY_DIAG.recoveries++; PLAY_DIAG.waiting = now;
      const t = v.currentTime; v.load();
      v.addEventListener('loadedmetadata', () => { seek(t); if (!P.userPaused) play(); }, { once: true });
    }
  } else if (now - PLAY_DIAG.lastMove > 12000 && !v.seeking && !PLAY_DIAG.waiting) {
    PLAY_DIAG.waiting = now; stage.classList.add('busy');
  }
  // Upgrade slowly, only after a sustained period of smooth playback.
  if (cfg.adaptive !== false && !PLAY_DIAG.manual && P.split && PLAY_DIAG.stable >= 30 && now - PLAY_DIAG.lastAdjust > 30000) {
    const next = P.info.video.find((q) => q.h > P.qh && q.h <= cfg.quality);
    if (next && bufferAhead() > 12) { changeStreamQuality(next.h, true); PLAY_DIAG.stable = 0; }
  }
}, 1000);
function bufferAhead() {
  for (let i = 0; i < v.buffered.length; i++) if (v.currentTime >= v.buffered.start(i) - .2 && v.currentTime <= v.buffered.end(i)) return Math.max(0, v.buffered.end(i) - v.currentTime);
  return 0;
}
function showPlaybackStats() {
  const update = () => {
    const el = $('#playStatsBody'); if (!el) return;
    const q = v.getVideoPlaybackQuality?.();
    const startup = PLAY_DIAG.started ? Math.max(0, PLAY_DIAG.started - PLAY_DIAG.requested) / 1000 : 0;
    const wait = PLAY_DIAG.waitMs + (PLAY_DIAG.waiting ? performance.now() - PLAY_DIAG.waiting : 0);
    el.innerHTML = [['Quality', P.qh ? P.qh + 'p' : 'Auto'], ['Buffer ahead', bufferAhead().toFixed(1) + ' s'], ['Startup', startup.toFixed(2) + ' s'], ['Stalls', PLAY_DIAG.stalls], ['Time buffering', (wait / 1000).toFixed(1) + ' s'], ['Dropped frames', q?.droppedVideoFrames ?? 'Unavailable'], ['Recovery attempts', PLAY_DIAG.recoveries]].map(([k, val]) => `<div class="stat-line"><span>${k}</span><b>${val}</b></div>`).join('');
    requestAnimationFrame(() => { if ($('#playStatsBody')) setTimeout(update, 1000); });
  };
  Modal.open(`<div class="m-single"><h2>Playback diagnostics</h2><div id="playStatsBody"></div><button class="btn" id="closeStats">Close</button></div>`, 'narrow');
  $('#closeStats').onclick = () => Modal.close(); update();
}
const statsButton = document.createElement('button');
statsButton.className = 'cb'; statsButton.title = 'Playback diagnostics'; statsButton.setAttribute('aria-label', statsButton.title); statsButton.innerHTML = ic('chart');
$('#cFull').before(statsButton);
statsButton.onclick = (e) => { e.stopPropagation(); showPlaybackStats(); };
const playbackPane = PANES.playback;
PANES.playback = () => playbackPane() + sw('adaptive', 'Adaptive quality', 'Lower quality during prolonged buffering and restore it when playback is stable.') + sw('prefetch', 'Preload hovered videos', 'Fetch stream information after hovering over a thumbnail. Uses a small amount of network data.');
// New switches default on for existing installations.
if (cfg.adaptive === undefined) cfg.adaptive = true;
if (cfg.prefetch === undefined) cfg.prefetch = true;
