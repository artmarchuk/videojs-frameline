// Browser check: the Viewer opens frame links. Body of an async function; `page` on any page of the site (local build
// or the public URL); the check navigates itself. It opens /preview.html?tier=viewer&media=cosmicDawn (30 fps, over a
// minute long) once per link: the new format (`#t=62.104&tc=00:01:02:02`), the format before `tc`
// (`#t=00:01:02:02`), the platforms' shorthand (`#t=1m2s`), a link whose `tc` and `t` disagree (opens on `tc`), and
// two range links (`#t=10,20` and `#tc=00:00:20:05,00:00:30:00`), which start at In. For each it expects the video
// paused, `currentTime` in the middle of the named frame (the Viewer has no frame clock; the middle is inside the
// frame without one), the time display showing that position, and the hash untouched.
// The same holds when the host autoplays (`autoplay=1&muted=1` in the hash, the monitor page's own option): still
// paused on the frame 2.5 s later. Autoplay without a link, or with a link that names no frame, must play, which also
// proves that the autoplay cases really autoplay.
// A seek the skin didn't make must not replace the link's frame (`foreign seek: …`), as in link-open.js: the page
// seeks to 0.1213 s while the link's own seek is running (`&foreignSeek=1`, read by the check's init script).
// Then the tier switch. `switch: kept`: a Viewer page opened with a link and switched to Studio shows the link's
// frame in Studio's timecode field, paused. `switch: not read twice`: the playhead is moved away in the Viewer first
// (to 00:00:30:15), and Studio stays there: it does not read the link again.
// No pro chunk is requested by any of the Viewer loads (`noProChunk`).
// Pages, windows and options for the runner (`npm run check:browsers`): manifest.mjs.
const out = {};
const FPS = 30;
const base = new URL('/preview.html?tier=viewer&media=cosmicDawn', page.url()).href;
const cases = [
  { hash: '#t=62.104&tc=00:01:02:02', frame: 62 * FPS + 2, shown: '1:02' },
  { hash: '#t=00:01:02:02', frame: 62 * FPS + 2, shown: '1:02' },
  { hash: '#t=1m2s', frame: 62 * FPS, shown: '1:02' },
  { hash: '#t=10&tc=00:00:20:05', frame: 20 * FPS + 5, shown: '0:20' },
  { hash: '#t=10,20', frame: 10 * FPS, shown: '0:10' },
  { hash: '#tc=00:00:20:05,00:00:30:00', frame: 20 * FPS + 5, shown: '0:20' },
];
const autoplay = '#autoplay=1&muted=1';
for (const linked of [...cases]) cases.push({ ...linked, hash: `${autoplay}&${linked.hash.slice(1)}`, hold: 2500 });
for (const linked of cases.filter((entry) => entry.hash.endsWith('t=10&tc=00:00:20:05'))) cases.push({ ...linked, foreign: true });
// With `foreignSeek` in the query: one seek to 0.1213 s, inside the first `seeking` that is not at the start. The
// listener is on the document and catches the event on its way down, so it runs before the skin's own.
await page.addInitScript(() => {
  const query = new URLSearchParams(location.search);
  if (!query.has('foreignSeek') && !query.has('trace')) return;
  const foreign = query.has('foreignSeek');
  const order = (window.__order = []);
  const note = (text) => order.push(`${Math.round(performance.now())} ms ${text}`);
  let done = false;
  for (const type of ['loadedmetadata', 'seeking', 'seeked']) {
    document.addEventListener(type, (event) => {
      const video = event.target;
      note(`${type} at ${video.currentTime.toFixed(4)}`);
      if (!foreign || type !== 'seeking' || done || video.currentTime < 1) return;
      done = true;
      video.currentTime = 0.1213;
      note('foreign seek to 0.1213');
    }, true);
  }
});
const middle = (frame) => (frame + 0.5) / FPS;
const proChunks = () => page.evaluate(() => performance.getEntriesByType('resource').map((entry) => entry.name.split('/').pop()).filter((name) => /^(runtime|studio|debug)-/.test(name)));
const settled = (frame) => page.waitForFunction(
  (time) => { const video = document.querySelector('video'); return video && !video.seeking && Math.abs(video.currentTime - time) < 0.02; },
  middle(frame), { timeout: 15000 },
).catch(() => {});
const checks = {};
const requested = [];
out.orders = {};
for (const { hash, frame, shown, hold = 600, foreign = false } of cases) {
  await page.goto('about:blank');
  await page.goto(base + (foreign ? '&foreignSeek=1' : '') + hash);
  await page.waitForFunction(() => document.querySelector('video')?.duration > 0, null, { timeout: 30000 });
  await settled(frame);
  await page.waitForTimeout(hold);
  const seen = await page.evaluate(() => {
    const video = document.querySelector('video');
    return { display: document.querySelector('.media-time-value')?.textContent.trim(), time: video.currentTime, paused: video.paused, hash: location.hash, tier: document.querySelector('.media-skin').dataset.tier };
  });
  const inFrame = Math.floor(seen.time * FPS + 0.01) === frame;
  const atMiddle = Math.abs(seen.time - middle(frame)) < 0.004;
  const name = foreign ? `foreign seek: ${hash}` : hash;
  checks[name] = seen.tier === 'viewer' && seen.display === shown && inFrame && atMiddle && seen.paused && seen.hash === hash;
  out[name] = { ...seen, expected: { frame, time: middle(frame), display: shown }, inFrame, atMiddle };
  requested.push(...(await proChunks()));
  if (foreign) {
    out.orders[hash] = await page.evaluate(() => window.__order);
    // The case proves nothing unless the foreign seek really happened.
    checks[`${name} (the foreign seek ran)`] = out.orders[hash].some((line) => line.includes('foreign seek'));
  }
}
for (const hash of [autoplay, `${autoplay}&t=banana`, `${autoplay}&t=9999`]) {
  await page.goto('about:blank');
  await page.goto(base + hash);
  const plays = await page
    .waitForFunction(() => { const video = document.querySelector('video'); return video && !video.paused && video.currentTime > 2; }, null, { timeout: 20000 })
    .then(() => true, () => false);
  checks[hash] = plays;
  out[hash] = { plays };
  requested.push(...(await proChunks()));
}
out.proChunks = requested;
checks.noProChunk = requested.length === 0;

// The tier switch: the monitor page's own Tier buttons.
const toStudio = async (timecode) => {
  await page.click('.monitor-switch[aria-label="Tier"] button:has-text("Studio")');
  await page.waitForSelector('[data-pro-timecode]', { timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('video')?.duration > 0, null, { timeout: 30000 });
  // The new media element gets the playhead once it has its metadata; then long enough for a second reading of the
  // link, if there were one, to move it.
  await page.waitForFunction((tc) => document.querySelector('[data-pro-timecode]')?.textContent.includes(tc), timecode, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500);
  return page.evaluate(() => {
    const video = document.querySelector('video');
    return { field: document.querySelector('[data-pro-timecode]').textContent.trim().replace(/^≈/, '').slice(0, 11), time: video.currentTime, paused: video.paused, tier: document.querySelector('.media-skin').dataset.tier };
  });
};
// A seek has ended on the frame: its `seeked` is in the page's event log (`&trace=1`). `currentTime` alone is not
// enough, it names the target from the moment a seek starts; and a seek made while the link's own is still running
// is one the skin didn't make, which the link's frame wins against, by design.
const landed = (frame) => page.waitForFunction(
  (line) => window.__order?.some((entry) => entry.endsWith(line)),
  `seeked at ${middle(frame).toFixed(4)}`, { timeout: 20000 },
).catch(() => {});
const link = { hash: '#t=62.104&tc=00:01:02:02', frame: 62 * FPS + 2, timecode: '00:01:02:02' };
const open = async () => {
  await page.goto('about:blank');
  await page.goto(`${base}&trace=1${link.hash}`);
  await page.waitForFunction(() => document.querySelector('video')?.duration > 0, null, { timeout: 30000 });
  await landed(link.frame);
  await page.waitForTimeout(600);
};

await open();
const kept = await toStudio(link.timecode);
checks['switch: kept'] = kept.tier === 'studio' && kept.field === link.timecode && Math.floor(kept.time * FPS + 0.01) === link.frame && kept.paused;
out['switch: kept'] = kept;
out.orders['switch: kept'] = await page.evaluate(() => window.__order);

await open();
const moved = { frame: 30 * FPS + 15, timecode: '00:00:30:15' };
await page.evaluate((time) => { document.querySelector('video').currentTime = time; }, middle(moved.frame));
await landed(moved.frame);
await page.waitForTimeout(700);
const stayed = await toStudio(moved.timecode);
checks['switch: not read twice'] = stayed.tier === 'studio' && stayed.field === moved.timecode && Math.floor(stayed.time * FPS + 0.01) === moved.frame && stayed.paused;
out['switch: not read twice'] = stayed;
out.orders['switch: not read twice'] = await page.evaluate(() => window.__order);

out.checks = checks;
out.pass = Object.values(checks).every(Boolean);
return out;
