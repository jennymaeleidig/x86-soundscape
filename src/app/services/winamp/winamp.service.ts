import { Inject, Injectable, OnDestroy } from '@angular/core';
import Stations, { type Station } from '../../data/stations';
import { NowPlayingService } from '../now-playing/now-playing.service';
import { StationLinkService } from '../station-link/station-link.service';
import { MEDIA_SESSION, wireMediaSession } from './media-session';
import { playbackState$, toState } from './playback-state';
import type { PlaybackState } from './playback-state';
import {
  emptyWindowBox,
  groupSize$,
  unionBounds,
  windowPixelSize,
} from './group-size';
import type { GroupSize, WindowBox } from './group-size';
import { wireTuneGate } from './tune-gate';
import {
  clampPlaylistScrollOffset,
  playlistScrollOffsetForPosition,
  playlistScrollPositionForOffset,
} from './playlist-scroll';
import type { MediaSessionSurface } from './media-session';
import { WEBAMP_ENGINE } from './engine';
import type { Engine } from './engine';
import {
  WINAMP_WINDOW_IDS,
  defaultWinampWindows,
  validateWinampLayout,
  validateWinampPositionMap,
  validateWinampWindowId,
} from './layout';
import type {
  WinampLayout,
  WinampPoint,
  WinampPositionMap,
  WinampWindowId,
  WinampWindowsState,
} from './layout';

export { WEBAMP_ENGINE } from './engine';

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
    status: () => this.webamp.getPlayerMediaStatus(),
    subscribe: (onChange) => this.webamp.store.subscribe(onChange),
  });

  /**
   * The union of the player's open windows, read from the engine's public
   * typed store field and republished whenever its state changes. The mount
   * node consumes this as a minimum, so the rectangle the engine's drag clamps
   * against is never smaller than the group it confines — the one condition
   * the clamp's arithmetic needs to write a legal coordinate.
   */
  readonly groupSize$ = groupSize$({
    windows: () => this.storeWindows(),
    doubled: () => this.storeDoubled(),
    subscribe: (onChange) => this.webamp.store.subscribe(onChange),
  });

  /**
   * The player drives Now Playing: a track change tunes the Station it
   * carries, and the playback state gates the tune — playing resumes the
   * poller, pausing suspends it with the reading standing, and none (stop,
   * close, the stream's end) stops it and clears the bar. The hook's "no
   * track" fires for a pause and a stop alike, so it decides nothing here.
   *
   * This is the wiring's release handle: it unsubscribes the playback state
   * and the engine's track-change hook together. Kept, not dropped — what
   * the service owns, it can take back.
   */
  private unsubTuneGate: { unsubscribe(): void };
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

  constructor(
    @Inject(WEBAMP_ENGINE) private readonly webamp: Engine,
    private nowPlayingService: NowPlayingService,
    @Inject(MEDIA_SESSION)
    private readonly mediaSession: MediaSessionSurface | undefined,
    private readonly stationLinks: StationLinkService,
  ) {
    // Wired in the body, not a field initializer: the gate is handed the
    // `nowPlayingService` parameter property, and the body runs after the
    // emit assigns it — safe under either class-field semantics.
    this.unsubTuneGate = wireTuneGate(
      this.webamp,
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
   * Renders the player into the given mount element. The element is the
   * argument, not stored state, so the ordering the old set-then-render pair
   * only documented is now the only call a caller can make.
   */
  renderWinamp(mount: HTMLElement) {
    this.mountElement = mount;
    this.webamp.renderInto(mount);
  }

  reopenWinamp() {
    this.webamp.reopen();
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
    const selected = this.stationLinks.selectedStation();
    if (selected) {
      this.tune(selected);
      return;
    }
    this.webamp.reopen();
    this.webamp.setTracksToPlay(Stations.stations);
    this.webamp.play();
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
    // No Station has ever been tuned: the engine holds no source, and play
    // on it would reach the media element with no stream, swallow the
    // rejection and mark itself playing — silence under a title bar that
    // lies. Delegating to tuning tunes the selected (or first) Station and
    // plays it; the first play buffers for a moment rather than resuming a
    // warm buffer, which is the accepted cost of no connection before the
    // listener asks.
    if (!this.everTuned) {
      this.playRadio();
      return;
    }
    // A play command that cannot stop on a second press: already playing it
    // is the identity, paused it unpauses, stopped or ended it starts the
    // current track. A closed player is reopened first, so audio never plays
    // from a hidden player with no surface holding intent about it — and the
    // OS play control, reading the engine through this service, inherits the
    // same decision.
    const status = this.webamp.getPlayerMediaStatus();
    const selected = this.stationLinks.selectedStation();
    const target = selected ?? Stations.stations[0];
    if (this.stationLinks.currentStation() !== target) {
      this.tune(target);
      return;
    }
    if (status === 'PLAYING') {
      return;
    }
    if (status === 'CLOSED') {
      this.webamp.reopen();
    }
    this.webamp.play();
  }

  pause() {
    // A pause command that cannot resume on a second press: only a playing
    // engine pauses — the engine's own pause would start a stopped or closed
    // player — and every other status is left standing.
    if (this.webamp.getPlayerMediaStatus() === 'PLAYING') {
      this.webamp.pause();
    }
  }

  /** One atomic pad action: playing pauses, every other state plays/resumes. */
  togglePlayback() {
    if (this.webamp.getPlayerMediaStatus() === 'PLAYING') {
      this.pause();
    } else {
      this.play();
    }
  }

  prev() {
    this.webamp.previousTrack();
  }

  stop() {
    this.webamp.stop();
  }

  next() {
    this.webamp.nextTrack();
  }

  /** Tunes a playlist Station resolved by slug and plays it. */
  tuneStation(slug: string): void {
    if (typeof slug !== 'string' || slug.length === 0) {
      throw new Error('tuneStation: Station slug must be a non-empty string');
    }
    const station = Stations.stations.find(
      (candidate) => candidate.slug === slug,
    );
    if (!station) {
      throw new Error(`Unknown Station slug "${slug}"`);
    }
    this.tune(station);
  }

  /** Tunes a playlist Station and plays it without resetting the playlist. */
  private tune(station: Station) {
    this.webamp.reopen();
    const trackId = this.stationLinks.playlistTrackId(station);
    if (trackId != null) {
      // Webamp forwards this argument to its track action, which expects the
      // playlist track id even though the public name says index.
      this.webamp.setCurrentTrack(trackId);
    }
    this.webamp.play();
  }

  /** Sets the top visible playlist row, clamped to the reachable range. */
  setPlaylistScroll(position: number): void {
    if (!Number.isInteger(position)) {
      throw new Error('setPlaylistScroll: position must be an integer');
    }
    const state = this.webamp.store.getState();
    const trackCount = state.playlist.trackOrder.length;
    const sizeY = state.windows.genWindows['playlist']?.size[1] ?? 0;
    const offset = clampPlaylistScrollOffset(position, trackCount, sizeY);
    this.webamp.store.dispatch({
      type: 'SET_PLAYLIST_SCROLL_POSITION',
      position: playlistScrollPositionForOffset(offset, trackCount, sizeY),
    });
  }

  /** Moves the playlist by whole rows, clamping at both ends. */
  scrollPlaylist(delta: number): void {
    if (!Number.isInteger(delta)) {
      throw new Error('scrollPlaylist: delta must be an integer');
    }
    this.setPlaylistScroll(this.playlistScrollOffset() + delta);
  }

  /** A plain snapshot of radio playback, Stations and Webamp window geometry. */
  getState(): WinampStateSnapshot {
    return {
      playbackState: toState(this.webamp.getPlayerMediaStatus()),
      currentStation: plainStation(this.stationLinks.currentStation()),
      selectedStation: plainStation(this.stationLinks.selectedStation()),
      playlistScrollPosition: this.playlistScrollOffset(),
      winampWindows: this.winampWindows(),
    };
  }

  private playlistScrollOffset(): number {
    const state = this.webamp.store.getState();
    return playlistScrollOffsetForPosition(
      state.display.playlistScrollPosition,
      state.playlist.trackOrder.length,
      state.windows.genWindows['playlist']?.size[1] ?? 0,
    );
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
    if (open && windowId === 'main' && this.storeClosed()) {
      this.webamp.reopen();
    }
    if (this.storeWindows()[windowId]?.open === open) return;
    this.webamp.store.dispatch({
      type: open ? 'TOGGLE_WINDOW' : 'CLOSE_WINDOW',
      windowId,
    });
  }

  /**
   * Sets a partial map of Webamp window positions absolutely; omitted windows
   * stay unchanged.
   */
  setWindowPositions(positions: WinampPositionMap): void {
    this.dispatchPositions(validateWinampPositionMap(positions));
  }

  /**
   * Snaps Webamp windows to top-left or centred in the mount container, or
   * applies a raw partial position map. Only positions change.
   */
  setWinampLayout(layout: WinampLayout): void {
    const validated = validateWinampLayout(layout);
    if (validated === 'top-left') {
      this.dispatchPositions(this.stackedPositions());
      return;
    }
    if (validated === 'center') {
      this.dispatchPositions(this.centredPositions());
      return;
    }
    this.setWindowPositions(validated);
  }

  private dispatchPositions(positions: WinampPositionMap): void {
    if (Object.keys(positions).length === 0) return;
    this.webamp.store.dispatch({
      type: 'UPDATE_WINDOW_POSITIONS',
      positions,
      absolute: true,
    });
  }

  /** The engine's window map, read through one adapter so store walks stay named. */
  private storeWindows() {
    return this.webamp.store.getState().windows.genWindows;
  }

  /** Whether the engine is in double-size mode. */
  private storeDoubled(): boolean {
    return this.webamp.store.getState().display.doubled;
  }

  /** Whether the whole player is closed. */
  private storeClosed(): boolean {
    return this.webamp.store.getState().display.closed;
  }

  private winampWindows(): WinampWindowsState {
    const windows = this.storeWindows();
    const state = defaultWinampWindows();
    for (const id of WINAMP_WINDOW_IDS) {
      const window = windows[id];
      if (window) {
        state[id] = {
          open: window.open,
          position: { x: window.position.x, y: window.position.y },
          size: [window.size[0], window.size[1]],
          shade: window.shade === true,
        };
      }
    }
    return state;
  }

  private windowSizes(): Record<WinampWindowId, GroupSize> {
    const windows = this.storeWindows();
    const doubled = this.storeDoubled();
    const sizes = {} as Record<WinampWindowId, GroupSize>;
    for (const id of WINAMP_WINDOW_IDS) {
      const stored = windows[id];
      const box: WindowBox = stored ?? emptyWindowBox();
      sizes[id] = windowPixelSize(box, doubled);
    }
    return sizes;
  }

  private stackedPositions(): Record<WinampWindowId, WinampPoint> {
    const sizes = this.windowSizes();
    const mainHeight = sizes.main.height;
    const equalizerHeight = sizes.equalizer.height;
    return {
      main: { x: 0, y: 0 },
      equalizer: { x: 0, y: mainHeight },
      playlist: { x: 0, y: mainHeight + equalizerHeight },
      milkdrop: { x: sizes.main.width, y: 0 },
    };
  }

  private centredPositions(): WinampPositionMap {
    const mount = this.mountElement;
    if (!mount || !mount.isConnected) {
      throw new Error('Winamp mount is missing or not rendered');
    }
    const rect = mount.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) {
      throw new Error('Winamp mount is missing or not rendered');
    }
    const sizes = this.windowSizes();
    const stack = this.stackedPositions();
    const union = unionBounds(
      WINAMP_WINDOW_IDS.map((id) => ({
        x: stack[id].x,
        y: stack[id].y,
        width: sizes[id].width,
        height: sizes[id].height,
      })),
    );
    if (!union) {
      throw new Error('Winamp layout has no windows to centre');
    }
    const offsetX = Math.ceil((rect.width - union.width) / 2 - union.x);
    const offsetY = Math.ceil((rect.height - union.height) / 2 - union.y);
    const centred = {} as Record<WinampWindowId, WinampPoint>;
    for (const id of WINAMP_WINDOW_IDS) {
      centred[id] = {
        x: stack[id].x + offsetX,
        y: stack[id].y + offsetY,
      };
    }
    return centred;
  }

  ngOnDestroy() {
    this.unsubTuneGate.unsubscribe();
    this.unsubMediaSession.unsubscribe();
  }
}
