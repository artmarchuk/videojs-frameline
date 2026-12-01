/**
 * Frame links and requested frames: the parts both tiers share. Pure: no React, no DOM, and nothing imported but the
 * timecode utilities, so the Viewer reads a link with the same code as Studio and loads no Studio code for it.
 * `studio/logic.ts` re-exports everything here beside the Studio-only logic (writing links, the range, the cuts).
 */
import { framesFromSeconds, parseTimecode, resolveFrameRate, type TimecodeOptions } from './timecode';

/**
 * Where inside a frame a seek aims, as a fraction of the frame. Half a frame keeps the seek clear of both
 * boundaries, so rounding in the browser cannot land it on a neighbouring frame.
 */
export const SEEK_OFFSET = 0.5;

/** Number of the last frame of a clip of `duration` seconds. */
export function lastFrameOf(duration: number, fps: number): number {
  return Math.max(0, framesFromSeconds(duration, fps) - 1);
}

/** The time to seek to so that `frame` is the frame on screen. */
export function seekTimeForFrame(frame: number, fps: number): number {
  const { exact } = resolveFrameRate(fps);
  return (Math.max(0, Math.floor(frame)) + SEEK_OFFSET) / exact;
}

/**
 * A frame the skin was asked to show (by a frame link, by the host's `seek`, or by a step) and that is not on screen
 * yet. `tries` counts how often it was asked for again after another seek ended somewhere else.
 */
export interface PendingTarget {
  frame: number;
  tries: number;
}

/** How often a target is asked for again before the skin gives up on it. */
export const TARGET_TRIES = 3;

/** While playing, a seek counts as landed up to this many frames past the target: the clock moves on at once. */
const PLAYING_SLACK_FRAMES = 2;

export type TargetEvent =
  /** The skin is asked for a frame. */
  | { type: 'request'; frame: number }
  /** A seek starts. `snapped`: its time already sits in the middle of a frame, as the skin's own seeks do. */
  | { type: 'seeking'; snapped: boolean }
  /** A seek ended on `frame`. */
  | { type: 'seeked'; frame: number; playing?: boolean }
  /** The user took over: a press on the timeline, a key, or a play they started. */
  | { type: 'user' };

/**
 * `seek`: seek to the target (again). `snap`: move the seek that just started to the middle of its frame.
 * `giveUp`: the target did not land in `TARGET_TRIES` more tries and is dropped. `none`: nothing to do.
 */
export type TargetAction = 'none' | 'seek' | 'snap' | 'giveUp';

/**
 * The rule for a requested frame: it is the target until it lands. A seek the skin didn't make (the streaming
 * engine skipping a gap, a seek left over from before the request) never replaces it: such a seek is left alone
 * while it runs, not snapped to a frame, and when it ends somewhere else the target is asked for again, at most
 * `TARGET_TRIES` times, so the skin never fights a stream that cannot show the frame. The user always wins: their
 * input drops the target. With no target, every seek is snapped to its frame.
 */
export function targetStep(pending: PendingTarget | null, event: TargetEvent): { pending: PendingTarget | null; action: TargetAction } {
  switch (event.type) {
    case 'request':
      return { pending: { frame: event.frame, tries: 0 }, action: 'seek' };
    case 'user':
      return { pending: null, action: 'none' };
    case 'seeking':
      return { pending, action: pending || event.snapped ? 'none' : 'snap' };
    case 'seeked': {
      if (!pending) return { pending: null, action: 'none' };
      const past = event.frame - pending.frame;
      if (past === 0 || (event.playing && past > 0 && past <= PLAYING_SLACK_FRAMES)) return { pending: null, action: 'none' };
      if (pending.tries >= TARGET_TRIES) return { pending: null, action: 'giveUp' };
      return { pending: { frame: pending.frame, tries: pending.tries + 1 }, action: 'seek' };
    }
  }
}

/**
 * A frame link holds its frame until this long after its seek has landed: a host that autoplays calls `play()` on
 * events that come just before or just after that (`loadedmetadata`, `canplay`).
 */
export const LINK_SETTLE_MS = 500;
/** A `play` this soon after a press or a key is the user's, and no frame link overrides it. */
export const USER_PLAY_MS = 1000;

/**
 * What a `play` means while a frame link may be holding its frame. `user`: it came within `USER_PLAY_MS` of a press
 * or a key, so the user started it; the link lets go for good. `pause`: nobody pressed anything and the link still
 * holds (`heldUntil`, `Infinity` until its frame is on screen), so it is the host's autoplay and is paused again.
 * `allow`: the hold is over. All three times are `performance.now()` values.
 */
export function linkPlayVerdict(now: number, pressedAt: number, heldUntil: number): 'user' | 'pause' | 'allow' {
  if (now - pressedAt < USER_PLAY_MS) return 'user';
  return now < heldUntil ? 'pause' : 'allow';
}

/**
 * Links to a frame. A link carries two keys in the URL fragment: `t`, the position in seconds as W3C Media Fragments
 * URI 1.0 defines it, so any tool that reads media fragments opens the right second, and `tc`, the timecode on
 * screen, so Frameline opens the exact frame. `#t=62.104&tc=00:01:02:02`. Media Fragments tells players to ignore
 * keys they do not know, so `tc` is safe beside `t`. Links written before this format (`#t=HH:MM:SS:FF`) still read.
 */
export const T_KEY = 't';
export const TC_KEY = 'tc';

/** A text fragment directive (`:~:text=…`) ends the part of the hash that holds keys. */
const DIRECTIVE = ':~:';

/** The raw values of the link keys in a hash, percent-decoded. A key that is absent or unreadable is `null`. */
export interface LinkFields {
  t: string | null;
  tc: string | null;
}

/** A hash without `#`, split into the part that holds keys and the text fragment directive after it (or `''`). */
export function splitDirective(hash: string): [string, string] {
  const body = hash.replace(/^#/, '');
  const at = body.indexOf(DIRECTIVE);
  return at === -1 ? [body, ''] : [body.slice(0, at), body.slice(at)];
}

/**
 * The raw `t` and `tc` values in a hash. Reading stops at a text fragment directive (`:~:`). When a key appears
 * more than once, the last one counts, as in Media Fragments.
 */
export function readLinkPosition(hash: string): LinkFields {
  const fields: LinkFields = { t: null, tc: null };
  const [keys] = splitDirective(hash);
  for (const part of keys.split('&')) {
    const at = part.indexOf('=');
    if (at === -1) continue;
    const key = part.slice(0, at);
    if (key !== T_KEY && key !== TC_KEY) continue;
    let value: string | null;
    try {
      value = decodeURIComponent(part.slice(at + 1)) || null;
    } catch {
      value = null;
    }
    fields[key] = value;
  }
  return fields;
}

/** The start of a range (`10,20` is 10, `,20` is 0). A value with no comma is returned as it is. */
function rangeStart(value: string): string {
  const at = value.indexOf(',');
  if (at === -1) return value;
  return value.slice(0, at) || '0';
}

const NPT_SECONDS = /^(\d+(?:\.\d*)?)$/;
const NPT_MMSS = /^(\d{1,2}):(\d{2}(?:\.\d*)?)$/;
const NPT_HHMMSS = /^(\d+):(\d{2}):(\d{2}(?:\.\d*)?)$/;
const SHORTHAND = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/i;

/**
 * Seconds in a link's `t`: every Media Fragments form (`62.5`, `npt:62.5`, `1:02.5`, `0:01:02.5`) and the video
 * platforms' shorthand (`90s`, `1m42s`, `1h2m3s`). `null` for anything else.
 */
export function parseLinkSeconds(value: string): number | null {
  const text = value.trim();
  const npt = text.replace(/^npt:/, '');

  let match = NPT_SECONDS.exec(npt);
  if (match) return Number(match[1]);

  match = NPT_MMSS.exec(npt);
  if (match) {
    const [mm, ss] = [Number(match[1]), Number(match[2])];
    return mm < 60 && ss < 60 ? mm * 60 + ss : null;
  }

  match = NPT_HHMMSS.exec(npt);
  if (match) {
    const [hh, mm, ss] = [Number(match[1]), Number(match[2]), Number(match[3])];
    return mm < 60 && ss < 60 ? hh * 3600 + mm * 60 + ss : null;
  }

  match = SHORTHAND.exec(text);
  if (match && (match[1] || match[2] || match[3])) {
    return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
  }
  return null;
}

const FOUR_FIELDS = /^(\d{1,3}:\d{2}:\d{2})([:;.])(\d{2,3})$/;

/**
 * A timecode in a link, read with the player's rate, start offset and drop-frame setting, as a frame number from the
 * start of the media. `;` before the frames means drop-frame; in `tc`, so does `.` (`allowDot`). `null` when the text
 * is not a timecode, or names a frame before the start offset.
 */
function parseLinkTimecode(value: string, fps: number, options: TimecodeOptions, allowDot: boolean): number | null {
  const match = FOUR_FIELDS.exec(value.trim());
  if (!match) return null;
  if (match[2] === '.' && !allowDot) return null;
  const frames = parseTimecode(`${match[1]}${match[2] === '.' ? ';' : match[2]}${match[3]}`, fps, options);
  if (frames === null) return null;
  const frame = frames - Math.floor(options.startFrames ?? 0);
  return frame >= 0 ? frame : null;
}

/** Where a link points, and the frame its other key named when the two disagree. */
export interface LinkTarget {
  frame: number;
  /** Which key gave the frame. */
  from: 'tc' | 't';
  /** Set when `tc` and `t` both name a frame inside the media, more than one frame apart: the frame `t` named. */
  disagreement: number | null;
}

/**
 * The frame a link opens on. Reads, in order, and takes the first that gives a frame inside the media
 * (`0` to `lastFrame`):
 * 1. `tc`, a timecode;
 * 2. `t` holding a timecode (`HH:MM:SS:FF` or `HH:MM:SS;FF`, links written before `tc`; a Media Fragments value never
 *    has four fields);
 * 3. `t` in seconds, in every Media Fragments form;
 * 4. `t` in the platforms' shorthand (`1m42s`).
 * Seconds become the frame that contains them. A range (`t=10,20`, `tc=a,b`) is read from its start. `null` when
 * nothing can be read.
 */
export function resolveLinkPosition(
  fields: LinkFields,
  fps: number,
  options: TimecodeOptions = {},
  lastFrame = Number.POSITIVE_INFINITY,
): LinkTarget | null {
  const inside = (frame: number | null) => (frame !== null && frame >= 0 && frame <= lastFrame ? frame : null);

  let tc: number | null = null;
  if (fields.tc !== null) {
    const start = fields.tc.trim();
    // An empty range start (`tc=,b`) is the start of the media.
    tc = inside(start.startsWith(',') ? 0 : parseLinkTimecode(rangeStart(start), fps, options, true));
  }

  let t: number | null = null;
  if (fields.t !== null) {
    const start = rangeStart(fields.t.trim());
    const fromTimecode = parseLinkTimecode(start, fps, options, false);
    if (fromTimecode !== null) t = inside(fromTimecode);
    else {
      const seconds = parseLinkSeconds(start);
      t = seconds === null ? null : inside(framesFromSeconds(seconds, fps));
    }
  }

  if (tc !== null) return { frame: tc, from: 'tc', disagreement: t !== null && Math.abs(tc - t) > 1 ? t : null };
  if (t !== null) return { frame: t, from: 't', disagreement: null };
  return null;
}

/** The development warning for a link whose `tc` and `t` name different frames (`LinkTarget.disagreement`). */
export function linkDisagreement(fields: LinkFields, link: LinkTarget): string {
  return (
    `The link's tc (${fields.tc}) names frame ${link.frame} and its t (${fields.t}) frame ${link.disagreement}. ` +
    "Opening on the tc frame. Check the player's fps and startTimecode against the page that wrote the link."
  );
}
