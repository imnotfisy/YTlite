// Runs inside the Google sign-in window only. It does NOT read or touch the credential
// fields: it just waits until you land on youtube.com signed in, then reads your
// display name/avatar (for the account chip in the app) and tells the app to finish.
(() => {
  if (!/(^|\.)youtube\.com$/.test(location.hostname)) return; // ignore accounts.google.com etc.
  let sent = false, tries = 0;

  const sha1 = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

  async function accountInfo() {
    try {
      const cfg = window.ytcfg;
      const sapisid = (document.cookie.match(/(?:^|; )SAPISID=([^;]+)/) || [])[1];
      if (!cfg || !sapisid) return {};
      const ts = Math.floor(Date.now() / 1000), origin = 'https://www.youtube.com';
      const res = await fetch('/youtubei/v1/account/account_menu?prettyPrint=false&key=' + cfg.get('INNERTUBE_API_KEY'), {
        method: 'POST', credentials: 'include',
        headers: { 'content-type': 'application/json', authorization: `SAPISIDHASH ${ts}_${await sha1(`${ts} ${sapisid} ${origin}`)}`, 'x-origin': origin, 'x-goog-authuser': '0' },
        body: JSON.stringify({ context: cfg.get('INNERTUBE_CONTEXT') }),
      });
      const h = (await res.json())?.actions?.[0]?.openPopupAction?.popup?.multiPageMenuRenderer?.header?.activeAccountHeaderRenderer;
      return {
        name: h?.accountName?.simpleText || '',
        handle: h?.channelHandle?.simpleText || '',
        photo: (h?.accountPhoto?.thumbnails || []).slice(-1)[0]?.url || '',
      };
    } catch { return {}; }
  }

  async function check() {
    if (sent) return;
    const loggedIn = !!(window.ytcfg && window.ytcfg.get && window.ytcfg.get('LOGGED_IN'));
    if (loggedIn) {
      sent = true;
      const info = await accountInfo();
      window.ipc.postMessage(JSON.stringify({ logged_in: true, ...info }));
    } else if (++tries < 40) setTimeout(check, 500);
  }
  window.addEventListener('load', () => setTimeout(check, 600));
})();
