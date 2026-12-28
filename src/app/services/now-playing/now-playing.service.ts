import { Injectable, inject } from '@angular/core';
import type { Station } from '../../data/stations';
import { BehaviorSubject, Observable } from 'rxjs';
import { NowPlaying, ResolvedKind, resolveKind } from './kinds';
import { NowPlayingTransport } from './transport';

/** How long the module rests between attempts; the transport owns no cadence. */
const POLL_INTERVAL_MS = 15_000;

/** What one run of the chain tracks: the Station and its resolved kind. */
interface Run {
  station: Station;
  kind: ResolvedKind;
}

/** One live Now Playing change placed on the Stream clock's live timeline. */
interface TimelineEntry {
  at: number;
  reading: NowPlaying;
}

/**
 * Now Playing: one module owns the whole path — the tuning, the per-kind read
 * of a payload, the Stream clock, the Metadata timeline, the announcement and
 * the poll chain. Its interface is `tune`, `stop`, `suspend`, `resume` and
 * `nowPlaying$`; nothing outside it ever sees a raw payload.
 *
 * `undefined` means *nothing is tuned*; the Station descriptor means *tuned,
 * no track*. A tuned run observes its Station for the whole tune, playing or
 * paused, and places each track it hears on a timeline at the live stream
 * position where it aired. The published reading is the latest timeline entry
 * at or before the audio's Stream clock position, or the descriptor before any
 * entry is due. A payload that lands after its tune ended changes nothing (the
 * generation rule).
 */
@Injectable({ providedIn: 'root' })
export class NowPlayingService {
  private readonly transport = inject(NowPlayingTransport);
  private readonly current = new BehaviorSubject<NowPlaying | undefined>(
    undefined,
  );
  readonly nowPlaying$: Observable<NowPlaying | undefined> =
    this.current.asObservable();

  /** Bumped on every tune and stop; stale payloads and timers drop. */
  private generation = 0;
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private publicationTimer: ReturnType<typeof setTimeout> | undefined;
  private wake: (() => void) | undefined;
  /** What the live chain tracks; `undefined` means nothing polls. */
  private run: Run | undefined;
  /** The Station's descriptor, published until a timeline entry is due. */
  private descriptor: NowPlaying | undefined;
  /** The tune's time-ordered record of Now Playing changes, in live ms. */
  private timeline: TimelineEntry[] = [];
  /** Wall time at tune, when the Stream clock and live position both start. */
  private startedAt = 0;
  /** Wall time the Stream clock froze, or `undefined` while it advances. */
  private pausedSince: number | undefined;
  /** Total paused duration for this tune; the live/Stream clock difference. */
  private accumulatedPaused = 0;
  /** Whether the current run's attempts have been failing, for the one log. */
  private failing = false;

  /** Tears any previous tracking down itself, and always restarts. */
  tune(station: Station): void {
    this.teardown();
    this.run = undefined;
    this.timeline = [];
    this.startedAt = Date.now();
    this.pausedSince = undefined;
    this.accumulatedPaused = 0;
    const generation = ++this.generation;
    // Published immediately, for every kind: the descriptor is the reading
    // until a payload yields a track.
    const descriptor = descriptorOf(station);
    this.descriptor = descriptor;
    this.current.next(descriptor);
    const kind = resolveKind(station);
    if (!kind) {
      // 'none' means never polls: descriptor forever, no request.
      return;
    }
    this.run = { station, kind };
    this.failing = false;
    void this.track(generation, station, kind);
  }

  stop(): void {
    this.teardown();
    ++this.generation;
    this.run = undefined;
    this.descriptor = undefined;
    this.timeline = [];
    this.pausedSince = undefined;
    this.accumulatedPaused = 0;
    this.current.next(undefined);
  }

  /**
   * Freezes the Stream clock and holds the published reading. Polling keeps
   * running internally so the timeline records what aired during the pause;
   * the published output does not move until resume.
   */
  suspend(): void {
    if (!this.run || this.pausedSince !== undefined) {
      return;
    }
    this.pausedSince = Date.now();
    this.clearPublicationTimer();
  }

  /**
   * Unfreezes the Stream clock, immediately publishes the entry matching the
   * audio's frozen position, and follows later entries as the clock crosses
   * them. It neither restarts nor adds to the poll chain: an already running
   * tune is left alone, and an untuned service stays quiet.
   */
  resume(): void {
    if (!this.run || this.pausedSince === undefined) {
      return;
    }
    const now = Date.now();
    this.accumulatedPaused += now - this.pausedSince;
    this.pausedSince = undefined;
    this.syncPublication(this.generation);
  }

  /** Releases the poll chain, timers and socket; leaves run/timeline alone. */
  private teardown(): void {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = undefined;
    }
    this.clearPublicationTimer();
    // The waiting chain wakes, sees its generation is stale, and ends.
    this.wake?.();
    this.wake = undefined;
    this.transport.cancel();
  }

  private clearPublicationTimer(): void {
    if (this.publicationTimer) {
      clearTimeout(this.publicationTimer);
      this.publicationTimer = undefined;
    }
  }

  /** Wall time since tune; advances regardless of Playback state. */
  private livePosition(now: number): number {
    return now - this.startedAt;
  }

  /** The audio's position in the stream: live position less paused offset. */
  private streamPosition(now: number): number {
    const at = this.pausedSince ?? now;
    return at - this.startedAt - this.accumulatedPaused;
  }

  /**
   * The cadence is a chain — attempt, settle, wait the interval, attempt — so
   * two requests are never in flight, playing or paused. Every step after an
   * await re-checks the generation: what the timeline records can never be
   * about a Station the listener is no longer tuned to.
   */
  private async track(
    generation: number,
    station: Station,
    kind: ResolvedKind,
  ): Promise<void> {
    while (generation === this.generation) {
      const raw = await this.transport.fetch(kind.source);
      if (generation !== this.generation) {
        return;
      }
      // A failure is one shape and not a value: a rejection, a deadline
      // expiry or an empty read all arrive as `undefined`, and none of them
      // publishes — the last known reading stands. A payload that did arrive
      // counts as a success and re-arms the log, even if it carries no track.
      if (raw !== undefined) {
        this.failing = false;
        const track = this.read(raw, station, kind);
        if (track) {
          this.record(generation, track);
        }
      } else if (!this.failing) {
        this.failing = true;
        // pi-lens-ignore: no-console-except-error — no logger exists; a failing Station is a real warning.
        console.warn(failureLine(station));
      }
      await this.rest();
    }
  }

  /**
   * Places a track on the timeline at the live position where the response
   * arrived. A poll repeating the same reading adds no entry; a new entry
   * while paused waits on the timeline until the audio reaches it.
   */
  private record(generation: number, reading: NowPlaying): void {
    const last = this.timeline.at(-1);
    if (last && sameReading(last.reading, reading)) {
      return;
    }
    this.timeline.push({
      at: this.livePosition(Date.now()),
      reading,
    });
    if (this.pausedSince === undefined) {
      this.syncPublication(generation);
    }
  }

  /**
   * Publishes the entry matching the current Stream clock position, then arms
   * the timer for the next entry the advancing clock has yet to reach. While
   * paused nothing publishes and no publication timer is armed.
   */
  private syncPublication(generation: number): void {
    if (
      generation !== this.generation ||
      this.pausedSince !== undefined ||
      !this.descriptor
    ) {
      return;
    }
    const now = Date.now();
    const clock = this.streamPosition(now);
    let selected = this.descriptor;
    for (const entry of this.timeline) {
      if (entry.at <= clock) {
        selected = entry.reading;
      } else {
        break;
      }
    }
    if (!sameReading(this.current.value, selected)) {
      this.current.next(selected);
    }
    this.armNextPublication(generation, clock);
  }

  /** Arms one timer for the earliest timeline entry still ahead of the clock. */
  private armNextPublication(generation: number, clock: number): void {
    const next = this.timeline.find((entry) => entry.at > clock);
    if (!next) {
      return;
    }
    this.clearPublicationTimer();
    const timer = setTimeout(
      () => {
        if (this.publicationTimer === timer) {
          this.publicationTimer = undefined;
        }
        if (generation !== this.generation || this.pausedSince !== undefined) {
          return;
        }
        this.syncPublication(generation);
      },
      Math.max(0, next.at - clock),
    );
    this.publicationTimer = timer;
  }

  /** Wait the interval; teardown wakes the chain, which then ends. */
  private rest(): Promise<void> {
    return new Promise((resolve) => {
      this.wake = resolve;
      this.pollTimer = setTimeout(() => {
        this.wake = undefined;
        resolve();
      }, POLL_INTERVAL_MS);
    });
  }

  /**
   * The adapter never throws, but a malformed payload is `undefined`, which is
   * already the nothing-arrived value; an artist the payload did not carry
   * comes from the Station descriptor.
   */
  private read(
    raw: unknown,
    station: Station,
    kind: ResolvedKind,
  ): NowPlaying | undefined {
    try {
      const track = kind.read(raw);
      if (!track) {
        return undefined;
      }
      return {
        artist: track.artist || station.metaData?.artist || '',
        title: track.title,
      };
    } catch {
      return undefined;
    }
  }
}

/** Whether two readings show the same artist and title. */
function sameReading(
  a: NowPlaying | undefined,
  b: NowPlaying | undefined,
): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return a.artist === b.artist && a.title === b.title;
}

/** The Station's display name: its descriptor's artist, else its URL. */
function stationName(station: Station): string {
  return station.metaData?.artist || station.url;
}

function descriptorOf(station: Station): NowPlaying {
  return {
    artist: station.metaData?.artist ?? '',
    title: station.metaData?.title ?? '',
  };
}

/**
 * The run's first failure logs once, then the chain stays silent until a
 * success re-arms the log — a dead Station over an eight-hour session is
 * thousands of lines otherwise. The error shape the module receives is a
 * bare `undefined` (every rejection and deadline collapses to it), so the
 * line names the Station and the holding, not an error it was never given.
 */
function failureLine(station: Station): string {
  return `Now Playing: attempt for ${stationName(station)} failed; holding the last track until one succeeds.`;
}
