// Browser check: the landing page's analytics (Umami Cloud; apps/preview/src/page/analytics.ts). Body of an async
// function; `page` on any page of the site; the check navigates itself. Against the local build or a preview:
// - the landing page asks for Umami's script once, and only after the player is ready (the video has a duration and
//   the Studio dock is drawn);
// - the script tag carries the production host, Do Not Track, no hash and no automatic page view;
// - nothing is sent to Umami: this host is not the production host;
// - /preview.html and /embed.html make no request to Umami at all.
// Against the production site the "nothing is sent" assertion does not apply and is left out: there the page view is
// expected. Requests to Umami's collection endpoint are answered by the check itself, so a run never adds to the
// site's statistics. If Umami's script cannot be fetched, `scriptLoaded` is false and the order is still checked.
const out = {};
const origin = new URL(page.url()).origin;
const production = new URL(origin).hostname === 'frameline.artmarchuk.me';
const isUmami = (url) => /(^|\.)umami\.is$/.test(new URL(url).hostname);
let seen = [];
page.on('request', (request) => { if (isUmami(request.url())) seen.push({ url: request.url(), method: request.method(), at: Date.now() }); });
await page.route((url) => /(^|\.)umami\.is$/.test(url.hostname) && url.pathname.startsWith('/api/'), (route) =>
  route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));

const ready = () => page.evaluate(() => (document.querySelector('#player video')?.duration ?? 0) > 0 && !!document.querySelector('#player [data-pro-timecode]'));
await page.goto('about:blank');
let readyAtRequest = null;
const onScript = (request) => { if (isUmami(request.url()) && request.url().endsWith('/script.js') && readyAtRequest === null) readyAtRequest = ready().catch(() => false); };
page.on('request', onScript);
await page.goto(`${origin}/?tier=studio`);
await page.waitForFunction(() => (document.querySelector('#player video')?.duration ?? 0) > 0, null, { timeout: 30000 });
await page.waitForFunction(() => !!document.querySelector('script[src*="umami"]'), null, { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(4000);
page.off('request', onScript);

const scripts = seen.filter((request) => request.url.endsWith('/script.js'));
const sends = seen.filter((request) => !request.url.endsWith('/script.js'));
out.tag = await page.evaluate(() => {
  const tag = document.querySelector('script[src*="umami"]');
  return tag ? { src: tag.src, ...tag.dataset } : null;
});
out.scriptLoaded = await page.evaluate(() => typeof window.umami?.track === 'function');
out.landing = { requests: seen.map((request) => `${request.method} ${request.url}`), playerReadyWhenRequested: await readyAtRequest };
out.storage = await page.evaluate(() => ({ cookies: document.cookie, local: Object.keys(localStorage).filter((key) => /umami/i.test(key)), session: Object.keys(sessionStorage).filter((key) => /umami/i.test(key)) }));

const checks = {
  scriptOnce: scripts.length === 1,
  afterPlayerReady: out.landing.playerReadyWhenRequested === true,
  tagOk: !!out.tag && out.tag.src === 'https://cloud.umami.is/script.js' && /^[0-9a-f-]{36}$/.test(out.tag.websiteId ?? '') && out.tag.domains === 'frameline.artmarchuk.me' && out.tag.doNotTrack === 'true' && out.tag.excludeHash === 'true' && out.tag.autoPageview === 'false',
  noCookieNoStorage: out.storage.cookies === '' && out.storage.local.length === 0 && out.storage.session.length === 0,
};
if (!production) checks.nothingSent = sends.length === 0;

for (const [name, path] of [['monitor', '/preview.html?tier=studio'], ['embed', '/embed.html']]) {
  seen = [];
  await page.goto('about:blank');
  await page.goto(origin + path);
  await page.waitForFunction(() => document.querySelector('video')?.duration > 0, null, { timeout: 30000 });
  await page.waitForTimeout(4000);
  out[name] = { requests: seen.map((request) => `${request.method} ${request.url}`) };
  checks[`${name}NoUmami`] = seen.length === 0 && (await page.evaluate(() => !document.querySelector('script[src*="umami"]') && !('umami' in window)));
}
out.checks = checks;
out.pass = Object.values(checks).every(Boolean);
return out;
