import { Subscription } from 'rxjs';
import { drainMicrotasks, flush, withFakeTimers } from '../../../testing/flush';
import { DrivenSource } from '../../../testing/driven-source';
import {
  EnginePlaybackStatus,
  PlaybackState,
  playbackState$,
} from './playback-state';

const FIVE_STATUSES: EnginePlaybackStatus[] = [
  'PLAYING',
  'PAUSED',
  'STOPPED',
  'ENDED',
  'CLOSED',
];

describe('playbackState$', () => {
  const subscriptions: Subscription[] = [];

  const track = (subscription: Subscription): Subscription => {
    subscriptions.push(subscription);
    return subscription;
  };

  afterEach(() => {
    while (subscriptions.length > 0) {
      subscriptions.pop()!.unsubscribe();
    }
    vi.restoreAllMocks();
  });

  it("maps the engine's five statuses onto three values and holds the tuned invariant", async () => {
    const source = new DrivenSource();
    const seen: PlaybackState[] = [];
    track(playbackState$(source).subscribe((s) => seen.push(s)));
    await flush();

    for (const status of FIVE_STATUSES) {
      source.now = status;
      source.notify();
      await flush();
      const tuned = seen.at(-1) !== 'none';
      expect(tuned).toBe(status === 'PLAYING' || status === 'PAUSED');
    }
    // The literal pins the mapping for all five; ENDED and CLOSED dedupe
    // against the 'none' STOPPED already published.
    expect(seen).toEqual(['none', 'playing', 'paused', 'none']);
  });

  it('coalesces one tune gesture — reopen through set-tracks through play — to a single change', async () => {
    const source = new DrivenSource();
    const seen: PlaybackState[] = [];
    track(playbackState$(source).subscribe((s) => seen.push(s)));
    await flush();
    expect(seen).toEqual(['none']);

    // The gesture, synchronously, the way the engine performs it: reopen
    // reports stopped, the tracks are set, play starts the stream — and the
    // store notifies through all of it before a microtask runs.
    source.now = 'STOPPED';
    source.notify(); // reopen
    source.notify(); // setTracksToPlay
    source.now = 'PLAYING';
    source.notify(); // play
    await flush();

    expect(seen).toEqual(['none', 'playing']);
  });

  it("observes paused → stopped, the transition the engine's hooks cannot see", async () => {
    const source = new DrivenSource();
    const seen: PlaybackState[] = [];
    track(playbackState$(source).subscribe((s) => seen.push(s)));
    await flush();

    source.now = 'PAUSED';
    source.notify();
    await flush();
    source.now = 'STOPPED';
    source.notify();
    await flush();

    expect(seen).toEqual(['none', 'paused', 'none']);
  });

  it('dedupes by value: a notification that reads no change publishes nothing', async () => {
    const source = new DrivenSource();
    const seen: PlaybackState[] = [];
    track(playbackState$(source).subscribe((s) => seen.push(s)));
    await flush();

    source.now = 'STOPPED';
    source.notify();
    source.notify();
    await flush();

    expect(seen).toEqual(['none']);
  });

  it('gives a late subscriber the current value, over one shared publisher', async () => {
    const source = new DrivenSource();
    const state$ = playbackState$(source); // one publisher, held by the player
    const first: PlaybackState[] = [];
    const a = track(state$.subscribe((s) => first.push(s)));
    await flush();

    source.now = 'PAUSED';
    source.notify();
    await flush();

    const second: PlaybackState[] = [];
    expect(source.subscribers).toBe(1); // one store subscription, every reader
    const b = track(state$.subscribe((s) => second.push(s)));
    await flush();
    expect(first).toEqual(['none', 'paused']);
    expect(second).toEqual(['paused']);
    expect(source.subscribers).toBe(1); // still one, not one per reader

    a.unsubscribe();
    b.unsubscribe();
    expect(source.subscribers).toBe(0); // the publisher lives while readers listen
  });

  it('falls back to a short status poll when the store never notifies and clears the interval on unsubscribe', async () => {
    await withFakeTimers(async () => {
      const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
      const source = new DrivenSource();
      const statusSpy = vi.spyOn(source, 'status');
      const seen: PlaybackState[] = [];
      const subscription = track(
        playbackState$(source, 50).subscribe((s) => seen.push(s)),
      );
      try {
        expect(seen).toEqual(['none']);
        expect(statusSpy).toHaveBeenCalledTimes(1);

        source.now = 'PLAYING'; // no notify: only the poll can see it
        vi.advanceTimersByTime(49);
        await drainMicrotasks();
        expect(seen).toEqual(['none']);

        vi.advanceTimersByTime(1);
        vi.advanceTimersByTime(0);
        await drainMicrotasks();
        expect(seen).toEqual(['none', 'playing']);
        expect(statusSpy).toHaveBeenCalledTimes(2);
      } finally {
        subscription.unsubscribe();
      }

      expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);

      const readsAtUnsubscribe = statusSpy.mock.calls.length;
      source.now = 'PAUSED';
      vi.advanceTimersByTime(500);
      await drainMicrotasks();
      expect(statusSpy).toHaveBeenCalledTimes(readsAtUnsubscribe);
      expect(seen).toEqual(['none', 'playing']);
    });
  });
});
