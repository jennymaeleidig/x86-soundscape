import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import Stations, { Station } from '../../data/stations';
import { DrivenSource } from '../../../testing/driven-source';
import { FakeTransport } from '../../../testing/fake-transport';
import { drainMicrotasks, withFakeTimers } from '../../../testing/flush';
import { icyPayload, plainStation } from '../../../testing/icy';
import { NowPlayingService } from '../now-playing/now-playing.service';
import { NowPlayingTransport } from '../now-playing/transport';
import { NowPlaying } from '../now-playing/kinds';
import { PlaybackState, playbackState$ } from './playback-state';
import {
  EngineTrack,
  TuneGate,
  TrackChangeSource,
  wireTuneGate,
} from './tune-gate';

/** A track as the engine's hook carries it: enough for the wiring to match. */
const engineTrack = (station: Station): EngineTrack => ({ url: station.url });

/**
 * The engine double: the spec plays the track-change events the store's
 * subscriber would be told about.
 */
class DrivenEngine implements TrackChangeSource {
  change: (track: EngineTrack | null) => void = () => {};

  onTrackDidChange(cb: (track: EngineTrack | null) => void): () => void {
    this.change = cb;
    return () => {
      this.change = () => {};
    };
  }
}

/** The tune double: what the player called, in order, on which Station. */
class RecordingTune implements TuneGate {
  calls: string[] = [];
  tuned: Station[] = [];

  tune(station: Station): void {
    this.calls.push('tune');
    this.tuned.push(station);
  }

  stop(): void {
    this.calls.push('stop');
  }

  suspend(): void {
    this.calls.push('suspend');
  }

  resume(): void {
    this.calls.push('resume');
  }
}

describe('the player drives Now Playing', () => {
  it('a track change tunes the Station it carries', () => {
    const engine = new DrivenEngine();
    const tune = new RecordingTune();
    wireTuneGate(engine, new Subject<PlaybackState>(), Stations.stations, tune);

    const expected = Stations.stations[2];
    engine.change(engineTrack(expected));
    expect(tune.calls).toEqual(['tune']);
    expect(tune.tuned[0]).toBe(expected);
  });

  it("the hook's no track decides nothing: a pause and a stop fire it alike, so neither stops the tune here", () => {
    const engine = new DrivenEngine();
    const tune = new RecordingTune();
    wireTuneGate(engine, new Subject<PlaybackState>(), Stations.stations, tune);

    engine.change(null);
    expect(tune.calls).toEqual([]);
  });

  it('a playing track that is no Station is nothing to tune: the tune is released', () => {
    const engine = new DrivenEngine();
    const tune = new RecordingTune();
    wireTuneGate(engine, new Subject<PlaybackState>(), Stations.stations, tune);

    engine.change({ url: 'https://example.com/not-a-station.mp3' });
    expect(tune.calls).toEqual(['stop']);
  });

  it('the state gates the tune: playing resumes it, pausing suspends it, none stops it', () => {
    const engine = new DrivenEngine();
    const tune = new RecordingTune();
    const states = new Subject<PlaybackState>();
    wireTuneGate(engine, states, Stations.stations, tune);

    states.next('playing');
    states.next('paused');
    states.next('none');
    expect(tune.calls).toEqual(['resume', 'suspend', 'stop']);
  });
});

/**
 * The wiring against the real player's state and the real tune: the ticket's
 * sentences, driven the way the engine performs them.
 */
describe('the tune follows the player, end to end', () => {
  let service: NowPlayingService;
  let transport: FakeTransport;
  let source: DrivenSource;
  let engine: DrivenEngine;
  let seen: (NowPlaying | undefined)[];

  beforeEach(() => {
    transport = new FakeTransport();
    TestBed.configureTestingModule({
      providers: [{ provide: NowPlayingTransport, useValue: transport }],
    });
    service = TestBed.inject(NowPlayingService);

    source = new DrivenSource();
    engine = new DrivenEngine();
    seen = [];
    service.nowPlaying$.subscribe((reading) => seen.push(reading));
    wireTuneGate(
      engine,
      playbackState$(source, 60_000),
      Stations.stations,
      service,
    );
  });

  /** Fire the coalesced read, then let whatever it started settle. */
  const settle = async () => {
    vi.advanceTimersByTime(0);
    await drainMicrotasks();
  };

  /** The station a transport attempt was for. */
  const attemptsFor = (station: Station) =>
    transport.sources.filter(
      (s) => s.via === 'library' && s.url === station.url,
    ).length;

  it('pausing freezes the reading while polls keep tracking; resume matches the audio and follows delayed crossings', async () => {
    await withFakeTimers(async () => {
      const station = plainStation();

      // t=0: skipping to the Station starts it playing.
      transport.queue(icyPayload('One - Track'));
      engine.change(engineTrack(station));
      source.now = 'PLAYING';
      source.notify();
      await settle();
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });
      expect(attemptsFor(station)).toBe(1);

      // t=10: the listener pauses. The reading stands, but polling continues.
      vi.advanceTimersByTime(10_000);
      source.now = 'PAUSED';
      source.notify();
      await settle();
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });

      // t=15: Two airs and the hidden poll records it; the bar stays One.
      transport.queue(icyPayload('Two - Track'));
      vi.advanceTimersByTime(5_000);
      await drainMicrotasks();
      expect(attemptsFor(station)).toBe(2);
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });

      // t=20: resume. Audio is still at Stream clock 10, before Two's entry
      // at 15; resume adds no fetch and the bar stays One.
      vi.advanceTimersByTime(5_000);
      source.now = 'PLAYING';
      source.notify();
      await settle();
      expect(attemptsFor(station)).toBe(2);
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });

      // t=25: the delayed audio crosses Two's entry at 15.
      vi.advanceTimersByTime(5_000);
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'Two', title: 'Track' });
      expect(attemptsFor(station)).toBe(2);

      // t=30: Three airs (live 30) while audio is only at Stream clock 20.
      transport.queue(icyPayload('Three - Track'));
      vi.advanceTimersByTime(5_000);
      await drainMicrotasks();
      expect(attemptsFor(station)).toBe(3);
      expect(seen.at(-1)).toEqual({ artist: 'Two', title: 'Track' });

      // t=40: the audio reaches Stream clock 30 and crosses Three.
      vi.advanceTimersByTime(10_000);
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'Three', title: 'Track' });
    });
  });

  it('stopping, closing the player and the stream ending each release the tune and clear the bar', async () => {
    await withFakeTimers(async () => {
      const station = plainStation();

      // Skin Stop: the hook fires no track (it cannot tell a pause from a
      // stop), the state reaches none, and none stops the tune.
      transport.queue(icyPayload('Artist - Title'));
      engine.change(engineTrack(station));
      source.now = 'PLAYING';
      source.notify();
      await settle();
      source.now = 'STOPPED';
      source.notify();
      await settle();
      expect(seen.at(-1)).toBeUndefined();
      expect(transport.cancelled).toBeGreaterThan(0);

      // Closing the player: CLOSED reads none, the tune is released, and the
      // closed player performs no polling however long the clock runs.
      transport.queue(icyPayload('Artist - Title'));
      engine.change(engineTrack(station));
      source.now = 'PLAYING';
      source.notify();
      await settle();
      source.now = 'CLOSED';
      source.notify();
      await settle();
      expect(seen.at(-1)).toBeUndefined();
      vi.advanceTimersByTime(120_000);
      await drainMicrotasks();
      expect(attemptsFor(station)).toBe(2); // only the two play gestures fetched

      // The stream ending: ENDED reads none, same release.
      transport.queue(icyPayload('Artist - Title'));
      engine.change(engineTrack(station));
      source.now = 'PLAYING';
      source.notify();
      await settle();
      source.now = 'ENDED';
      source.notify();
      await settle();
      expect(seen.at(-1)).toBeUndefined();
    });
  });

  it('a tune that begins while the player is already paused still tracks internally and later matches the audio', async () => {
    await withFakeTimers(async () => {
      const station = plainStation();

      // The player is already paused before the tune starts.
      source.now = 'PAUSED';
      source.notify();
      await settle();

      transport.queue(icyPayload('One - Track'));
      engine.change(engineTrack(station));
      await settle();
      expect(seen.at(-1)).toEqual({
        artist: station.metaData!.artist,
        title: station.metaData!.title,
      }); // the station descriptor stands while paused

      // A poll lands at t=15 while paused: the internal timeline records it.
      transport.queue(icyPayload('Two - Track'));
      vi.advanceTimersByTime(15_000);
      await drainMicrotasks();
      expect(attemptsFor(station)).toBe(2);
      expect(seen.at(-1)).toEqual({
        artist: station.metaData!.artist,
        title: station.metaData!.title,
      });

      // Playing again resumes audio at Stream clock 0: One at 0 is due now.
      source.now = 'PLAYING';
      source.notify();
      await settle();
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });
      expect(attemptsFor(station)).toBe(2); // resume added no fetch

      // At t=30 the stream clock reaches Two's entry at 15.
      transport.queue(icyPayload('Three - Track'));
      vi.advanceTimersByTime(15_000);
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'Two', title: 'Track' });
    });
  });

  it('Next and Previous while paused tune the new Station and play it, and the gate adds no duplicate attempt', async () => {
    await withFakeTimers(async () => {
      const first = plainStation();
      const second = Stations.stations.find(
        (candidate) => candidate !== first,
      )!;

      transport.queue(icyPayload('First - Track'));
      engine.change(engineTrack(first));
      source.now = 'PLAYING';
      source.notify();
      await settle();
      source.now = 'PAUSED';
      source.notify();
      await settle();
      expect(seen.at(-1)).toEqual({ artist: 'First', title: 'Track' });

      // Skip while paused: the engine starts the new track, so the hook fires
      // with it and the state reaches playing — tune, not a stopped tune.
      transport.queue(icyPayload('Second - Track'));
      engine.change(engineTrack(second));
      source.now = 'PLAYING';
      source.notify();
      await settle();
      expect(seen.at(-1)).toEqual({ artist: 'Second', title: 'Track' });
      expect(attemptsFor(second)).toBe(1); // the tune's own attempt; resume added none
    });
  });

  it('skipping mid-tune to another Station starts a fresh clock and timeline, so old entries never surface', async () => {
    await withFakeTimers(async () => {
      const first = plainStation();
      const second = Stations.stations.find(
        (candidate) => candidate !== first,
      )!;

      transport.queue(icyPayload('One - Track'));
      engine.change(engineTrack(first));
      source.now = 'PLAYING';
      source.notify();
      await settle();
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });

      // t=10 pause; t=15 another reading airs while the audio is paused.
      vi.advanceTimersByTime(10_000);
      source.now = 'PAUSED';
      source.notify();
      await settle();
      transport.queue(icyPayload('Old - Track'));
      vi.advanceTimersByTime(5_000);
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });

      // t=20 skip to the second Station while paused: engine starts playing.
      vi.advanceTimersByTime(5_000);
      transport.queue(icyPayload('Fresh - Track'));
      engine.change(engineTrack(second));
      source.now = 'PLAYING';
      source.notify();
      await settle();
      expect(seen.at(-1)).toEqual({ artist: 'Fresh', title: 'Track' });

      // At new live 15 (t=35) the old Old@15 would be due if the timeline
      // survived; the poll has no track, so only a leak could change it.
      transport.queue('not an icy payload');
      vi.advanceTimersByTime(15_000);
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'Fresh', title: 'Track' });
    });
  });
});
