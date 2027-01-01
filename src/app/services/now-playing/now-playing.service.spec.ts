import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { FakeTransport } from '../../../testing/fake-transport';
import { drainMicrotasks, withFakeTimers } from '../../../testing/flush';
import {
  azuracastStation,
  icestatsObjectStation,
  icestatsStation,
  icyPayload,
  noneStation,
  plainStation,
} from '../../../testing/icy';
import { NowPlayingService } from './now-playing.service';
import { NowPlaying } from './kinds';
import { NowPlayingTransport } from './transport';

const azuracastPayload = (artist: string, title: string) => ({
  now_playing: { song: { artist, title } },
});
const icestatsPayload = (entry: unknown) => ({
  icestats: { source: entry },
});

describe('NowPlayingService', () => {
  let service: NowPlayingService;
  let transport: FakeTransport;

  /** The readings the listener sees, collected as they are announced. */
  async function readings(): Promise<(NowPlaying | undefined)[]> {
    const seen: (NowPlaying | undefined)[] = [];
    const done = firstValueFrom(service.nowPlaying$).then(() => seen);
    service.nowPlaying$.subscribe((reading) => seen.push(reading));
    return done;
  }

  /** Run under fake timers and stop the service before real timers return. */
  const withStoppedFakeTimers = (body: () => Promise<void>) =>
    withFakeTimers(async () => {
      try {
        await body();
      } finally {
        service.stop();
      }
    });

  beforeEach(() => {
    transport = new FakeTransport();
    TestBed.configureTestingModule({
      providers: [{ provide: NowPlayingTransport, useValue: transport }],
    });
    service = TestBed.inject(NowPlayingService);
  });

  afterEach(() => {
    service.stop();
    vi.restoreAllMocks();
  });

  it('shows the Station descriptor at once, for every kind, before any payload arrives', async () => {
    await withStoppedFakeTimers(async () => {
      const fixtures = [
        plainStation(),
        icestatsStation(),
        icestatsObjectStation(),
        azuracastStation(),
        noneStation(),
      ];
      for (const station of fixtures) {
        const seen = await readings();
        if (station.metadataKind?.kind !== 'none') {
          transport.queue(transport.deferred().promise);
        }
        service.tune(station);
        expect(seen.at(-1)).toEqual({
          artist: station.metaData!.artist,
          title: station.metaData!.title,
        });
      }
    });
  });

  it('replaces the descriptor with a track, and a payload carrying no track changes nothing', async () => {
    await withStoppedFakeTimers(async () => {
      const station = icestatsStation();
      const seen = await readings();
      transport.queue(
        icestatsPayload([
          { yp_currently_playing: 'A Forest', artist: 'The Cure' },
        ]),
        icestatsPayload([{ yp_currently_playing: '', artist: 'The Cure' }]),
      );
      service.tune(station);
      await drainMicrotasks();
      expect(transport.sources.length).toBe(1);
      expect(seen.at(-1)).toEqual({ artist: 'The Cure', title: 'A Forest' });

      vi.advanceTimersByTime(15_000);
      await drainMicrotasks();
      expect(transport.sources.length).toBe(2);
      expect(seen.at(-1)).toEqual({ artist: 'The Cure', title: 'A Forest' });
    });
  });

  it('reads a payload the way its kind asks, and a Station naming no Kind gets icy once', async () => {
    await withStoppedFakeTimers(async () => {
      const plain = plainStation();
      const azuracast = azuracastStation();

      const seen = await readings();
      transport.queue(icyPayload('Artist One - Title One'));
      service.tune(plain);
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({
        artist: 'Artist One',
        title: 'Title One',
      });

      transport.queue(azuracastPayload('Artist Two', 'Title Two'));
      service.tune(azuracast);
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({
        artist: 'Artist Two',
        title: 'Title Two',
      });
    });
  });

  it('never fetches for a Station that polls none, and a malformed payload arrives as nothing', async () => {
    await withStoppedFakeTimers(async () => {
      const none = noneStation();
      const seen = await readings();

      service.tune(none);
      await drainMicrotasks();
      vi.advanceTimersByTime(60_000);
      await drainMicrotasks();
      expect(transport.sources).toEqual([]);
      expect(seen.at(-1)).toEqual({
        artist: none.metaData!.artist,
        title: none.metaData!.title,
      });

      const plain = plainStation();
      transport.queue('not an icy payload at all');
      service.tune(plain);
      await drainMicrotasks();
      expect(transport.sources.length).toBe(1);
      expect(seen.at(-1)).toEqual({
        artist: plain.metaData!.artist,
        title: plain.metaData!.title,
      });
    });
  });

  it('publishes undefined on stop, and a payload landing after the stop changes nothing', async () => {
    await withStoppedFakeTimers(async () => {
      const station = plainStation();
      const seen = await readings();
      transport.queue(icyPayload('Artist - Title'));
      service.tune(station);
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'Artist', title: 'Title' });

      const late = transport.deferred();
      transport.queue(late.promise);
      vi.advanceTimersByTime(15_000);
      await drainMicrotasks();
      expect(transport.sources.length).toBe(2);

      const cancelledBeforeStop = transport.cancelled;
      service.stop();
      expect(seen.at(-1)).toBeUndefined();
      expect(transport.cancelled).toBe(cancelledBeforeStop + 1);

      // The ICY path provably can call back after teardown: the payload lands,
      // and the reading the listener sees is still the stopped one, with no
      // poll timer re-armed by the stale loop.
      late.resolve(icyPayload('Late - Track'));
      await drainMicrotasks();
      expect(seen.at(-1)).toBeUndefined();
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it('the first attempt is immediate, the next one gap after the settle, and never two in flight', async () => {
    await withStoppedFakeTimers(async () => {
      const station = plainStation();
      const slow = transport.deferred();
      transport.queue(slow.promise, icyPayload('Second - Track'));
      service.tune(station);
      expect(transport.sources.length).toBe(1); // immediate, before any clock

      vi.advanceTimersByTime(60_000);
      await drainMicrotasks();
      expect(transport.sources.length).toBe(1); // a settled attempt starts the clock

      slow.resolve(icyPayload('First - Track'));
      await drainMicrotasks();
      vi.advanceTimersByTime(14_999);
      await drainMicrotasks();
      expect(transport.sources.length).toBe(1);

      vi.advanceTimersByTime(1);
      await drainMicrotasks();
      expect(transport.sources.length).toBe(2); // one gap later
    });
  });

  it('suspend keeps polling while freezing the reading; resume shows the entry matching the audio and follows crossings without a fetch', async () => {
    await withFakeTimers(async () => {
      const station = plainStation();
      const seen = await readings();
      transport.queue(icyPayload('One - Track'), icyPayload('Two - Track'));
      service.tune(station);
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });

      vi.advanceTimersByTime(10_000); // t=10
      const cancelledBeforePause = transport.cancelled;
      service.suspend();
      expect(transport.cancelled).toBe(cancelledBeforePause); // poll remains
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });

      vi.advanceTimersByTime(5_000); // t=15: a poll lands while paused
      await drainMicrotasks();
      expect(transport.sources.length).toBe(2);
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' }); // held

      vi.advanceTimersByTime(5_000); // t=20
      service.resume();
      expect(transport.sources.length).toBe(2); // resume fetched nothing
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });

      vi.advanceTimersByTime(4_999); // stream clock 14.999 < entry at 15
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });

      vi.advanceTimersByTime(1); // stream clock crosses the entry at 15
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'Two', title: 'Track' });
      expect(transport.sources.length).toBe(2); // publication, not a poll
    });
  });
  it('a slow attempt held across suspend keeps one request in flight and records its arrival without publishing', async () => {
    await withFakeTimers(async () => {
      const station = plainStation();
      const seen = await readings();
      const slow = transport.deferred();
      transport.queue(slow.promise);
      service.tune(station);
      expect(transport.sources.length).toBe(1);

      vi.advanceTimersByTime(10_000);
      service.suspend(); // while the first attempt is still unwinding
      vi.advanceTimersByTime(60_000);
      await drainMicrotasks();
      expect(transport.sources.length).toBe(1); // no second attempt stacked
      expect(seen.at(-1)).toEqual({
        artist: station.metaData!.artist,
        title: station.metaData!.title,
      });

      slow.resolve(icyPayload('One - Track'));
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({
        artist: station.metaData!.artist,
        title: station.metaData!.title,
      }); // recorded while paused, not published
      service.stop();
    });
  });

  it('suspending exactly when an entry becomes due publishes that entry before holding', async () => {
    await withFakeTimers(async () => {
      const station = plainStation();
      const seen = await readings();
      transport.queue(icyPayload('One - Track'), icyPayload('Two - Track'));
      service.tune(station);
      await drainMicrotasks(); // One@0

      vi.advanceTimersByTime(10_000);
      service.suspend();
      vi.advanceTimersByTime(5_000); // Two@15 lands while paused
      await drainMicrotasks();
      vi.advanceTimersByTime(5_000);
      service.resume(); // stream clock 10

      vi.advanceTimersByTime(4_999); // stream clock 14.999
      vi.setSystemTime(Date.now() + 1); // cross Two's entry without firing its timer
      service.suspend();
      expect(seen.at(-1)).toEqual({ artist: 'Two', title: 'Track' });
    });
  });

  it('multiple pauses accumulate the pause offset', async () => {
    await withFakeTimers(async () => {
      const station = plainStation();
      const seen = await readings();
      transport.queue(
        icyPayload('One - Track'),
        icyPayload('Two - Track'),
        icyPayload('Three - Track'),
        icyPayload('After - Track'),
      );
      service.tune(station);
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });

      vi.advanceTimersByTime(5_000); // t=5
      service.suspend();
      vi.advanceTimersByTime(10_000); // t=15: poll Two at live 15, paused
      await drainMicrotasks();
      vi.advanceTimersByTime(5_000); // t=20
      service.resume(); // stream clock 5, first pause was 15s

      vi.advanceTimersByTime(5_000); // t=25: stream clock 10
      service.suspend();
      vi.advanceTimersByTime(19_000); // t=44: second pause 19s, total 34s
      service.resume(); // stream clock 10, so Two at 15 is still 5s away

      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });
      vi.advanceTimersByTime(4_999); // t=48.999, poll at 45 left a future entry
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });

      vi.advanceTimersByTime(1); // t=49: stream clock crosses Two at 15
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'Two', title: 'Track' });
    });
  });

  it('a tune that starts while paused tracks internally and resumes to the entry matching its audio position', async () => {
    await withFakeTimers(async () => {
      const station = plainStation();
      const seen = await readings();
      transport.queue(
        icyPayload('One - Track'),
        icyPayload('Two - Track'),
        icyPayload('Three - Track'),
      );
      service.tune(station);
      service.suspend(); // audio is paused at the start of the tune
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({
        artist: station.metaData!.artist,
        title: station.metaData!.title,
      }); // an entry arriving while paused does not publish

      vi.advanceTimersByTime(15_000); // t=15: poll Two while paused
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({
        artist: station.metaData!.artist,
        title: station.metaData!.title,
      });

      service.resume(); // stream clock is 0: One at 0 is immediately due
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });

      vi.advanceTimersByTime(14_999);
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });

      vi.advanceTimersByTime(1); // stream clock crosses Two at 15
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'Two', title: 'Track' });
    });
  });

  it('resume unfreezes only a paused tune: a running chain and an untuned service are left alone', async () => {
    await withFakeTimers(async () => {
      // Nothing tuned: the gate's resume on a playing state adds no attempt.
      service.resume();
      expect(transport.sources).toEqual([]);

      // The common gesture: the hook tunes, then the state lands on playing.
      // The tune's own immediate attempt is the fresh tick; resume adds none.
      const station = plainStation();
      transport.queue(icyPayload('Artist - Title'));
      service.tune(station);
      await drainMicrotasks();

      service.resume();
      expect(transport.sources.length).toBe(1);
    });
  });

  it('a tune that follows a suspension runs on its own: the playing state that lands after adds nothing', async () => {
    await withFakeTimers(async () => {
      const station = plainStation();
      const seen = await readings();
      transport.queue(icyPayload('First - Track'));
      service.tune(station);
      await drainMicrotasks();

      service.suspend();
      transport.queue(icyPayload('Second - Track'));
      service.tune(station); // the skip re-tunes
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'Second', title: 'Track' });

      service.resume(); // the playing state the skip produced
      expect(transport.sources.length).toBe(2); // the re-tune's attempt, not a third
    });
  });
  it('a run of failures logs its literal line once, a success re-arms the log, and no failure publishes', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await withFakeTimers(async () => {
      const station = plainStation();
      const seen = await readings();
      transport.queue(
        icyPayload('Artist - Title'),
        undefined,
        undefined,
        icyPayload('Back - Track'),
        undefined,
      );
      service.tune(station);
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'Artist', title: 'Title' });

      vi.advanceTimersByTime(15_000);
      await drainMicrotasks(); // first failure: logged once, nothing published
      expect(warn).toHaveBeenCalledWith(
        'Now Playing: attempt for ' +
          station.metaData!.artist +
          ' failed; holding the last track until one succeeds.',
      );
      expect(seen.at(-1)).toEqual({ artist: 'Artist', title: 'Title' });

      vi.advanceTimersByTime(15_000);
      await drainMicrotasks(); // second failure: still one line for the run
      expect(warn).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(15_000);
      await drainMicrotasks(); // a success re-arms the log
      expect(seen.at(-1)).toEqual({ artist: 'Back', title: 'Track' });

      vi.advanceTimersByTime(15_000);
      await drainMicrotasks(); // a fresh run of failures: logged once again
      expect(warn).toHaveBeenCalledTimes(2);
    });
  });

  it('tune and stop discard the old timeline and reset the Stream clock', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await withFakeTimers(async () => {
      const station = plainStation();
      const seen = await readings();
      transport.queue(icyPayload('One - Track'), icyPayload('Two - Track'));
      service.tune(station);
      await drainMicrotasks(); // t=0: One@0
      vi.advanceTimersByTime(10_000);
      service.suspend();
      vi.advanceTimersByTime(5_000); // t=15: Two@15 lands while paused
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });

      service.stop();
      expect(seen.at(-1)).toBeUndefined();
      vi.advanceTimersByTime(5_000); // t=20: the stopped tune has no due entry
      await drainMicrotasks();
      expect(seen.at(-1)).toBeUndefined();

      transport.queue(icyPayload('Fresh - Track'), undefined);
      service.tune(station);
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'Fresh', title: 'Track' });

      // At new live 15 the old Two@15 would be due if the timeline survived.
      vi.advanceTimersByTime(15_000);
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'Fresh', title: 'Track' });
    });
  });
  it('a direct re-tune resets the Stream clock and discards future timeline entries', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await withFakeTimers(async () => {
      const station = plainStation();
      const seen = await readings();
      transport.queue(icyPayload('One - Track'), icyPayload('Old - Track'));
      service.tune(station);
      await drainMicrotasks(); // One@0
      vi.advanceTimersByTime(10_000);
      service.suspend();
      vi.advanceTimersByTime(5_000); // t=15: Old@15 lands while paused
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'One', title: 'Track' });

      vi.advanceTimersByTime(5_000); // t=20
      transport.queue(icyPayload('Fresh - Track'), undefined);
      service.tune(station); // no stop between tunes
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'Fresh', title: 'Track' });

      // At new live 15 (t=35) the old Old@15 would be due if the timeline
      // survived; the poll returns nothing, so only a leak could change it.
      vi.advanceTimersByTime(15_000);
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'Fresh', title: 'Track' });
    });
  });

  it('a re-tune tears the previous tracking down itself and always restarts', async () => {
    await withStoppedFakeTimers(async () => {
      const plain = plainStation();
      const seen = await readings();
      transport.queue(icyPayload('First - Track'));
      service.tune(plain);
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'First', title: 'Track' });

      // No stop, just tune again: the new attempt answers.
      const cancelledBeforeRetune = transport.cancelled;
      transport.queue(icyPayload('Second - Track'));
      service.tune(plain);
      await drainMicrotasks();
      expect(transport.cancelled).toBe(cancelledBeforeRetune + 1);
      expect(seen.at(-1)).toEqual({ artist: 'Second', title: 'Track' });
    });
  });

  it('a late payload from a previous tune is ignored after a re-tune', async () => {
    await withStoppedFakeTimers(async () => {
      const station = plainStation();
      const seen = await readings();
      const late = transport.deferred();
      transport.queue(late.promise);
      service.tune(station); // first tune's attempt stalls
      transport.queue(icyPayload('Fresh - Track'));
      service.tune(station); // re-tune before the old payload lands
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'Fresh', title: 'Track' });

      late.resolve(icyPayload('Stale - Track'));
      await drainMicrotasks();
      expect(seen.at(-1)).toEqual({ artist: 'Fresh', title: 'Track' });
    });
  });
});
