import { useContainer, useMedia } from '@videojs/react';
import { useEffect, useRef } from 'react';

import { warnOnce } from './dev';
import {
  lastFrameOf,
  LINK_SETTLE_MS,
  linkDisagreement,
  linkPlayVerdict,
  readLinkPosition,
  resolveLinkPosition,
  seekTimeForFrame,
  targetStep,
  type PendingTarget,
} from './link';
import { framesFromSeconds, parseTimecode } from './timecode';

export interface ViewerLinkOptions {
  /** Off while Studio is on screen or on its way: Studio reads the link itself. */
  enabled: boolean;
  fps: number;
  startTimecode?: string | undefined;
  dropFrame?: boolean | undefined;
  /** Set once the player has read the page's link, in either tier. Shared with Studio, so it is read once. */
  linkRead: { current: boolean };
}

/**
 * The Viewer's side of frame links: a page opened with `#t=…&tc=…` opens on that frame, paused. The link is read by
 * the code Studio reads it with (`./link`), once, when the media has a duration. The Viewer has no frame clock, so
 * it seeks to the middle of the frame (`seekTimeForFrame`), which is inside the frame without one.
 *
 * The link is a requested frame, by Studio's rules (`targetStep`, `linkPlayVerdict`): a seek that ends on another
 * frame (the streaming engine skipping a gap at the start) is followed by a new seek to the frame, a few times at
 * most; a host's autoplay is paused again until the frame has been on screen for a moment; a key, a press on the
 * player or a play the user starts ends all of it. Nothing is announced and nothing is drawn.
 */
export function useViewerLink(options: ViewerLinkOptions): void {
  const container = useContainer() as Element | null;
  // Read so that the effect runs again when media attaches or is swapped.
  const media = useMedia();
  const latest = useRef(options);
  latest.current = options;
  const { enabled, linkRead } = options;

  // In refs, so the hold outlives a second run of the effect.
  const pending = useRef<PendingTarget | null>(null);
  const heldUntil = useRef(0);
  const pressedAt = useRef(-Infinity);
  const userPlayed = useRef(false);

  useEffect(() => {
    if (!enabled || !container || !media) return;
    // Nothing to do once the link was read and its hold is over.
    if (linkRead.current && !pending.current && heldUntil.current === 0) return;
    const video = container.querySelector('video');
    if (!video) return;

    const presses = ['keydown', 'keyup', 'pointerup', 'click'];
    const frameAt = () => framesFromSeconds(video.currentTime, latest.current.fps);
    const seek = (frame: number) => {
      video.currentTime = seekTimeForFrame(frame, latest.current.fps);
    };
    const release = () => {
      pending.current = targetStep(pending.current, { type: 'user' }).pending;
    };

    const stop = () => {
      for (const type of presses) document.removeEventListener(type, onPress, true);
      container.removeEventListener('pointerdown', onPress, true);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('loadedmetadata', apply);
      video.removeEventListener('durationchange', apply);
    };

    const apply = () => {
      if (linkRead.current || !(video.duration > 0)) return;
      linkRead.current = true;
      const { fps, startTimecode, dropFrame } = latest.current;
      const startFrames = (startTimecode === undefined ? 0 : parseTimecode(startTimecode, fps)) ?? 0;
      const fields = readLinkPosition(window.location.hash);
      const link = resolveLinkPosition(fields, fps, { startFrames, dropFrame: dropFrame ?? false }, lastFrameOf(video.duration, fps));
      if (!link) return stop(); // no link: the Viewer has nothing more to listen for
      if (link.disagreement !== null) warnOnce(linkDisagreement(fields, link));
      // With `preload="none"` the link is only read after Play was pressed: that press wins, and the video plays on
      // from the frame. Otherwise the pause comes first; on a paused video it cancels an autoplay not yet started.
      if (!userPlayed.current) {
        heldUntil.current = Infinity;
        video.pause();
      }
      pending.current = targetStep(pending.current, { type: 'request', frame: link.frame }).pending;
      seek(link.frame);
    };

    const onSeeked = () => {
      if (video.seeking) return; // a newer seek is running; its own `seeked` decides
      const asked = pending.current;
      if (asked) {
        const step = targetStep(asked, { type: 'seeked', frame: frameAt(), playing: !video.paused });
        pending.current = step.pending;
        if (step.action === 'seek') return seek(asked.frame);
        if (step.action === 'giveUp') warnOnce(`Frame ${asked.frame} was asked for and seeks kept ending on another frame; staying on frame ${frameAt()}.`);
      }
      // The frame is on screen (or was given up). A user who is already playing is held by nothing; otherwise the
      // hold runs out from here, and with it everything the Viewer does for a link.
      if (heldUntil.current === 0) return stop();
      if (heldUntil.current !== Infinity) return;
      heldUntil.current = performance.now() + LINK_SETTLE_MS;
      window.setTimeout(() => {
        heldUntil.current = 0;
        stop();
      }, LINK_SETTLE_MS);
    };
    const onPlay = () => {
      const verdict = linkPlayVerdict(performance.now(), pressedAt.current, heldUntil.current);
      if (verdict === 'pause') return video.pause();
      if (verdict !== 'user') return;
      // The user's play: the link lets go for good.
      userPlayed.current = true;
      heldUntil.current = 0;
      release();
      if (linkRead.current) stop();
    };
    const onPress = (event: Event) => {
      if (!event.isTrusted) return;
      pressedAt.current = performance.now();
      // A key, or a press on the player: the user has taken over, and the link's frame no longer pulls them back.
      if (event.type === 'keydown' || event.type === 'pointerdown') release();
    };

    for (const type of presses) document.addEventListener(type, onPress, true);
    container.addEventListener('pointerdown', onPress, true);
    video.addEventListener('play', onPlay);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('loadedmetadata', apply);
    video.addEventListener('durationchange', apply);
    apply();
    return stop;
  }, [enabled, container, media, linkRead]);
}
