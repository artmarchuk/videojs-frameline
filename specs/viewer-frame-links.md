# The Viewer opens frame links

A reviewer copies a link to a frame in Studio and sends it to a client. The client watches in the Viewer, and today the Viewer ignores the link: the reading code lives in Studio code, which the Viewer never loads. After this change, a Viewer page opened with a frame link lands on that frame, paused, and still loads no Studio code.

Read first: `CLAUDE.md`, `specs/PROJECT-OVERVIEW.md`, `NOTES.md` (Frame links, Requested frames, Known failures), `FEATURES.md`, the README sections "Links to a frame" and "Weight", `src/pro/studio/logic.ts` (`readLinkPosition`, `resolveLinkPosition`) and `src/pro/frameline-skin.tsx`.

The repo is public: commits, comments and docs describe the change for an outside reader. Follow "Branches and deploys" in `CLAUDE.md`, including CI before `main`. This spec is untracked in the main folder: move it (don't copy it) into your worktree and commit it there first.

**Scope.** Reading links in the Viewer tier. No UI change, no new prop, no new event, no new shortcut, no change to the link format or to how Studio reads links. The Viewer still doesn't copy links unless a host turns copy link on over Viewer, as today.

---

## 1. What the Viewer does with a link

1. **Same reading rules as Studio.** The Viewer reads the page's hash with the same code and in the same order (`tc`, then an old four-field timecode in `t`, then Media Fragments seconds, then shorthand like `1m2s`), with the player's `fps`, `startTimecode` and `dropFrame`. The first value inside the media wins; anything that can't be read is ignored and the player opens normally.
2. **It lands on the frame, paused.** The Viewer has no frame clock, so it seeks to the middle of the frame: `(frame + 0.5) / rate`. That lands inside the frame without one.
3. **Autoplay doesn't override it,** by the same rule as Studio: a link is a requested frame; the player stays paused on it, and a play the user starts drops the request. Seeks the player didn't make (hls.js skipping a gap at the start, for example) must not move it off the frame. Reuse the rules in `NOTES.md` under "Requested frames"; don't write a second, different version of them.
4. **A range link starts at In.** The Viewer has no range, so it reads the start of a range in `t` or `tc` and ignores the end, as the reader already does.
5. **No announcement.** The page opens on the frame; the time display shows where it is. No toast, no live-region message.
6. **The time display** shows the position the Viewer seeked to, as it does after any seek.

## 2. Pay for what you use

- The reading code must reach the Viewer without any Studio code: no Studio component, no store, no frame clock, no Studio CSS. If the parser's module pulls in more than it needs, split it so the Viewer imports only the pure parts.
- The Viewer still requests no pro chunk (`viewer-gate.js`).
- Report the Viewer's weight before and after, from `npm run check:consumer` (README, "Weight"). Growth beyond the parser and the seek itself is a finding: say what it is.
- A Viewer that switches to Studio (the landing page's tier switch, a host that changes `tier`) must not read the link twice or fight Studio's own reading. The rule: whichever tier is on screen when the media is ready reads the link once; a later switch keeps the playhead where it is.

## 3. Docs

- **README, "Links to a frame":** both tiers open links; the Viewer lands on the middle of the frame, Studio on the frame.
- **FEATURES.md:** the "a page opened with a link" row becomes Both, with how to try it in the Viewer.
- **NOTES.md:** replace "The Viewer does not read links" with the new behaviour, in your own lines.

---

## Verification

- Typecheck, unit tests, build and the contrast script pass.
- Unit tests for any parser module you split out, and for the midpoint seek at 23.976, 24, 25 and 29.97 drop-frame with a start timecode: the seek time falls inside the named frame.
- Browser checks (add them to the manifest):
  - a Viewer page opened with `#t=…&tc=…` (new format), `#t=HH:MM:SS:FF` (old) and `#t=1m2s` lands paused on the right position, read from the time display and from `currentTime`;
  - the same with the host autoplaying;
  - a range link starts at In;
  - a Viewer page with a link then switched to Studio: the frame is kept, the link isn't applied twice;
  - `viewer-gate.js` still passes: no pro chunk.
  Run them in Chromium, Firefox and WebKit; CI runs Chromium.
- `npm run check:consumer` passes, with the Viewer's weight in the report.
- Deploy a preview of the branch and open one Studio-copied link in a Viewer page by hand (`?tier=viewer` with the copied hash): it lands on the frame, paused.
- Merge into `main` as `CLAUDE.md` says. Don't deploy production; Artem asks for it.

## Report

1. The preview URL, the pull request and the final commit on `main`.
2. One line per section, and any differences from this file.
3. The browser check table: Chromium, Firefox, WebKit.
4. The Viewer's weight before and after.
5. Unverified, and Backlog proposals.
