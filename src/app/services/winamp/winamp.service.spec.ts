import { TestBed } from '@angular/core/testing';
import type Webamp from 'webamp/lazy';
import { firstValueFrom } from 'rxjs';
import Stations from '../../data/stations';
import { FakeMediaElement } from '../../../testing/fake-media-element';
import { FakeTransport } from '../../../testing/fake-transport';
import { FakeMediaSession } from '../../../testing/fake-media-session';
import { MEDIA_SESSION } from './media-session';
import { NowPlayingService } from '../now-playing/now-playing.service';
import { NowPlayingTransport } from '../now-playing/transport';
import { WEBAMP_ENGINE_LOADER, WinampService } from './winamp.service';
import { StationLinkService } from '../station-link/station-link.service';
import { EngineTrack } from './tune-gate';
import { WebampAdapter, visiblePlaylistRows } from './webamp-adapter';
import type { EnginePlaybackStatus } from './playback-state';
import { defaultWinampWindows } from './layout';

/** Minimal store snapshot of playlist, tracks, display, and windows held by FakeEngine. */
interface FakeStoreState {
  playlist: {
    trackOrder: number[];
    currentTrack: number | null;
    lastSelectedIndex: number | null;
    selectedTracks: number[];
  };
  tracks: Record<string, { url: string }>;
  display: {
    closed: boolean;
    playlistScrollPosition: number;
    doubled: boolean;
  };
  windows: {
    genWindows: Record<
      string,
      {
        open: boolean;
        size: [number, number];
        position: { x: number; y: number };
        shade?: boolean;
        canDouble?: boolean;
      }
    >;
  };
}

/**
 * The engine, as far as the wrapper's transport commands reach: the status
 * the guarded verbs read, the verbs they may call, and the playlist state a
 * Station link selects and reveals. `store.subscribe` and `onTrackDidChange`
 * stand in for the wires the tune gate and Station links follow.
 */
class FakeEngine {
  status: EnginePlaybackStatus = 'STOPPED';
  calls: string[] = [];
  tracksToPlayCalls: unknown[][] = [];
  actions: Record<string, unknown>[] = [];
  storeUnsubscribes = 0;
  trackUnsubscribes = 0;
  private trackCallback: ((track: EngineTrack | null) => void) | undefined;
  private listeners = new Set<() => void>();
  private state: FakeStoreState = initialState();

  get activeStoreListeners(): number {
    return this.listeners.size;
  }

  getPlayerMediaStatus(): EnginePlaybackStatus {
    return this.status;
  }
  play(): void {
    this.calls.push('play');
  }
  setTracksToPlay(tracks: unknown[]): void {
    this.calls.push('setTracks');
    this.tracksToPlayCalls.push(tracks);
  }
  setCurrentTrack(id: number): void {
    this.calls.push('setCurrentTrack');
    if (this.state.playlist.trackOrder.includes(id)) {
      this.state.playlist.currentTrack = id;
    }
    this.notify();
  }
  getPlaylistTracks(): { id: number; url: string }[] {
    return this.state.playlist.trackOrder.map((id) => ({
      id,
      url: this.state.tracks[String(id)].url,
    }));
  }

  /** Fires the track-change hook the tune gate follows, the engine's way. */
  emitTrack(url: string): void {
    const id = this.state.playlist.trackOrder.find(
      (trackId) => this.state.tracks[String(trackId)].url === url,
    );
    this.state.playlist.currentTrack = id ?? null;
    this.notify();
    this.trackCallback?.({ url });
  }
  /** The listener's row click: selects a Station without tuning it. */
  clickStation(station: (typeof Stations.stations)[number]): void {
    const index = Stations.stations.indexOf(station);
    this.dispatch({ type: 'CLICKED_TRACK', index });
  }
  selectedUrls(): string[] {
    return this.state.playlist.selectedTracks.map(
      (id) => this.state.tracks[String(id)].url,
    );
  }
  currentUrl(): string | undefined {
    const id = this.state.playlist.currentTrack;
    return id == null ? undefined : this.state.tracks[String(id)].url;
  }
  pause(): void {
    this.calls.push('pause');
  }
  reopen(): void {
    this.calls.push('reopen');
    this.state.display.closed = false;
  }
  nextTrack(): void {
    this.calls.push('next');
  }
  previousTrack(): void {
    this.calls.push('prev');
  }
  stop(): void {
    this.calls.push('stop');
  }
  renderInto(element: HTMLElement): void {
    this.calls.push('renderInto');
    this.renderTarget = element;
  }
  renderTarget: HTMLElement | undefined;
  store = {
    getState: () => this.state,
    subscribe: (cb: () => void) => {
      this.listeners.add(cb);
      return () => {
        if (this.listeners.delete(cb)) {
          this.storeUnsubscribes += 1;
        }
      };
    },
    dispatch: (action: {
      type: string;
      index?: number;
      position?: number;
      positions?: Record<string, { x: number; y: number }>;
      absolute?: boolean;
      windowId?: string;
    }) => this.dispatch(action),
  };
  private dispatch(action: {
    type: string;
    index?: number;
    position?: number;
    positions?: Record<string, { x: number; y: number }>;
    absolute?: boolean;
    windowId?: string;
  }): void {
    this.actions.push({ ...action });
    const playlist = this.state.playlist;
    switch (action.type) {
      case 'CLICKED_TRACK': {
        const index = action.index ?? 0;
        const id = playlist.trackOrder[index];
        if (id != null) {
          playlist.selectedTracks = [id];
          playlist.lastSelectedIndex = index;
        }
        break;
      }
      case 'SELECT_ZERO':
        playlist.selectedTracks = [];
        break;
      case 'SET_PLAYLIST_SCROLL_POSITION':
        this.state.display.playlistScrollPosition = action.position ?? 0;
        break;
      case 'TOGGLE_WINDOW': {
        const windowId = action.windowId ?? 'playlist';
        const target = this.state.windows.genWindows[windowId];
        if (target) target.open = !target.open;
        break;
      }
      case 'CLOSE_WINDOW': {
        const target = action.windowId
          ? this.state.windows.genWindows[action.windowId]
          : undefined;
        if (target) target.open = false;
        break;
      }
      case 'UPDATE_WINDOW_POSITIONS': {
        const windows = this.state.windows.genWindows;
        for (const [id, position] of Object.entries(action.positions ?? {})) {
          const window = windows[id];
          if (window) {
            window.position = { x: position.x, y: position.y };
          }
        }
        break;
      }
    }
    this.notify();
  }
  private notify(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
  onTrackDidChange(cb: (track: EngineTrack | null) => void): () => void {
    this.trackCallback = cb;
    return () => {
      this.trackUnsubscribes += 1;
      if (this.trackCallback === cb) {
        this.trackCallback = undefined;
      }
    };
  }
}

function initialState(): FakeStoreState {
  const trackOrder = Stations.stations.map((_station, index) => index);
  return {
    playlist: {
      trackOrder,
      currentTrack: null,
      lastSelectedIndex: null,
      selectedTracks: [],
    },
    tracks: Object.fromEntries(
      Stations.stations.map((station, index) => [
        String(index),
        { url: station.url },
      ]),
    ),
    display: {
      closed: false,
      playlistScrollPosition: 0,
      doubled: false,
    },
    windows: {
      genWindows: {
        main: {
          open: true,
          shade: false,
          canDouble: true,
          size: [0, 0],
          position: { x: 0, y: 0 },
        },
        equalizer: {
          open: true,
          shade: false,
          canDouble: true,
          size: [0, 0],
          position: { x: 0, y: 0 },
        },
        playlist: {
          open: true,
          shade: false,
          canDouble: false,
          size: [0, 0],
          position: { x: 0, y: 0 },
        },
        milkdrop: {
          open: false,
          shade: false,
          canDouble: false,
          size: [0, 0],
          position: { x: 0, y: 0 },
        },
      },
    },
  };
}
let engine: FakeEngine;
let mediaSession: FakeMediaSession;

describe('WinampService transport commands', () => {
  let service: WinampService;

  beforeEach(async () => {
    window.history.replaceState(null, '', '/');
    engine = new FakeEngine();
    mediaSession = new FakeMediaSession();
    TestBed.configureTestingModule({
      providers: [
        { provide: WEBAMP_ENGINE_LOADER, useValue: () => Promise.resolve(engine) },
        // The tune gate follows real wires into Now Playing; only the
        // transport it polls the streams with is a double.
        {
          provide: NowPlayingTransport,
          useValue: new FakeTransport({ silent: true }),
        },
        // The adapter writes to this session; the spec fires its handlers.
        { provide: MEDIA_SESSION, useValue: mediaSession },
      ],
    });
    service = TestBed.inject(WinampService);
    await service.whenReady();
  });

  it('lets a second Pause stand — it does not resume', () => {
    engine.status = 'PLAYING';
    service.pause();
    engine.status = 'PAUSED';
    service.pause();
    expect(engine.calls).toEqual(['pause']);
  });

  it('lets a second Play stand — it does not restart', () => {
    engine.emitTrack(Stations.stations[0].url); // a Station tuned first
    engine.status = 'PAUSED';
    service.play();
    engine.status = 'PLAYING';
    service.play();
    expect(engine.calls).toEqual(['play']);
  });

  it('reopens a closed player before playing', () => {
    engine.emitTrack(Stations.stations[0].url); // a Station tuned first
    engine.status = 'CLOSED';
    service.play();
    expect(engine.calls).toEqual(['reopen', 'play']);
  });

  it('plays the tuned Station when stopped or ended', () => {
    engine.emitTrack(Stations.stations[0].url); // a Station tuned first
    engine.status = 'STOPPED';
    service.play();
    engine.status = 'ENDED';
    service.play();
    expect(engine.calls).toEqual(['play', 'play']);
  });

  it('lets Pause stand when nothing plays — the engine’s own pause is a toggle', () => {
    const statuses: EnginePlaybackStatus[] = [
      'PAUSED',
      'STOPPED',
      'ENDED',
      'CLOSED',
    ];
    for (const status of statuses) {
      engine.status = status;
      service.pause();
    }
    expect(engine.calls).toEqual([]);
  });

  it('togglePlayback pauses when playing and resumes with play semantics otherwise', () => {
    engine.emitTrack(Stations.stations[0].url);
    engine.status = 'PLAYING';
    service.togglePlayback();
    expect(engine.calls).toEqual(['pause']);

    engine.status = 'PAUSED';
    service.togglePlayback();
    expect(engine.calls).toEqual(['pause', 'play']);

    engine.status = 'PLAYING';
    service.togglePlayback();
    expect(engine.calls).toEqual(['pause', 'play', 'pause']);
  });

  it('togglePlayback from stopped uses guarded play instead of pausing', () => {
    engine.emitTrack(Stations.stations[0].url);
    engine.status = 'STOPPED';
    service.togglePlayback();
    expect(engine.calls).toEqual(['play']);
  });

  it('Play before any gesture tunes the first Station and plays it', () => {
    service.play();
    expect(engine.calls).toEqual(['reopen', 'setTracks', 'play']);
  });

  it('passes Next and Previous through untouched while paused — the engine tunes and auto-plays the track itself', () => {
    engine.status = 'PAUSED';
    service.next();
    service.prev();
    expect(engine.calls).toEqual(['next', 'prev']);
  });

  it('renders into the mount element it is handed, in one call', () => {
    const mount = document.createElement('div');
    service.renderWinamp(mount);
    expect(engine.calls).toEqual(['renderInto']);
    expect(engine.renderTarget).toBe(mount);
  });

  it('installs the OS widget’s play, pause, previous and next — and no seek handler', () => {
    expect([...mediaSession.handlers.keys()].sort()).toEqual([
      'nexttrack',
      'pause',
      'play',
      'previoustrack',
    ]);
  });

  it('the OS widget’s Pause cannot resume an already paused player', () => {
    engine.status = 'PLAYING';
    mediaSession.handlers.get('pause')!();
    engine.status = 'PAUSED';
    mediaSession.handlers.get('pause')!();
    expect(engine.calls).toEqual(['pause']);
  });

  it('Play tunes the selected Station when a Station link selected one', () => {
    const target = Stations.stations[3];
    engine.clickStation(target);
    service.play();
    expect(engine.calls).toEqual(['reopen', 'setCurrentTrack', 'play']);
    expect(engine.currentUrl()).toBe(target.url);
  });

  it('Play Radio tunes the selected Station without resetting the playlist', () => {
    const target = Stations.stations[4];
    engine.clickStation(target);
    service.playRadio();
    expect(engine.calls).toEqual(['reopen', 'setCurrentTrack', 'play']);
    expect(engine.currentUrl()).toBe(target.url);
  });

  it('Play tunes a newly selected Station even while another is playing', () => {
    const first = Stations.stations[0];
    const target = Stations.stations[5];
    engine.emitTrack(first.url);
    engine.status = 'PLAYING';
    engine.clickStation(target);
    service.play();
    expect(engine.calls).toEqual(['reopen', 'setCurrentTrack', 'play']);
    expect(engine.currentUrl()).toBe(target.url);
  });

  it('Play Radio falls back to the first Station when nothing is selected', () => {
    service.playRadio();
    expect(engine.calls).toEqual(['reopen', 'setTracks', 'play']);
  });

  it('guarded Play tunes a newly selected Station instead of resuming the old one', () => {
    const first = Stations.stations[0];
    const target = Stations.stations[5];
    engine.emitTrack(first.url);
    engine.clickStation(target);
    engine.status = 'PAUSED';
    service.play();
    expect(engine.calls).toEqual(['reopen', 'setCurrentTrack', 'play']);
    expect(engine.currentUrl()).toBe(target.url);
  });

  it('Play falls back to the first Station when selection is cleared after tuning', () => {
    const last = Stations.stations[5];
    engine.emitTrack(last.url);
    engine.status = 'PAUSED';
    engine.store.dispatch({ type: 'SELECT_ZERO' });
    service.play();
    expect(engine.calls).toEqual(['reopen', 'setCurrentTrack', 'play']);
    expect(engine.currentUrl()).toBe(Stations.stations[0].url);
  });

  it('sets the top visible row and clamps to the reachable range', () => {
    const maxOffset = Stations.stations.length - visiblePlaylistRows(0);
    service.setPlaylistScroll(5);
    expect(engine.store.getState().display.playlistScrollPosition).toBeCloseTo(
      (5 / maxOffset) * 100,
    );
    expect(service.getState().playlistScrollPosition).toBe(5);

    service.setPlaylistScroll(999);
    expect(engine.store.getState().display.playlistScrollPosition).toBe(100);
    expect(service.getState().playlistScrollPosition).toBe(maxOffset);

    service.setPlaylistScroll(-3);
    expect(engine.store.getState().display.playlistScrollPosition).toBe(0);
    expect(service.getState().playlistScrollPosition).toBe(0);
  });

  it('scrolls by whole rows and clamps at both ends', () => {
    service.scrollPlaylist(3);
    expect(service.getState().playlistScrollPosition).toBe(3);
    service.scrollPlaylist(-10);
    expect(service.getState().playlistScrollPosition).toBe(0);
    const maxOffset = Stations.stations.length - visiblePlaylistRows(0);
    service.setPlaylistScroll(maxOffset - 2);
    service.scrollPlaylist(10);
    expect(service.getState().playlistScrollPosition).toBe(maxOffset);
  });

  it('scrolls without opening a closed playlist window', () => {
    service.closeWinampWindow('playlist');
    service.setPlaylistScroll(4);
    expect(engine.store.getState().windows.genWindows['playlist'].open).toBe(
      false,
    );
    expect(service.getState().playlistScrollPosition).toBe(4);
  });

  it('rejects non-integer scroll positions and deltas', () => {
    expect(() => service.setPlaylistScroll(1.5)).toThrow(/integer/);
    expect(() => service.scrollPlaylist(0.5)).toThrow(/integer/);
    expect(() => service.scrollPlaylist(Number.NaN)).toThrow(/integer/);
  });

  it('a tune moves the playlist selection and the Station link to the tuned Station', () => {
    const target = Stations.stations[6];
    engine.emitTrack(target.url);
    expect(engine.selectedUrls()).toEqual([target.url]);
    expect(window.location.pathname).toBe(`/station/${target.slug}`);
  });

  it('reopenWinamp forwards to the engine reopen verb', () => {
    service.reopenWinamp();
    expect(engine.calls).toEqual(['reopen']);
  });

  it('stop forwards to the engine stop verb', () => {
    service.stop();
    expect(engine.calls).toEqual(['stop']);
  });

  it('Play Radio passes the full Stations catalog to setTracksToPlay when nothing is selected', () => {
    service.playRadio();
    expect(engine.calls).toEqual(['reopen', 'setTracks', 'play']);
    expect(engine.tracksToPlayCalls).toEqual([Stations.stations]);
  });

  it('publishes groupSize$ from open engine windows and updates when windows change', async () => {
    const sizes: ({ width: number; height: number } | null)[] = [];
    const sub = service.groupSize$.subscribe((size) => sizes.push(size));

    expect(sizes.at(-1)).toEqual({ width: 275, height: 116 });

    service.setWindowPositions({
      main: { x: 0, y: 0 },
      equalizer: { x: 0, y: 116 },
      playlist: { x: 0, y: 232 },
    });
    await Promise.resolve();
    expect(sizes.at(-1)).toEqual({ width: 275, height: 348 });

    service.closeWinampWindow('main');
    service.closeWinampWindow('equalizer');
    service.closeWinampWindow('playlist');
    await Promise.resolve();
    expect(sizes.at(-1)).toBeNull();

    sub.unsubscribe();
  });

  it('wires the OS widget play, previoustrack and nexttrack handlers through WinampService', () => {
    engine.emitTrack(Stations.stations[0].url);
    engine.status = 'PAUSED';

    mediaSession.handlers.get('play')!();
    mediaSession.handlers.get('previoustrack')!();
    mediaSession.handlers.get('nexttrack')!();

    expect(engine.calls).toEqual(['play', 'prev', 'next']);
  });

  it('ngOnDestroy unsubscribes the tune gate and clears all Media Session handlers', () => {
    const listenersBefore = engine.activeStoreListeners;
    expect(listenersBefore).toBeGreaterThan(0);
    expect(mediaSession.handlers.size).toBe(4);

    service.ngOnDestroy();

    expect(engine.trackUnsubscribes).toBe(1);
    expect(engine.storeUnsubscribes).toBe(1);
    expect(engine.activeStoreListeners).toBe(listenersBefore - 1);
    expect(mediaSession.handlers.size).toBe(0);
  });
});

/**
 * The one behaviour asserted against the outside world: no media request is
 * issued before the gesture. The engine double above cannot say that — the
 * request lives in the audio element the real engine builds — so these specs
 * run the token's real factory behind a recording media element.
 */
describe('WinampService opens no stream before a gesture', () => {
  let service: WinampService;
  let realEngine: Webamp;

  beforeEach(async () => {
    window.history.replaceState(null, '', '/');
    FakeMediaElement.install();
    TestBed.configureTestingModule({
      // No engine double: the factory's construction and playlist fill are
      // part of what is asserted. The only network the tune gate could reach
      // is the transport, which stays a double.
      providers: [
        {
          provide: NowPlayingTransport,
          useValue: new FakeTransport({ silent: true }),
        },
      ],
    });
    service = TestBed.inject(WinampService);
    realEngine = await service.whenReady();
  });

  afterEach(() => {
    FakeMediaElement.restore();
    window.history.replaceState(null, '', '/');
  });

  it('constructing the player performs no media request, lists every Station, and leaves no row reading as current', async () => {
    expect(FakeMediaElement.requests).toEqual([]);
    expect(realEngine.getPlaylistTracks().length).toBe(Stations.stations.length);
    // The listener's own surfaces: nothing plays, and Now Playing carries no
    // reading — no row is current until a gesture tunes one.
    expect(await firstValueFrom(service.playbackState$)).toBe('none');
    expect(
      await firstValueFrom(TestBed.inject(NowPlayingService).nowPlaying$),
    ).toBe(undefined);
  });

  it('the playlist repeats, so Next on the last Station wraps rather than ending the broadcast', () => {
    expect(realEngine.isRepeatEnabled()).toBe(true);
  });

  it('the first Play is the gesture: it tunes the first Station and is the first media request', () => {
    service.play();
    expect(FakeMediaElement.requests).toEqual([Stations.stations[0].url]);
  });
});

describe('opening a Station link in the real player', () => {
  const shared = Stations.stations.find(
    (station) => station.slug === 'soma-fm-groove-salad',
  )!;
  let service: WinampService;
  let engine: Webamp;

  beforeEach(async () => {
    window.history.replaceState(null, '', `/station/${shared.slug}`);
    FakeMediaElement.install();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: NowPlayingTransport,
          useValue: new FakeTransport({ silent: true }),
        },
      ],
    });
    service = TestBed.inject(WinampService);
    engine = await service.whenReady();
    TestBed.inject(StationLinkService).init();
  });

  afterEach(() => {
    FakeMediaElement.restore();
    window.history.replaceState(null, '', '/');
  });

  it('selects the shared row and makes no media request before a gesture, then Play tunes it', () => {
    const state = engine.store.getState();
    expect(FakeMediaElement.requests).toEqual([]);
    expect(state.playlist.selectedTracks).toHaveLength(1);
    expect(state.tracks[String(state.playlist.selectedTracks[0])].url).toBe(
      shared.url,
    );
    expect(state.playlist.currentTrack).toBeNull();

    service.play();

    expect(FakeMediaElement.requests).toEqual([shared.url]);
  });

  it('reveals a Station deep in the playlist by scrolling to its row', async () => {
    const last = Stations.stations[Stations.stations.length - 1];
    expect(last.slug).not.toBe(shared.slug);
    TestBed.resetTestingModule();
    window.history.replaceState(null, '', `/station/${last.slug}`);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: NowPlayingTransport,
          useValue: new FakeTransport({ silent: true }),
        },
      ],
    });
    const freshService = TestBed.inject(WinampService);
    const fresh = await freshService.whenReady();
    TestBed.inject(StationLinkService).init();
    expect(
      fresh.store.getState().display.playlistScrollPosition,
    ).toBeGreaterThan(0);
  });

  it('follows the most recently acted-on row across a multi-selection and returns to the root when cleared', () => {
    const order = engine.store.getState().playlist.trackOrder;
    engine.store.dispatch({ type: 'CLICKED_TRACK', index: 0 });
    expect(window.location.pathname).toBe(
      `/station/${Stations.stations[0].slug}`,
    );

    engine.store.dispatch({ type: 'CTRL_CLICKED_TRACK', index: 2 });
    expect(window.location.pathname).toBe(
      `/station/${Stations.stations[2].slug}`,
    );

    engine.store.dispatch({ type: 'SHIFT_CLICKED_TRACK', index: 4 });
    expect(window.location.pathname).toBe(
      `/station/${Stations.stations[4].slug}`,
    );
    expect(order.length).toBeGreaterThan(4);

    engine.store.dispatch({ type: 'SELECT_ZERO' });
    expect(window.location.pathname).toBe('/');
    expect(FakeMediaElement.requests).toEqual([]);
  });

  it('popstate opens a closed player and reveals the Station without tuning or requesting media', () => {
    const last = Stations.stations[Stations.stations.length - 1];
    engine.close();
    expect(engine.store.getState().display.closed).toBe(true);

    window.history.replaceState(null, '', `/station/${last.slug}`);
    window.dispatchEvent(new PopStateEvent('popstate'));

    const state = engine.store.getState();
    expect(state.display.closed).toBe(false);
    expect(state.playlist.currentTrack).toBeNull();
    expect(state.tracks[String(state.playlist.selectedTracks[0])].url).toBe(
      last.url,
    );
    expect(state.display.playlistScrollPosition).toBeGreaterThan(0);
    expect(FakeMediaElement.requests).toEqual([]);
  });

  it('clears the selection and returns to the root when Escape is pressed', () => {
    expect(window.location.pathname).toBe(`/station/${shared.slug}`);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(engine.store.getState().playlist.selectedTracks).toEqual([]);
    expect(window.location.pathname).toBe('/');
    expect(FakeMediaElement.requests).toEqual([]);
  });

  it('names the Shift-clicked row after a cleared selection, not the stale anchor', () => {
    engine.store.dispatch({ type: 'CLICKED_TRACK', index: 2 });
    engine.store.dispatch({ type: 'SELECT_ZERO' });
    expect(window.location.pathname).toBe('/');

    engine.store.dispatch({ type: 'SHIFT_CLICKED_TRACK', index: 0 });

    expect(window.location.pathname).toBe(
      `/station/${Stations.stations[0].slug}`,
    );
  });
});

describe('WinampService radio automation', () => {
  let service: WinampService;

  beforeEach(async () => {
    window.history.replaceState(null, '', '/');
    engine = new FakeEngine();
    mediaSession = new FakeMediaSession();
    TestBed.configureTestingModule({
      providers: [
        { provide: WEBAMP_ENGINE_LOADER, useValue: () => Promise.resolve(engine) },
        {
          provide: NowPlayingTransport,
          useValue: new FakeTransport({ silent: true }),
        },
        { provide: MEDIA_SESSION, useValue: mediaSession },
      ],
    });
    service = TestBed.inject(WinampService);
    await service.whenReady();
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('tunes and plays a Station resolved by slug, reusing the tune path', () => {
    const target = Stations.stations[3];
    service.tuneStation(target.slug);
    expect(engine.calls).toEqual(['reopen', 'setCurrentTrack', 'play']);
    expect(engine.currentUrl()).toBe(target.url);
  });

  it('throws a descriptive error for an unknown Station slug', () => {
    expect(() => service.tuneStation('not-a-station')).toThrow(
      /Unknown Station slug "not-a-station"/,
    );
    expect(engine.calls).toEqual([]);
  });

  it('playRadio with a slug delegates to slug tuning', () => {
    const target = Stations.stations[2];
    service.playRadio(target.slug);
    expect(engine.calls).toEqual(['reopen', 'setCurrentTrack', 'play']);
    expect(engine.currentUrl()).toBe(target.url);
  });

  it('reports playback state and plain current and selected Stations in getState', () => {
    const target = Stations.stations[2];
    expect(service.getState()).toMatchObject({
      playbackState: 'none',
      currentStation: null,
      selectedStation: null,
    });

    engine.clickStation(target);
    expect(service.getState().selectedStation).toEqual(target);

    engine.emitTrack(target.url);
    engine.status = 'PLAYING';
    expect(service.getState()).toMatchObject({
      playbackState: 'playing',
      currentStation: target,
      selectedStation: target,
    });
    expect(service.getState().currentStation).not.toBe(target);

    engine.status = 'PAUSED';
    expect(service.getState().playbackState).toBe('paused');
    engine.status = 'STOPPED';
    expect(service.getState().playbackState).toBe('none');
  });

  it('reports all four Webamp windows with open, position, size and shade', () => {
    const windows = engine.store.getState().windows.genWindows;
    windows['main'].position = { x: 10, y: 20 };
    windows['main'].size = [2, 3];
    windows['main'].shade = true;
    windows['equalizer'].open = false;
    windows['playlist'].position = { x: 30, y: 40 };
    windows['milkdrop'].open = true;
    windows['milkdrop'].position = { x: 50, y: 60 };

    const reported = service.getState().winampWindows;
    expect(reported).toEqual({
      main: {
        open: true,
        position: { x: 10, y: 20 },
        size: [2, 3],
        shade: true,
      },
      equalizer: {
        open: false,
        position: { x: 0, y: 0 },
        size: [0, 0],
        shade: false,
      },
      playlist: {
        open: true,
        position: { x: 30, y: 40 },
        size: [0, 0],
        shade: false,
      },
      milkdrop: {
        open: true,
        position: { x: 50, y: 60 },
        size: [0, 0],
        shade: false,
      },
    });
    expect(reported.main.position).not.toBe(windows['main'].position);
    expect(reported.main.size).not.toBe(windows['main'].size);
  });
});

describe('WinampService window layout', () => {
  let service: WinampService;
  let containers: HTMLElement[];

  const setWindow = (
    id: 'main' | 'playlist' | 'equalizer' | 'milkdrop',
    changes: Partial<{
      open: boolean;
      shade: boolean;
      canDouble: boolean;
      size: [number, number];
      position: { x: number; y: number };
    }>,
  ) => {
    Object.assign(engine.store.getState().windows.genWindows[id], changes);
  };

  const mountWinamp = (width: number, height: number): HTMLElement => {
    const container = document.createElement('div');
    document.body.append(container);
    containers.push(container);
    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width,
      height,
      right: width,
      bottom: height,
      toJSON: () => ({}),
    } as DOMRect);
    service.renderWinamp(container);
    return container;
  };

  beforeEach(async () => {
    window.history.replaceState(null, '', '/');
    containers = [];
    engine = new FakeEngine();
    mediaSession = new FakeMediaSession();
    TestBed.configureTestingModule({
      providers: [
        { provide: WEBAMP_ENGINE_LOADER, useValue: () => Promise.resolve(engine) },
        {
          provide: NowPlayingTransport,
          useValue: new FakeTransport({ silent: true }),
        },
        { provide: MEDIA_SESSION, useValue: mediaSession },
      ],
    });
    service = TestBed.inject(WinampService);
    await service.whenReady();
  });

  afterEach(() => {
    containers.forEach((container) => container.remove());
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

  it('sets a partial raw position map absolutely and leaves omitted windows unchanged', () => {
    service.setWindowPositions({
      main: { x: 11, y: 22 },
      playlist: { x: 33, y: 44 },
    });

    expect(engine.actions).toEqual([
      {
        type: 'UPDATE_WINDOW_POSITIONS',
        positions: {
          main: { x: 11, y: 22 },
          playlist: { x: 33, y: 44 },
        },
        absolute: true,
      },
    ]);
    const windows = engine.store.getState().windows.genWindows;
    expect(windows['main'].position).toEqual({ x: 11, y: 22 });
    expect(windows['playlist'].position).toEqual({ x: 33, y: 44 });
    expect(windows['equalizer'].position).toEqual({ x: 0, y: 0 });
    expect(windows['milkdrop'].position).toEqual({ x: 0, y: 0 });
  });

  it('rejects unknown window ids and malformed positions descriptively without dispatching', () => {
    expect(() =>
      service.setWindowPositions({ bogus: { x: 1, y: 2 } } as never),
    ).toThrow(/Unknown Webamp window id "bogus"/);
    expect(() =>
      service.setWindowPositions({ main: { x: 1 } } as never),
    ).toThrow(/Winamp window "main" must have finite x and y/);
    expect(() =>
      service.setWindowPositions({ main: { x: Number.NaN, y: 2 } }),
    ).toThrow(/Winamp window "main" must have finite x and y/);
    expect(() => service.setWindowPositions({ main: null } as never)).toThrow(
      /Winamp window "main" must have finite x and y/,
    );
    expect(() => service.setWindowPositions([] as never)).toThrow(
      /positions must be an object/,
    );
    expect(() => service.setWindowPositions(null as never)).toThrow(
      /positions must be an object/,
    );
    expect(engine.actions).toEqual([]);
  });

  it('lays out right-angle stacks top-left using current window heights', () => {
    setWindow('main', { size: [0, 0] });
    setWindow('equalizer', { size: [0, 1] });
    setWindow('playlist', { size: [1, 0] });
    setWindow('milkdrop', { size: [2, 1] });

    service.setWinampLayout('top-left');

    expect(engine.actions).toEqual([
      {
        type: 'UPDATE_WINDOW_POSITIONS',
        positions: {
          main: { x: 0, y: 0 },
          equalizer: { x: 0, y: 116 },
          playlist: { x: 0, y: 261 },
          milkdrop: { x: 275, y: 0 },
        },
        absolute: true,
      },
    ]);
  });

  it('respects shade and double-size when stacking top-left', () => {
    engine.store.getState().display.doubled = true;
    setWindow('main', { shade: true, canDouble: true, size: [0, 0] });
    setWindow('equalizer', { shade: false, canDouble: true, size: [0, 0] });
    setWindow('playlist', { shade: false, canDouble: false, size: [0, 0] });
    setWindow('milkdrop', { shade: false, canDouble: false, size: [0, 0] });

    service.setWinampLayout('top-left');

    expect(engine.actions[0]).toMatchObject({
      positions: {
        main: { x: 0, y: 0 },
        equalizer: { x: 0, y: 28 },
        playlist: { x: 0, y: 260 },
        milkdrop: { x: 550, y: 0 },
      },
      absolute: true,
    });
  });

  it('centres all four synthetic stack windows in the mount container whether open or closed', () => {
    setWindow('main', { open: true });
    setWindow('equalizer', { open: false });
    setWindow('playlist', { open: false });
    setWindow('milkdrop', { open: false });
    mountWinamp(1000, 800);

    service.setWinampLayout('center');

    expect(engine.actions).toEqual([
      {
        type: 'UPDATE_WINDOW_POSITIONS',
        positions: {
          main: { x: 225, y: 226 },
          equalizer: { x: 225, y: 342 },
          playlist: { x: 225, y: 458 },
          milkdrop: { x: 500, y: 226 },
        },
        absolute: true,
      },
    ]);
  });

  it('centres the stack with the store current sizes for shaded and doubled windows', () => {
    engine.store.getState().display.doubled = true;
    setWindow('main', { shade: true, canDouble: true, size: [0, 0] });
    setWindow('equalizer', { shade: false, canDouble: true, size: [0, 0] });
    setWindow('playlist', { shade: false, canDouble: false, size: [0, 0] });
    setWindow('milkdrop', { shade: false, canDouble: false, size: [2, 1] });
    mountWinamp(1200, 900);

    service.setWinampLayout('center');

    expect(engine.actions[0]).toMatchObject({
      positions: {
        main: { x: 163, y: 262 },
        equalizer: { x: 163, y: 290 },
        playlist: { x: 163, y: 522 },
        milkdrop: { x: 713, y: 262 },
      },
      absolute: true,
    });
  });

  it('changes positions only, leaving open, shade, size and focus untouched', () => {
    setWindow('main', { open: true, shade: true, size: [3, 4] });
    setWindow('equalizer', { open: false });
    setWindow('playlist', { size: [1, 2] });
    setWindow('milkdrop', { open: true });
    mountWinamp(1000, 800);

    service.setWinampLayout('center');

    const state = engine.store.getState();
    expect(state.windows.genWindows['main']).toMatchObject({
      open: true,
      shade: true,
      size: [3, 4],
    });
    expect(state.windows.genWindows['equalizer'].open).toBe(false);
    expect(state.windows.genWindows['playlist'].size).toEqual([1, 2]);
    expect(state.windows.genWindows['milkdrop'].open).toBe(true);
    expect(engine.actions.map((action) => action['type'])).toEqual([
      'UPDATE_WINDOW_POSITIONS',
    ]);
  });

  it('accepts a raw position map through setWinampLayout', () => {
    service.setWinampLayout({ main: { x: 5, y: 6 } });
    expect(engine.actions).toEqual([
      {
        type: 'UPDATE_WINDOW_POSITIONS',
        positions: { main: { x: 5, y: 6 } },
        absolute: true,
      },
    ]);
  });

  it('rejects unknown layouts and centre without a rendered mount', () => {
    expect(() => service.setWinampLayout('bottom-right' as never)).toThrow(
      /Unknown Winamp layout "bottom-right"/,
    );
    expect(() => service.setWinampLayout('center')).toThrow(/Winamp mount/);

    const detached = document.createElement('div');
    service.renderWinamp(detached);
    expect(() => service.setWinampLayout('center')).toThrow(/Winamp mount/);

    const zeroSized = document.createElement('div');
    document.body.append(zeroSized);
    containers.push(zeroSized);
    service.renderWinamp(zeroSized);
    expect(() => service.setWinampLayout('center')).toThrow(/Winamp mount/);
    expect(engine.actions).toEqual([]);
  });

  it('opens and closes individual Webamp windows idempotently and reflects them in getState', () => {
    setWindow('equalizer', { open: false });

    service.openWinampWindow('equalizer');
    expect(engine.actions).toEqual([
      { type: 'TOGGLE_WINDOW', windowId: 'equalizer' },
    ]);
    expect(service.getState().winampWindows.equalizer.open).toBe(true);

    service.openWinampWindow('equalizer');
    expect(engine.actions).toHaveLength(1);

    service.closeWinampWindow('equalizer');
    expect(engine.actions[1]).toEqual({
      type: 'CLOSE_WINDOW',
      windowId: 'equalizer',
    });
    expect(service.getState().winampWindows.equalizer.open).toBe(false);

    service.closeWinampWindow('equalizer');
    expect(engine.actions).toHaveLength(2);
  });

  it('rejects unknown Webamp window ids for open and close descriptively', () => {
    expect(() => service.openWinampWindow('bogus' as never)).toThrow(
      /Unknown Webamp window id "bogus"/,
    );
    expect(() => service.closeWinampWindow('bogus' as never)).toThrow(
      /Unknown Webamp window id "bogus"/,
    );
    expect(engine.actions).toEqual([]);
  });

  it('reopens the whole player when opening main after Webamp was closed', () => {
    engine.store.getState().display.closed = true;
    setWindow('main', { open: true });

    service.openWinampWindow('main');

    expect(engine.calls).toEqual(['reopen']);
    expect(engine.store.getState().display.closed).toBe(false);
    expect(engine.actions).toEqual([]);
  });
});

describe('async engine loading and pre-load adapter behavior', () => {
  let resolveEngine!: (engine: FakeEngine) => void;
  let loadCount: number;
  let service: WinampService;
  let adapter: WebampAdapter;
  let deferredEngine: FakeEngine;

  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    loadCount = 0;
    deferredEngine = new FakeEngine();
    const pending = new Promise<FakeEngine>((resolve) => {
      resolveEngine = resolve;
    });
    TestBed.configureTestingModule({
      providers: [
        {
          provide: WEBAMP_ENGINE_LOADER,
          useValue: () => {
            loadCount += 1;
            return pending;
          },
        },
        {
          provide: NowPlayingTransport,
          useValue: new FakeTransport({ silent: true }),
        },
        { provide: MEDIA_SESSION, useValue: new FakeMediaSession() },
      ],
    });
    service = TestBed.inject(WinampService);
    adapter = TestBed.inject(WebampAdapter);
    TestBed.inject(StationLinkService);
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('does not invoke the engine loader during root DI construction and exposes safe pre-load defaults', async () => {
    expect(loadCount).toBe(0);
    expect(adapter.loadedEngine()).toBeNull();
    expect(adapter.selectedStation()).toBeUndefined();
    expect(adapter.currentStation()).toBeUndefined();
    expect(adapter.playlistScrollOffset()).toBe(0);
    expect(adapter.winampWindows()).toEqual(defaultWinampWindows());
    expect(service.getState()).toEqual({
      playbackState: 'none',
      currentStation: null,
      selectedStation: null,
      playlistScrollPosition: 0,
      winampWindows: defaultWinampWindows(),
    });
    expect(await firstValueFrom(service.playbackState$)).toBe('none');
    expect(await firstValueFrom(service.groupSize$)).toBeNull();
    expect(loadCount).toBe(0);
  });

  it('attaches pending store subscribers once the engine resolves and updates groupSize$ and playbackState$', async () => {
    const groups: ({ width: number; height: number } | null)[] = [];
    const sub = service.groupSize$.subscribe((size) => groups.push(size));
    expect(groups).toEqual([null]);

    const ready = service.whenReady();
    expect(loadCount).toBe(1);
    resolveEngine(deferredEngine);
    await ready;
    await Promise.resolve();

    expect(groups.at(-1)).toEqual({ width: 275, height: 116 });
    sub.unsubscribe();
  });

  it('queues renderWinamp and transport commands issued before load and executes them in FIFO order', async () => {
    const mount = document.createElement('div');
    const renderPromise = service.renderWinamp(mount);
    service.playRadio();
    service.next();
    service.stop();

    expect(loadCount).toBe(1);
    expect(deferredEngine.calls).toEqual([]);

    resolveEngine(deferredEngine);
    await renderPromise;
    await Promise.resolve();
    await Promise.resolve();

    expect(deferredEngine.renderTarget).toBe(mount);
    expect(deferredEngine.calls).toEqual([
      'renderInto',
      'reopen',
      'setTracks',
      'play',
      'next',
      'stop',
    ]);
  });

  it('wires selection observers and Escape clearing once the engine attaches', async () => {
    const links = TestBed.inject(StationLinkService);
    expect(links.selectedStation()).toBeUndefined();

    // Pressing Escape before load is a safe no-op.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(loadCount).toBe(0);

    const ready = service.whenReady();
    resolveEngine(deferredEngine);
    await ready;

    const target = Stations.stations[2];
    deferredEngine.clickStation(target);
    expect(links.selectedStation()).toBe(target);
    expect(window.location.pathname).toBe(`/station/${target.slug}`);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(links.selectedStation()).toBeUndefined();
    expect(window.location.pathname).toBe('/');
  });
});
