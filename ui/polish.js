'use strict';
/* News and settings presentation. */
views.news = $('#view-news');
const newsNav = `<a class="nav news-nav" href="#/ytlite-news" data-h="#/ytlite-news" title="YTlite News">${ic('news')}<span>YTlite News</span><i class="news-dot" hidden></i></a>`;
$('#side .items').insertAdjacentHTML('afterbegin', newsNav + '<div class="nav-sep"></div>');
const worldNews = $('#side a[href="#/cat/news"]');
if (worldNews) { $('span', worldNews).textContent = 'World news'; worldNews.title = 'World news'; }
const NEWS_URL = 'https://raw.githubusercontent.com/imnotfisy/YTlite/refs/heads/main/news.json';
let newsData = null, newsLoad = null, newsTab = 'releases', newsVisit = 0;
async function getNews() {
  if (newsLoad) return newsLoad;
  newsLoad = (async () => {
    let local;
    try { local = await (await fetch('news.json')).json(); } catch { local = { releases: [], planned: [] }; }
    if (navigator.onLine) {
      try {
        const read = async (url) => {
          const r = await fetch(url, { signal: AbortSignal.timeout(5000), cache: 'no-cache' });
          return r.ok ? r.json() : null;
        };
        const [feed, release] = await Promise.allSettled([read(NEWS_URL), read(NEWS_URL.replace('news.json', 'version.json'))]);
        const j = feed.value, v = release.value;
        if (j && Array.isArray(j.releases) && Array.isArray(j.planned)) local = j;
        const newer = (a, b) => {
          const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
          for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
          return false;
        };
        if (v?.version && typeof v.notes === 'string' && newer(v.version, local.releases[0]?.version || '0')) {
          local.releases.unshift({ version: v.version, title: 'Latest release', changes: v.notes.split(/\r?\n/).map(s => s.replace(/^\s*[-*]\s*/, '').replace(/\*\*/g, '')).filter(Boolean) });
        }
      } catch { /* Bundled news remains available offline. */ }
    }
    newsData = local;
    const latest = local.releases[0]?.version || '';
    $('.news-dot').hidden = !latest || localStorage.getItem('ytl_news_read') === latest;
    return local;
  })();
  return newsLoad;
}
function renderNews() {
  const body = $('#newsBody'); if (!body || !newsData) return;
  const list = newsTab === 'releases'
    ? newsData.releases.map((r) => `<article class="news-card"><div class="news-card-top"><span class="news-version">v${esc(r.version)}</span><span class="news-kind">Release notes</span></div><h2>${esc(r.title)}</h2><ul>${(Array.isArray(r.changes) ? r.changes : []).map((c) => `<li>${esc(c)}</li>`).join('')}</ul></article>`).join('')
    : newsData.planned.map((r) => `<article class="news-card"><div class="news-card-top"><span class="news-version">Roadmap</span><span class="news-kind">In planning</span></div><h2>${esc(r.title)}</h2><p>${esc(r.description)}</p></article>`).join('');
  body.innerHTML = `<div class="news-hero"><div class="news-mark">${ic('news')}</div><div><div class="eyebrow">YTlite updates</div><h1>News & roadmap</h1><p>Release notes and plans for YTlite.</p></div></div>
    <div class="news-tabs" role="group" aria-label="News sections"><button data-news-tab="releases" class="${newsTab === 'releases' ? 'on' : ''}">Changelog</button><button data-news-tab="planned" class="${newsTab === 'planned' ? 'on' : ''}">Planned</button></div>
    <div class="news-list">${list || '<p class="news-muted">Nothing posted here yet.</p>'}</div>`;
}
XR['ytlite-news'] = async () => {
  show('news'); document.title = 'News · YTlite'; const visit = ++newsVisit;
  if (!newsData) $('#newsBody').innerHTML = '<p class="news-muted">Loading YTlite news…</p>';
  await getNews(); if (visit !== newsVisit || location.hash !== '#/ytlite-news') return;
  if (newsData.releases[0]?.version) localStorage.setItem('ytl_news_read', newsData.releases[0].version);
  $('.news-dot').hidden = true; renderNews();
};
$('#newsBody').addEventListener('click', (e) => {
  const b = e.target.closest('[data-news-tab]'); if (!b) return;
  newsTab = b.dataset.newsTab; renderNews();
});
getNews();

const SETTING_META = {
  account: ['Account', 'Your Google account and personalised feeds.', 'sign in sign out profile'],
  general: ['General', 'Windows integration and app behaviour.', 'startup tray notifications portable language'],
  playback: ['Playback', 'Video quality, buffering and viewing preferences.', 'quality speed autoplay resume sponsor adaptive preload'],
  downloads: ['Downloads', 'Offline media formats, storage and captions.', 'quality audio subtitles storage folder delete'],
  appearance: ['Appearance', 'Make the interface feel right for you.', 'theme light dark accent colour density motion'],
  library: ['Library & backup', 'Manage your channels and transfer your library.', 'following import export search history'],
  about: ['About', 'Versions, updates and keyboard shortcuts.', 'updates yt-dlp ffmpeg shortcuts']
};
const originalRenderPane = renderPane;
renderPane = function (animate) {
  originalRenderPane(animate);
  const body = $('#mBody'), meta = SETTING_META[curTab]; if (!body || !meta) return;
  body.dataset.section = curTab;
  const h = body.querySelector(':scope > h2');
  if (h) {
    const head = document.createElement('div'); head.className = 'settings-heading';
    head.innerHTML = `<div class="eyebrow">Settings</div><h2>${esc(meta[0])}</h2><p>${esc(meta[1])}</p>`;
    h.replaceWith(head);
  }
};
openSettings = function (tab) {
  if (tab && SETTING_META[tab]) curTab = tab;
  Modal.open(`<nav class="m-nav settings-nav" aria-label="Settings sections">
      <div class="settings-brand">${ic('sliders')}<h2>Settings</h2></div>
      <label class="settings-search"><svg class="ic" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/></svg><input id="settingsSearch" placeholder="Find a setting" aria-label="Find a setting"></label>
      <div class="settings-tabs">${TABS.map(([k, l, i]) => `<button data-tab="${k}" class="${k === curTab ? 'on' : ''}">${ic(i)}<span>${l}</span></button>`).join('')}</div>
      <div id="settingsResults" hidden></div>
    </nav><div class="m-body" id="mBody"></div><button class="m-x" data-act="close" aria-label="Close">${ic('close')}</button>`, 'wide settings-v2');
  renderPane(false);
  const input = $('#settingsSearch');
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase(), results = $('#settingsResults');
    $('.settings-tabs').hidden = !!q; results.hidden = !q;
    if (!q) { results.innerHTML = ''; return; }
    const hits = TABS.filter(([k]) => SETTING_META[k] && (SETTING_META[k].join(' ') + ' ' + k).toLowerCase().includes(q));
    results.innerHTML = hits.length ? hits.map(([k, l, i]) => `<button data-result-tab="${k}">${ic(i)}<span>${l}</span></button>`).join('') : '<p>No matching sections.</p>';
  });
  $('#settingsResults').addEventListener('click', (e) => {
    const b = e.target.closest('[data-result-tab]'); if (!b) return;
    input.value = ''; input.dispatchEvent(new Event('input')); $(`[data-tab="${b.dataset.resultTab}"]`, Modal.dlg).click();
  });
  $('.settings-tabs').addEventListener('click', (e) => {
    if (e.target.closest('[data-tab]')) { $('#mBody').scrollTop = 0; }
  });
};
// Match the fullscreen heading to the controls' visibility on entry.
document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement !== stage) return;
  stage.classList.add('show-ctl'); stage.classList.remove('hide-cursor'); clearTimeout(idleT);
  idleT = setTimeout(() => { stage.classList.remove('show-ctl'); if (!v.paused) stage.classList.add('hide-cursor'); }, 2600);
});
