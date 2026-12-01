import { describe, expect, it } from 'vitest';

import {
  lastFrameOf,
  LINK_SETTLE_MS,
  linkDisagreement,
  linkPlayVerdict,
  readLinkPosition,
  resolveLinkPosition,
  seekTimeForFrame,
  targetStep,
  USER_PLAY_MS,
} from './link';
import linkSource from './link.ts?raw';
import * as studio from './studio/logic';
import timecodeSource from './timecode.ts?raw';
import viewerLinkSource from './viewer-link.ts?raw';
import { formatTimecode, framesFromSeconds, parseTimecode, resolveFrameRate, type TimecodeOptions } from './timecode';

const imports = (source: string) => [...source.matchAll(/from '([^']+)'/g)].map((match) => match[1]);

describe('the link module is what the Viewer loads', () => {
  it('imports nothing but the timecode utilities', () => {
    expect(imports(linkSource)).toEqual(['./timecode']);
    expect(imports(timecodeSource)).toEqual(['./fps']);
  });

  it("the Viewer's reader imports no Studio code, no store and no frame clock", () => {
    expect(imports(viewerLinkSource).sort()).toEqual(['./dev', './link', './timecode', '@videojs/react', 'react']);
  });

  it('Studio reads links with the same functions', () => {
    expect(studio.readLinkPosition).toBe(readLinkPosition);
    expect(studio.resolveLinkPosition).toBe(resolveLinkPosition);
    expect(studio.seekTimeForFrame).toBe(seekTimeForFrame);
    expect(studio.targetStep).toBe(targetStep);
    expect(studio.linkPlayVerdict).toBe(linkPlayVerdict);
  });
});

describe('the Viewer seeks to the middle of the frame a link names', () => {
  const open = (hash: string, fps: number, options: TimecodeOptions = {}, lastFrame?: number) =>
    resolveLinkPosition(readLinkPosition(hash), fps, options, lastFrame);

  const rates: { name: string; fps: number; options: TimecodeOptions }[] = [
    { name: '23.976', fps: 23.976, options: { startFrames: parseTimecode('01:00:00:00', 23.976) ?? 0 } },
    { name: '24', fps: 24, options: { startFrames: parseTimecode('01:00:00:00', 24) ?? 0 } },
    { name: '25', fps: 25, options: { startFrames: parseTimecode('10:00:00:00', 25) ?? 0 } },
    {
      name: '29.97 drop-frame',
      fps: 29.97,
      options: { dropFrame: true, startFrames: parseTimecode('01:00:00;00', 29.97, { dropFrame: true }) ?? 0 },
    },
  ];
  // The first frames, a frame whose start does not survive milliseconds, the frames round a minute (where drop-frame
  // skips two numbers), ten minutes (where it does not) and an hour in.
  const frames = [0, 1, 2, 1489, 1490, 1798, 1799, 1800, 1801, 17981, 17982, 17983, 107892, 215999];

  for (const { name, fps, options } of rates) {
    it(`at ${name} with a start timecode`, () => {
      const { exact } = resolveFrameRate(fps);
      for (const frame of frames) {
        const tc = formatTimecode(frame, fps, options);
        const link = open(`#t=${studio.linkSeconds(frame, fps)}&tc=${tc}`, fps, options);
        expect(link, tc).toEqual({ frame, from: 'tc', disagreement: null });

        const time = seekTimeForFrame(link!.frame, fps);
        expect(time, tc).toBeCloseTo((frame + 0.5) / exact, 9);
        // Strictly inside the frame, a good way from both of its edges, and read back as the same frame.
        expect(time - frame / exact, tc).toBeGreaterThan(0.4 / exact);
        expect((frame + 1) / exact - time, tc).toBeGreaterThan(0.4 / exact);
        expect(framesFromSeconds(time, fps), tc).toBe(frame);
        expect(formatTimecode(framesFromSeconds(time, fps), fps, options), tc).toBe(tc);

        // The same frame from `t` alone, as a tool that only knows Media Fragments would write it.
        expect(open(`#t=${studio.linkSeconds(frame, fps)}`, fps, options)?.frame, tc).toBe(frame);
        // And from a link written before `tc` existed.
        expect(open(`#t=${tc}`, fps, options)?.frame, tc).toBe(frame);
      }
    });
  }

  it('reads in the order tc, old timecode in t, seconds, shorthand', () => {
    expect(open('#t=10&tc=00:00:20:05', 30)).toEqual({ frame: 605, from: 'tc', disagreement: 300 });
    expect(open('#t=00:01:02:02', 30)).toEqual({ frame: 1862, from: 't', disagreement: null });
    expect(open('#t=62.5', 30)?.frame).toBe(1875);
    expect(open('#t=1m2s', 30)?.frame).toBe(1860);
  });

  it('starts a range at In and ignores its end', () => {
    expect(open('#t=10,20', 24)?.frame).toBe(240);
    expect(open('#t=,20', 24)?.frame).toBe(0);
    expect(open('#tc=00:00:20:05,00:00:30:00', 30)?.frame).toBe(605);
    expect(seekTimeForFrame(open('#t=10,20', 24)!.frame, 24)).toBeCloseTo(240.5 / 24, 9);
  });

  it('ignores what it cannot read, and a frame outside the media', () => {
    const last = lastFrameOf(60, 24);
    expect(open('', 24, {}, last)).toBeNull();
    expect(open('#chapter-2', 24, {}, last)).toBeNull();
    expect(open('#t=banana', 24, {}, last)).toBeNull();
    expect(open('#t=9999', 24, {}, last)).toBeNull();
    expect(open('#tc=00:59:00:00&t=12', 24, {}, last)).toEqual({ frame: 288, from: 't', disagreement: null });
    expect(open('#t=59.99', 24, {}, last)?.frame).toBe(last);
  });

  it('says which frames a disagreeing link names', () => {
    const fields = readLinkPosition('#t=10&tc=00:00:20:05');
    const text = linkDisagreement(fields, open('#t=10&tc=00:00:20:05', 30)!);
    expect(text).toContain('tc (00:00:20:05) names frame 605');
    expect(text).toContain('t (10) frame 300');
  });
});

describe('a play while a link holds its frame', () => {
  const now = 10_000;

  it("is the user's within a second of a press, whatever the hold", () => {
    expect(linkPlayVerdict(now, now - 50, Infinity)).toBe('user');
    expect(linkPlayVerdict(now, now - (USER_PLAY_MS - 1), Infinity)).toBe('user');
    expect(linkPlayVerdict(now, now - 50, 0)).toBe('user');
  });

  it('is paused again while the link holds and nobody pressed', () => {
    expect(linkPlayVerdict(now, -Infinity, Infinity)).toBe('pause');
    expect(linkPlayVerdict(now, now - USER_PLAY_MS, Infinity)).toBe('pause');
    expect(linkPlayVerdict(now, -Infinity, now + LINK_SETTLE_MS)).toBe('pause');
  });

  it('is left alone once the hold is over, or when there is no link', () => {
    expect(linkPlayVerdict(now + LINK_SETTLE_MS, -Infinity, now + LINK_SETTLE_MS)).toBe('allow');
    expect(linkPlayVerdict(now, -Infinity, 0)).toBe('allow');
  });
});
