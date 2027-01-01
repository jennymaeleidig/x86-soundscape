import { Inject, Injectable, OnDestroy } from '@angular/core';
import Stations, { stationBySlug, type Station } from '../../data/stations';
import { NowPlayingService } from '../now-playing/now-playing.service';
import { StationLinkService } from '../station-link/station-link.service';
import { MEDIA_SESSION, wireMediaSession } from './media-session';
import { playbackState$, toState } from './playback-state';
import type { PlaybackState } from './playback-state';
import { wireTuneGate } from './tune-gate';
import type { MediaSessionSurface } from './media-session';
import type { Engine } from './engine';
import {
  validateWinampLayout,
  validateWinampPositionMap,
  validateWinampWindowId,
} from './layout';
import type {
  WinampLayout,
  WinampPositionMap,
  WinampWindowId,
  WinampWindowsState,
} from './layout';
import { WebampAdapter } from './webamp-adapter';

export { WEBAMP_ENGINE_LOADER } from './engine';

export interface WinampStateSnapshot {
  playbackState: PlaybackState;
  currentStation: Station | null;
  selectedStation: Station | null;
  playlistScrollPosition: number;
  winampWindows: WinampWindowsState;
}

function plainStation(station: Station | undefined): Station | null {
  if (!station) return null;
  return {
    ...station,
    ...(station.metaData ? { metaData: { ...station.metaData } } : {}),
  };
}

@Injectable({
  providedIn: 'root',
})
export class WinampService implements OnDestroy {
  /**
   * The cache over the engine's own authority on whether audio runs. The
   * store is the single funnel for every real status change — the element's
   * own events included, which the public hooks cannot see (a skin's Stop
   * button lands there as paused → stopped) — so the engine's store
   * subscription is this one line, with the short status poll inside
   * `playbackState$` as the fallback if it ever moves.
   */
  readonly playbackState$ = playbackState$({
    status: () => this.adapter.playerMediaStatus(),
    subscribe: (onChange) => this.adapter.subscribe(onChange),
  });

  /**
   * The union of the player's open windows, read from the engine's public
   * typed store field and republished whenever its state changes. The mount
   * node consumes this as a minimum, so the rectangle the engine's drag clamps
   * against is never smaller than the group it confines — the one condition
   * the clamp's arithmetic needs to write a legal coordinate.
   */
  readonly groupSize$ = this.adapter.groupSize$();

  /**
   * The player drives Now Playing: a track change tunes the Station it
   * carries, and the playback state gates the tune. Playing resumes the
   * Stream clock, pausing freezes it with the reading standing while polling
   * continues for the timeline, and none (stop, close, the stream's end)
   * stops the tune and clears the bar. The hook's "no track" fires for a
   * pause and a stop alike, so it decides nothing here.
   *
   * This is the wiring's release handle: it unsubscribes the playback state
   * and the engine's track-change hook together. Kept, not dropped — what
   * the service owns, it can take back. Wired once the async engine resolves.
   */
  private unsubTuneGate: { unsubscribe(): void } | undefined;
  /** The Media Session adapter's handle, kept like its sibling above. */
  private unsubMediaSession: { unsubscribe(): void };

  /**
   * Whether a Station has ever been tuned by a real gesture. The fact lives
   * here — the player, where the playback state it gates is owned — and is
   * recorded by the tune gate as it forwards the tune, not reinvented from
   * the engine's status: a player that has never been tuned has no source
   * for the engine to reach.
   */
  private everTuned = false;

  /** The mount element Webamp renders into, kept for container sizing. */
  private mountElement: HTMLElement | null = null;
  private readyPromise: Promise<Engine> | null = null;
  private engineWired = false;
  private destroyed = false;
  private readonly pendingCommands: ((engine: Engine) => void)[] = [];

  constructor(
    private readonly adapter: WebampAdapter,
    private nowPlayingService: NowPlayingService,
    @Inject(MEDIA_SESSION)
    private readonly mediaSession: MediaSessionSurface | undefined,
    private readonly stationLinks: StationLinkService,
  ) {
    // The Media Session's one writer: it follows Now Playing and the
    // playback state this service publishes, and its buttons land on this
    // service's guarded transport. The session comes from the token — a
    // browser without the API passes nothing, and the adapter stands down.
    this.unsubMediaSession = wireMediaSession(
      this.nowPlayingService.nowPlaying$,
      this.playbackState$,
      this,
      this.mediaSession,
    );
  }

  /**
   * Loads the async Webamp engine once and wires the tune gate when it
   * resolves. Safe to call multiple times; every caller awaits the same
   * initialization promise.
   */
  whenReady(): Promise<Engine> {
    if (!this.readyPromise) {
      this.readyPromise = this.adapter.whenReady().then(
        (engine) => {
          if (!this.destroyed && !this.unsubTuneGate) {
            this.unsubTuneGate = wireTuneGate(
              engine,
              this.playbackState$,
              Stations.stations,
              // The gate forwards to Now Playing and records the tune here on the
              // way through: a tune that arrived was a real gesture's tune.
              {
                tune: (station) => {
                  this.everTuned = true;
                  this.nowPlayingService.tune(station);
                },
                stop: () => this.nowPlayingService.stop(),
                suspend: () => this.nowPlayingService.suspend(),
                resume: () => this.nowPlayingService.resume(),
              },
            );
            this.engineWired = true;
          }
          if (!this.destroyed) {
            for (const command of this.pendingCommands.splice(0)) {
              command(engine);
            }
          }
          return engine;
        },
        (error: unknown) => {
          this.readyPromise = null;
          this.pendingCommands.length = 0;
          throw error;
        },
      );
    }
    return this.readyPromise;
  }

  private readyEngine(): Engine | null {
    return this.engineWired ? this.adapter.loadedEngine() : null;
  }

  private runWhenReady(action: (engine: Engine) => void): void {
    const loaded = this.readyEngine();
    if (loaded) {
      action(loaded);
      return;
    }
    this.pendingCommands.push(action);
    void this.whenReady().catch(() => undefined);
  }

  /**
   * Renders the player into the given mount element. The element is the
   * argument, not stored state, so the ordering the old set-then-render pair
   * only documented is now the only call a caller can make.
   */
  renderWinamp(mount: HTMLElement): Promise<void> {
    this.mountElement = mount;
    const loaded = this.readyEngine();
    if (loaded) {
      return Promise.resolve(loaded.renderInto(mount));
    }
    return new Promise<void>((resolve, reject) => {
      this.pendingCommands.push((engine) => {
        if (this.destroyed || this.mountElement !== mount) {
          resolve();
          return;
        }
        Promise.resolve(engine.renderInto(mount)).then(resolve, reject);
      });
      this.whenReady().catch(reject);
    });
  }

  reopenWinamp() {
    this.runWhenReady((engine) => engine.reopen());
  }

  /**
   * The Play Radio Action's own Gesture: tune the selected Station, or
   * reopen, tune the whole playlist and play when no Station is selected.
   * Unguarded by design — it is what a listener presses to start the radio,
   * so it must tune even when nothing was ever tuned. The guarded transport
   * Play below delegates here for exactly that first press.
   */
  playRadio(slug?: string) {
    if (slug !== undefined) {
      this.tuneStation(slug);
      return;
    }
    this.runWhenReady(() => {
      const selected = this.stationLinks.selectedStation();
      if (selected) {
        this.adapter.tune(selected);
        return;
      }
      this.adapter.playAll(Stations.stations);
    });
  }

  /**
   * The transport commands are guarded, not sent: each reads the engine's
   * status and decides, so neither the Menu nor any other surface has to.
   * The engine's own `play` restarts a running track and its `pause` toggles,
   * and both live behind that read — `next()` and `prev()` stay
   * pass-through, the engine auto-playing a track it tunes.
   *
   * Unlike the Play Radio Action's unguarded Gesture, this Play keeps a
   * second press standing; only its first press on an untuned player
   * delegates to that Gesture.
   */
  play() {
    this.runWhenReady((engine) => this.playNow(engine));
  }

  private playNow(engine: Engine): void {
    // No Station has ever been tuned: the engine holds no source, and play
    // on it would reach the media element with no stream, swallow the
    // rejection and mark itself playing — silence under a title bar that
    // lies. Delegating to tuning tunes the selected (or first) Station and
    // plays it; the first play buffers for a moment rather than resuming a
    // warm buffer, which is the accepted cost of no connection before the
    // listener asks.
    if (!this.everTuned) {
      const selected = this.stationLinks.selectedStation();
      if (selected) {
        this.adapter.tune(selected);
      } else {
        this.adapter.playAll(Stations.stations);
      }
      return;
    }
    // A play command that cannot stop on a second press: already playing it
    // is the identity, paused it unpauses, stopped or ended it starts the
    // current track. A closed player is reopened first, so audio never plays
    // from a hidden player with no surface holding intent about it — and the
    // OS play control, reading the engine through this service, inherits the
    // same decision.
    const status = engine.getPlayerMediaStatus();
    const selected = this.stationLinks.selectedStation();
    const target = selected ?? Stations.stations[0];
    if (this.stationLinks.currentStation() !== target) {
      this.adapter.tune(target);
      return;
    }
    if (status === 'PLAYING') {
      return;
    }
    if (status === 'CLOSED') {
      engine.reopen();
    }
    engine.play();
  }

  pause() {
    // A pause command that cannot resume on a second press: only a playing
    // engine pauses — the engine's own pause would start a stopped or closed
    // player — and every other status is left standing.
    this.runWhenReady((engine) => {
      if (engine.getPlayerMediaStatus() === 'PLAYING') {
        engine.pause();
      }
    });
  }

  /** One atomic pad action: playing pauses, every other state plays/resumes. */
  togglePlayback() {
    this.runWhenReady((engine) => {
      if (engine.getPlayerMediaStatus() === 'PLAYING') {
        engine.pause();
      } else {
        this.playNow(engine);
      }
    });
  }

  prev() {
    this.runWhenReady((engine) => engine.previousTrack());
  }

  stop() {
    this.runWhenReady((engine) => engine.stop());
  }

  next() {
    this.runWhenReady((engine) => engine.nextTrack());
  }

  /** Tunes a playlist Station resolved by slug and plays it. */
  tuneStation(slug: string): void {
    if (typeof slug !== 'string' || slug.length === 0) {
      throw new Error('tuneStation: Station slug must be a non-empty string');
    }
    const station = stationBySlug(slug, Stations.stations);
    if (!station) {
      throw new Error(`Unknown Station slug "${slug}"`);
    }
    this.runWhenReady(() => this.adapter.tune(station));
  }

  /** Sets the top visible playlist row, clamped to the reachable range. */
  setPlaylistScroll(position: number): void {
    if (!Number.isInteger(position)) {
      throw new Error('setPlaylistScroll: position must be an integer');
    }
    this.runWhenReady(() => this.adapter.setPlaylistScroll(position));
  }

  /** Moves the playlist by whole rows, clamping at both ends. */
  scrollPlaylist(delta: number): void {
    if (!Number.isInteger(delta)) {
      throw new Error('scrollPlaylist: delta must be an integer');
    }
    this.runWhenReady(() => this.adapter.scrollPlaylist(delta));
  }

  /** A plain snapshot of radio playback, Stations and Webamp window geometry. */
  getState(): WinampStateSnapshot {
    return {
      playbackState: toState(this.adapter.playerMediaStatus()),
      currentStation: plainStation(this.stationLinks.currentStation()),
      selectedStation: plainStation(this.stationLinks.selectedStation()),
      playlistScrollPosition: this.adapter.playlistScrollOffset(),
      winampWindows: this.adapter.winampWindows(),
    };
  }

  /** Opens one Webamp window; already open is a no-op. */
  openWinampWindow(id: WinampWindowId): void {
    this.setWinampWindowOpen(id, true);
  }

  /** Closes one Webamp window; already closed is a no-op. */
  closeWinampWindow(id: WinampWindowId): void {
    this.setWinampWindowOpen(id, false);
  }

  private setWinampWindowOpen(id: WinampWindowId, open: boolean): void {
    const windowId = validateWinampWindowId(id);
    this.runWhenReady((engine) => {
      if (open && windowId === 'main' && this.adapter.isClosed()) {
        engine.reopen();
      }
      this.adapter.setWindowOpen(windowId, open);
    });
  }

  /**
   * Sets a partial map of Webamp window positions absolutely; omitted windows
   * stay unchanged.
   */
  setWindowPositions(positions: WinampPositionMap): void {
    const validated = validateWinampPositionMap(positions);
    this.runWhenReady(() => this.adapter.dispatchPositions(validated));
  }

  /**
   * Snaps Webamp windows to top-left or centred in the mount container, or
   * applies a raw partial position map. Only positions change.
   */
  setWinampLayout(layout: WinampLayout): void {
    const validated = validateWinampLayout(layout);
    this.runWhenReady(() =>
      this.adapter.setLayout(validated, this.mountElement),
    );
  }

  ngOnDestroy() {
    this.destroyed = true;
    this.unsubTuneGate?.unsubscribe();
    this.unsubMediaSession.unsubscribe();
  }
}
