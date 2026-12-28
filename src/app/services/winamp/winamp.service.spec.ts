import { TestBed } from '@angular/core/testing';
import type Webamp from 'webamp';
import { firstValueFrom } from 'rxjs';
import Stations from '../../data/stations';
import { FakeMediaElement } from '../../../testing/fake-media-element';
import { FakeTransport } from '../../../testing/fake-transport';
import { FakeMediaSession } from '../../../testing/fake-media-session';
import { MEDIA_SESSION } from './media-session';
import { NowPlayingService } from '../now-playing/now-playing.service';
import { NowPlayingTransport } from '../now-playing/transport';
import { WEBAMP_ENGINE, WinampService } from './winamp.service';
import { EngineTrack } from './tune-gate';
import type { EnginePlaybackStatus } from './playback-state';

/**
 * The engine, as far as the wrapper's transport commands reach: the status
 * the guarded verbs read and the verbs they may call. `store.subscribe` and
 * `onTrackDidChange` stand in for the wires the tune gate follows.
 */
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
  private trackCallback: ((track: EngineTrack | null) => void) | undefined;
  private listeners = new Set<() => void>();
  private state: FakeStoreState = initialState();

  getPlayerMediaStatus(): EnginePlaybackStatus {
    return this.status;
  }
  play(): void {
    this.calls.push('play');
  }
  setTracksToPlay(): void {
    this.calls.push('setTracks');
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
      return () => this.listeners.delete(cb);
    },
    dispatch: (action: { type: string; index?: number; position?: number }) =>
      this.dispatch(action),
  };
  private dispatch(action: {
    type: string;
    index?: number;
    position?: number;
  }): void {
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
        const playlistWindow = this.state.windows.genWindows['playlist'];
        playlistWindow.open = !playlistWindow.open;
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
    return () => undefined;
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
        playlist: {
          open: true,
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

  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    engine = new FakeEngine();
    mediaSession = new FakeMediaSession();
    TestBed.configureTestingModule({
      providers: [
        { provide: WEBAMP_ENGINE, useValue: engine },
        // The tune gate follows real wires into Now Playing; only the
        // transport it polls the streams with is a double.
        { provide: NowPlayingTransport, useValue: new FakeTransport() },
        // The adapter writes to this session; the spec fires its handlers.
        { provide: MEDIA_SESSION, useValue: mediaSession },
      ],
    });
    service = TestBed.inject(WinampService);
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

  it('a tune moves the playlist selection and the Station link to the tuned Station', () => {
    const target = Stations.stations[6];
    engine.emitTrack(target.url);
    expect(engine.selectedUrls()).toEqual([target.url]);
    expect(window.location.pathname).toBe(`/station/${target.slug}`);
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

  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    FakeMediaElement.install();
    TestBed.configureTestingModule({
      // No engine double: the factory's construction and playlist fill are
      // part of what is asserted. The only network the tune gate could reach
      // is the transport, which stays a double.
      providers: [
        { provide: NowPlayingTransport, useValue: new FakeTransport() },
      ],
    });
    service = TestBed.inject(WinampService);
  });

  afterEach(() => {
    FakeMediaElement.restore();
    window.history.replaceState(null, '', '/');
  });

  it('constructing the player performs no media request, lists every Station, and leaves no row reading as current', async () => {
    expect(FakeMediaElement.requests).toEqual([]);
    const engine = TestBed.inject(WEBAMP_ENGINE);
    expect(engine.getPlaylistTracks().length).toBe(Stations.stations.length);
    // The listener's own surfaces: nothing plays, and Now Playing carries no
    // reading — no row is current until a gesture tunes one.
    expect(await firstValueFrom(service.playbackState$)).toBe('none');
    expect(
      await firstValueFrom(TestBed.inject(NowPlayingService).nowPlaying$),
    ).toBe(undefined);
  });

  it('the playlist repeats, so Next on the last Station wraps rather than ending the broadcast', () => {
    expect(TestBed.inject(WEBAMP_ENGINE).isRepeatEnabled()).toBe(true);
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

  beforeEach(() => {
    window.history.replaceState(null, '', `/station/${shared.slug}`);
    FakeMediaElement.install();
    TestBed.configureTestingModule({
      providers: [
        { provide: NowPlayingTransport, useValue: new FakeTransport() },
      ],
    });
    service = TestBed.inject(WinampService);
    engine = TestBed.inject(WEBAMP_ENGINE);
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

  it('reveals a Station deep in the playlist by scrolling to its row', () => {
    const last = Stations.stations[Stations.stations.length - 1];
    expect(last.slug).not.toBe(shared.slug);
    TestBed.resetTestingModule();
    window.history.replaceState(null, '', `/station/${last.slug}`);
    TestBed.configureTestingModule({
      providers: [
        { provide: NowPlayingTransport, useValue: new FakeTransport() },
      ],
    });
    TestBed.inject(WinampService);
    const fresh = TestBed.inject(WEBAMP_ENGINE);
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
