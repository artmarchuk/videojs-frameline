# Landing page: privacy-friendly analytics (Umami Cloud)

Backlog: the P1 item "Third-party analytics on the landing page" on the Website tab of the backlog spreadsheet.

The landing page (the site root) gets cookie-free analytics from Umami Cloud: visits, where they come from, and which parts of the page people use. The goal is to learn whether the page works (a visitor understands it in 10 s and uses Studio within 30 s, per the product marketing brief) and what to improve next. Page code only: nothing under `src/` changes, and the skin and the npm package never contain tracking.

Work on a new branch, `landing-analytics`, from `main`. Deploy a preview; the author merges.

## Before you start: the author's part

Artem creates the Umami Cloud account, adds the website `frameline.artmarchuk.me`, and gives you the **website ID** (a public UUID; it goes in the page). Until you have it, build everything with a placeholder and keep the script switched off; say so in the report.

Check every Umami detail below (the script URL, its `data-` attributes, `umami.track`) against Umami's current docs (docs.umami.is) before using it. If something differs, the docs win; report it.

## 1. Loading the script

- One place names the setup: a small module, for example `apps/preview/src/page/analytics.ts`, with the website ID and the script URL. No ID, no script.
- Load the Umami script **only on the landing page** (`index.html`), not on `/preview.html`, the embed page or the workbench.
- Load it **after the player is ready** (or on the first idle moment after load, whichever is later), by adding the script tag from code. It must not delay the player or the staged hero, and the layout-shift results must not change.
- Restrict counting to the production host with Umami's domain setting (`data-domains="frameline.artmarchuk.me"`), so local runs and Vercel previews send nothing.
- Respect Do Not Track (Umami's `data-do-not-track`).
- No cookies, no local storage written by our code for analytics, no fingerprinting, no personal data in any event.

## 2. Events

A small `track(name, data?)` wrapper is the only way the page sends events. It does nothing when Umami isn't loaded. Events fired before the script arrives wait in a short queue (at most 20) and are sent once it loads; anything left after 10 s is dropped.

**Each event is sent at most once per page view** (per name and data), so the counts mean "how many visits did this", and the free plan's event allowance goes on visits, not clicks.

| Event | Data | When |
|---|---|---|
| `show-me` | `{ task, from: "feature" }` | A feature row's Show me (`task` = the row's `data-task`: range, step, review, guides, zoom, grab) |
| `show-me` | `{ task, from: "cue" }` | A cue row's Show me (`data-cue`: range, step, zoom) |
| `tool-used` | `{ tool, within }` | The visitor uses a Studio tool themselves, not through Show me: `tool` = range, step, guides, zoom, grab, copy-link, play. `within` = seconds since the page loaded, in buckets: `0-10`, `10-30`, `30-60`, `60+` |
| `configure-open` | none | Configure opens |
| `tier` | `{ tier }` | The Tier radio in Configure changes |
| `snippet-copy` | none | The Copy button in Configure's Code panel |
| `github` | `{ place }` | A GitHub link: `header`, `hero`, `host`, `readme`, `footer` |
| `features-link` | none | The header's Features link |
| `why-seen` | none | At least half of the Why section has been on screen once |

Rules for `tool-used`:
- Use the skin's host events that the page already listens to for the event log (`onInOutChange`, `onGuidesChange`, `onZoomChange`, `onFrameGrab`, `onCopyLink`, and play). For `step`, use the page's existing way of seeing a frame change that the visitor caused; if there is none that tells a step from playback, leave `step` out and report it.
- Ignore what the page does itself: the staged range and guide on load, and everything a Show me task does.
- Only the first use of each tool in a page view counts.

Name events and data exactly as in the table. No free text, no timecodes, no URLs in event data.

## 3. Privacy note

Add a short "Analytics" note to the README's site section: the landing page counts visits and which page controls are used with Umami Cloud, without cookies or personal data; the player and the npm package contain no tracking. Mention it in `NOTES.md` as well.

## Verify

1. **No effect on the player:** layout shift on first load at 390, 760, 1100 and 1440 px (still under 0.01), and the staged hero opens as before. The landing check passes.
2. **Loading order:** in a network log, the Umami script is requested after the player is ready, never before.
3. **Nothing sent off production:** on `localhost` and on the Vercel preview, no request goes to Umami's collection endpoint.
4. **The events:** with the domain restriction switched to the test host for one local run only (not committed), every event in the table fires once with the right data, a second click sends nothing, and the staged state and Show me tasks don't produce `tool-used`. Paste the logged payloads into the report.
5. **No other pages load it:** `/preview.html` and the embed page make no Umami request.
6. **Unit tests** for the wrapper: no-op without Umami, once-per-view, the queue and its 10 s limit, the `within` buckets.
7. Axe (zero serious or critical), typecheck, tests, build.

## Report

The preview URL, the network-log evidence for 2, 3 and 5, the event payloads for 4, anything that differed from Umami's docs, and whether the website ID is in place.

After the production deploy, the author opens Umami's realtime view and checks one visit and one event arrive.
