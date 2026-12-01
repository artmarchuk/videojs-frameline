> Detail moved out of `NOTES.md` when it was condensed, kept as written. The current state is in `NOTES.md`; the
> build log until 22 Nov 2026 is in `NOTES-2026-11.md`.

## Moved on 1 Dec 2026 (branch `wrap-up`)

**From Checks, "Known failures and flaky checks":**

- Fixed on 24 Nov: `dock-polish.js` `keys` waits for the announcement (it read it after 150 ms); `phone-transport.js` drags by dispatched pointer events in Firefox and WebKit (a real touch through CDP in Chromium); `zoom.js` `grabSame` allows WebKit one level per channel (the first frame WebKit draws to a canvas after it starts is rounded differently from every later one: 10.2% of the pixels, by exactly 1, with no seek between), and compares two grabs of the same rendition (on the runner Auto went from 1080p to 2160p between them). `configurator.js` passes in WebKit with `clipboard-read`, which the runner grants. The same day, the seek race (Architecture, "Requested frames"): `link-open.js` has a case with a foreign seek inside the link's seek, `configurator.js` one with the media ready before the Studio code (`stagedFastOk`); both fail on the skin before the fix, and neither check has a known failure now. The manifest gives `axe-audit.js` (zero in `counts`) and `guides-menu-focus.js` ("Title safe" first, focus back on Guides) their verdicts; the files return none. The landing hero is staged: `configurator.js` expects the staged range and guides, and screenshots of it show that state, not an empty player.

**From the Log, 23 Nov, 0.1.0 readiness (branch `release-readiness`):**

In production 23 Nov (`f177682`): `viewer-gate.js`, `link-open.js` and `embed-link.js` pass in three engines (WebKit `link-open.js` flaky, see Known failures), artmarchuk.me plays and its link opens the frame, the landing hero is staged, every menu opens above its button inside the player (Studio 1440 px in three engines, 422 px touch, Viewer).
