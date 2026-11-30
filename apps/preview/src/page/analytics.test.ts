import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTracker, QUEUE_MS, QUEUE_SIZE, withinBucket, type Umami } from './analytics';

describe('the analytics wrapper', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const setup = (loaded: boolean) => {
    const calls: unknown[][] = [];
    const umami: Umami = { track: (...args: unknown[]) => void calls.push(args) };
    const state = { umami: loaded ? umami : undefined };
    return { calls, tracker: createTracker(() => state.umami), arrive: () => (state.umami = umami) };
  };

  it('does nothing without Umami', () => {
    const { calls, tracker } = setup(false);
    expect(() => tracker.track('configure-open')).not.toThrow();
    tracker.flush();
    expect(calls).toEqual([]);
  });

  it('sends an event with its data', () => {
    const { calls, tracker } = setup(true);
    tracker.track('show-me', { task: 'range', from: 'cue' });
    tracker.track('configure-open');
    expect(calls).toEqual([
      ['show-me', { task: 'range', from: 'cue' }],
      ['configure-open', undefined],
    ]);
  });

  it('sends each name and data once per page view', () => {
    const { calls, tracker } = setup(true);
    tracker.track('show-me', { task: 'range', from: 'cue' });
    tracker.track('show-me', { task: 'range', from: 'cue' });
    tracker.track('show-me', { task: 'range', from: 'feature' });
    tracker.track('snippet-copy');
    tracker.track('snippet-copy');
    expect(calls).toEqual([
      ['show-me', { task: 'range', from: 'cue' }],
      ['show-me', { task: 'range', from: 'feature' }],
      ['snippet-copy', undefined],
    ]);
  });

  it('keeps events fired before the script arrives and sends them when it loads', () => {
    const { calls, tracker, arrive } = setup(false);
    tracker.track('configure-open');
    tracker.track('tier', { tier: 'viewer' });
    vi.advanceTimersByTime(QUEUE_MS - 1);
    arrive();
    tracker.flush();
    expect(calls).toEqual([
      ['configure-open', undefined],
      ['tier', { tier: 'viewer' }],
    ]);
    tracker.flush();
    tracker.track('configure-open');
    expect(calls).toHaveLength(2);
  });

  it('drops an event that has waited 10 s, and does not send it later', () => {
    const { calls, tracker, arrive } = setup(false);
    tracker.track('configure-open');
    vi.advanceTimersByTime(6000);
    tracker.track('snippet-copy');
    vi.advanceTimersByTime(QUEUE_MS - 6000);
    arrive();
    tracker.flush();
    expect(calls).toEqual([['snippet-copy', undefined]]);
    tracker.track('configure-open');
    expect(calls).toHaveLength(1);
  });

  it('queues at most 20 events', () => {
    const { calls, tracker, arrive } = setup(false);
    for (let index = 0; index < QUEUE_SIZE + 5; index++) tracker.track('github', { place: `p${index}` });
    arrive();
    tracker.flush();
    expect(calls).toHaveLength(QUEUE_SIZE);
    expect(calls.at(-1)).toEqual(['github', { place: `p${QUEUE_SIZE - 1}` }]);
  });

  it('survives a tracker that throws', () => {
    const tracker = createTracker(() => ({
      track: () => {
        throw new Error('blocked');
      },
    }));
    expect(() => tracker.track('configure-open')).not.toThrow();
  });
});

describe('withinBucket', () => {
  it('puts seconds since load into four buckets', () => {
    expect([0, 9.99, 10, 29.9, 30, 59.9, 60, 600].map(withinBucket)).toEqual(['0-10', '0-10', '10-30', '10-30', '30-60', '30-60', '60+', '60+']);
  });
});
