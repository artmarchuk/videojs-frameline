/**
 * The landing page's analytics: Umami Cloud, without cookies. This file is the one place that names the setup, and
 * `track` is the only way the page sends an event. Nothing under `src/` (the skin, the npm package) knows about it,
 * and no other page loads it.
 *
 * - The tracker is added from code, after the player is ready (main.tsx decides when), so it never delays the player.
 * - It counts on the production host only (`data-domains`): local runs and Vercel previews send nothing.
 * - It respects Do Not Track, and it leaves the frame link in the hash (`#t=…&tc=…`) out of what it sends.
 * - One page view per visit to the page: Umami would otherwise count one for every change of the query string, and
 *   Configure changes it on every click.
 * - Our code writes no cookie and no storage for it. Event data is a fixed set of names: no free text, no timecodes,
 *   no URLs.
 *
 * Checked against docs.umami.is (tracker configuration, tracker functions) and the tracker's source on 1 Dec 2026.
 */

export const UMAMI = {
  /** The website's public ID in Umami Cloud. Empty: no script is loaded and nothing is sent. */
  websiteId: '10191415-565f-4292-ad63-1f2ed5e1071f',
  src: 'https://cloud.umami.is/script.js',
  /** The only host that counts. Umami compares it with `location.hostname`. */
  domains: 'frameline.artmarchuk.me',
};

export type EventData = Record<string, string>;

/** The part of Umami's tracker this page uses: `track()` is a page view, `track(name, data)` an event. */
export interface Umami {
  track(name?: string, data?: EventData): unknown;
}

/** Events that wait for the tracker: at most this many. */
export const QUEUE_SIZE = 20;
/** An event that has waited this long for the tracker is dropped. */
export const QUEUE_MS = 10_000;

/**
 * The wrapper. `umami` returns the tracker once it is there. Each event is sent at most once per page view (per name
 * and data), so a count reads as "how many visits did this". Until the tracker arrives, events wait in a short queue;
 * `flush` sends them. Without a tracker it does nothing.
 */
export function createTracker(umami: () => Umami | undefined) {
  const sent = new Set<string>();
  let queue: { name: string; data: EventData | undefined; timer: ReturnType<typeof setTimeout> }[] = [];

  const send = (tracker: Umami, name: string, data: EventData | undefined) => {
    try {
      void tracker.track(name, data);
    } catch {
      // Analytics never breaks the page.
    }
  };

  function track(name: string, data?: EventData) {
    const key = `${name} ${JSON.stringify(data ?? {})}`;
    if (sent.has(key)) return;
    sent.add(key);
    const tracker = umami();
    if (tracker) return send(tracker, name, data);
    if (queue.length >= QUEUE_SIZE) return;
    const entry = { name, data, timer: setTimeout(() => (queue = queue.filter((item) => item !== entry)), QUEUE_MS) };
    queue.push(entry);
  }

  function flush() {
    const tracker = umami();
    if (!tracker) return;
    const waiting = queue;
    queue = [];
    for (const { name, data, timer } of waiting) {
      clearTimeout(timer);
      send(tracker, name, data);
    }
  }

  return { track, flush };
}

/** Seconds since the page loaded, as the bucket `tool-used` reports. */
export function withinBucket(seconds: number): '0-10' | '10-30' | '30-60' | '60+' {
  if (seconds < 10) return '0-10';
  if (seconds < 30) return '10-30';
  if (seconds < 60) return '30-60';
  return '60+';
}

const tracker = createTracker(() => (window as { umami?: Umami }).umami);

/** Sends an event, once per page view for each name and data. Does nothing when Umami isn't there. */
export const track = tracker.track;

let requested = false;

/** Adds Umami's script to the page, once. main.tsx calls it when the player is ready. */
export function loadAnalytics() {
  if (requested || !UMAMI.websiteId) return;
  requested = true;
  const script = document.createElement('script');
  script.async = true;
  script.src = UMAMI.src;
  script.dataset.websiteId = UMAMI.websiteId;
  script.dataset.domains = UMAMI.domains;
  script.dataset.doNotTrack = 'true';
  script.dataset.excludeHash = 'true';
  script.dataset.autoPageview = 'false';
  script.addEventListener('load', () => {
    const umami = (window as { umami?: Umami }).umami;
    if (!umami) return;
    try {
      void umami.track(); // the one page view
    } catch {
      // as above
    }
    tracker.flush();
  });
  document.head.appendChild(script);
}
