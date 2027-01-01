import Stations, { type Station } from '../../data/stations';
import type { Engine } from './engine';
import { WebampAdapter, visiblePlaylistRows } from './webamp-adapter';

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

interface DispatchedAction {
  type: string;
  index?: number;
  position?: number;
  positions?: Record<string, { x: number; y: number }>;
  absolute?: boolean;
  windowId?: string;
}

function createInitialState(
  stations: readonly Station[] = Stations.stations,
): FakeStoreState {
  return {
    playlist: {
      trackOrder: stations.map((_station, index) => index),
      currentTrack: null,
      lastSelectedIndex: null,
      selectedTracks: [],
    },
    tracks: Object.fromEntries(
      stations.map((station, index) => [String(index), { url: station.url }]),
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

class FakeEngine {
  mediaStatus = 'STOPPED';
  reopenCalls = 0;
  playCalls = 0;
  actions: DispatchedAction[] = [];
  subscribeCalls = 0;
  unsubscribeCalls = 0;
  state: FakeStoreState;

  private readonly listeners = new Set<() => void>();

  constructor(stations: readonly Station[] = Stations.stations) {
    this.state = createInitialState(stations);
  }

  get subscriberCount(): number {
    return this.listeners.size;
  }

  getPlayerMediaStatus(): string {
    return this.mediaStatus;
  }

  reopen(): void {
    this.reopenCalls += 1;
    this.state.display.closed = false;
    if (this.mediaStatus === 'CLOSED') {
      this.mediaStatus = 'STOPPED';
    }
  }

  play(): void {
    this.playCalls += 1;
  }

  setCurrentTrack(id: number): void {
    this.state.playlist.currentTrack = id;
    this.notify();
  }

  setTracksToPlay(): void {}

  notify(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }

  readonly store = {
    getState: () => this.state,
    subscribe: (cb: () => void) => {
      this.subscribeCalls += 1;
      this.listeners.add(cb);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        this.unsubscribeCalls += 1;
        this.listeners.delete(cb);
      };
    },
    dispatch: (action: DispatchedAction) => {
      this.actions.push({ ...action });
      const { playlist } = this.state;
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
          const target = action.windowId
            ? this.state.windows.genWindows[action.windowId]
            : undefined;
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
          for (const [id, position] of Object.entries(action.positions ?? {})) {
            const target = this.state.windows.genWindows[id];
            if (target) {
              target.position = { x: position.x, y: position.y };
            }
          }
          break;
        }
      }
      this.notify();
    },
  };
}

const UNKNOWN_STATION: Station = {
  metaData: { artist: 'Unknown', title: 'Ghost FM' },
  url: 'https://unknown.example.test/stream',
  slug: 'unknown-ghost-fm',
  duration: 5999,
};

async function createAdapter(
  stations: readonly Station[] = Stations.stations,
) {
  const engine = new FakeEngine(stations);
  const adapter = new WebampAdapter(() =>
    Promise.resolve(engine as unknown as Engine),
  );
  await adapter.whenReady();
  return { engine, adapter };
}

describe('WebampAdapter', () => {
  describe('store lifecycle and unsubscribed fallback reads', () => {
    it('reads selectedStation and currentStation directly from the store before subscribing', async () => {
      const { engine, adapter } = await createAdapter();
      const first = Stations.stations[0];
      const second = Stations.stations[1];

      expect(engine.subscriberCount).toBe(0);
      expect(adapter.selectedStation()).toBeUndefined();
      expect(adapter.currentStation()).toBeUndefined();

      engine.state.playlist.selectedTracks = [1];
      engine.state.playlist.lastSelectedIndex = 1;
      engine.state.playlist.currentTrack = 0;

      expect(adapter.selectedStation()).toBe(second);
      expect(adapter.currentStation()).toBe(first);
      expect(engine.subscribeCalls).toBe(0);
    });

    it('shares one store subscription across mixed listeners and unsubscribes only when the last listener detaches', async () => {
      const { engine, adapter } = await createAdapter();
      let selectionEvents = 0;
      let currentEvents = 0;

      const unsubSelection = adapter.observeSelection(() => {
        selectionEvents += 1;
      });
      expect(engine.subscribeCalls).toBe(1);
      expect(engine.subscriberCount).toBe(1);

      const unsubCurrent = adapter.observeCurrentTrack(() => {
        currentEvents += 1;
      });
      expect(engine.subscribeCalls).toBe(1);
      expect(engine.subscriberCount).toBe(1);

      engine.state.playlist.selectedTracks = [0];
      engine.state.playlist.lastSelectedIndex = 0;
      engine.state.playlist.currentTrack = 1;
      engine.notify();

      expect(selectionEvents).toBe(1);
      expect(currentEvents).toBe(1);
      expect(adapter.selectedStation()).toBe(Stations.stations[0]);
      expect(adapter.currentStation()).toBe(Stations.stations[1]);

      // Detaching one listener keeps the shared store subscription alive.
      unsubSelection();
      expect(engine.subscriberCount).toBe(1);
      expect(engine.unsubscribeCalls).toBe(0);

      engine.state.playlist.currentTrack = 2;
      engine.notify();
      expect(currentEvents).toBe(2);
      expect(adapter.currentStation()).toBe(Stations.stations[2]);

      // Detaching the final listener tears down the store subscription.
      unsubCurrent();
      expect(engine.subscriberCount).toBe(0);
      expect(engine.unsubscribeCalls).toBe(1);
    });

    it('falls back to live store reads after stopStoreSubscriptionIfIdle runs', async () => {
      const { engine, adapter } = await createAdapter();
      const unsubSelection = adapter.observeSelection(() => {});
      const unsubCurrent = adapter.observeCurrentTrack(() => {});

      engine.state.playlist.selectedTracks = [0];
      engine.state.playlist.lastSelectedIndex = 0;
      engine.state.playlist.currentTrack = 0;
      engine.notify();

      unsubSelection();
      unsubCurrent();
      expect(engine.subscriberCount).toBe(0);

      // Mutate store without firing listeners; unsubscribed reads must reflect live state.
      engine.state.playlist.selectedTracks = [3];
      engine.state.playlist.lastSelectedIndex = 3;
      engine.state.playlist.currentTrack = 4;

      expect(adapter.selectedStation()).toBe(Stations.stations[3]);
      expect(adapter.currentStation()).toBe(Stations.stations[4]);

      // Re-subscribing later attaches a fresh store subscription.
      const unsubAgain = adapter.observeSelection(() => {});
      expect(engine.subscribeCalls).toBe(2);
      expect(engine.subscriberCount).toBe(1);
      expect(adapter.selectedStation()).toBe(Stations.stations[3]);
      unsubAgain();
      expect(engine.subscriberCount).toBe(0);
    });
  });

  describe('idempotency guards', () => {
    it('selectStation is a no-op when the station is already the sole selected track', async () => {
      const { engine, adapter } = await createAdapter();
      const station = Stations.stations[2];

      engine.state.playlist.selectedTracks = [2];
      engine.state.playlist.lastSelectedIndex = 2;

      adapter.selectStation(station);

      expect(engine.actions).toEqual([]);
    });

    it('selectStation is a no-op for an unknown station not in the playlist', async () => {
      const { engine, adapter } = await createAdapter();

      adapter.selectStation(UNKNOWN_STATION);

      expect(engine.actions).toEqual([]);
    });

    it('selectStation dispatches CLICKED_TRACK when narrowing a multi-selection to the active station', async () => {
      const { engine, adapter } = await createAdapter();
      const station = Stations.stations[2];

      engine.state.playlist.selectedTracks = [1, 2];
      engine.state.playlist.lastSelectedIndex = 2;

      adapter.selectStation(station);

      expect(engine.actions).toEqual([{ type: 'CLICKED_TRACK', index: 2 }]);
    });

    it('clearSelection is a no-op when no tracks are selected and dispatches SELECT_ZERO otherwise', async () => {
      const { engine, adapter } = await createAdapter();

      adapter.clearSelection();
      expect(engine.actions).toEqual([]);

      engine.state.playlist.selectedTracks = [0];
      adapter.clearSelection();
      expect(engine.actions).toEqual([{ type: 'SELECT_ZERO' }]);
    });

    it('dispatchPositions is a no-op for an empty map and dispatches UPDATE_WINDOW_POSITIONS otherwise', async () => {
      const { engine, adapter } = await createAdapter();

      adapter.dispatchPositions({});
      expect(engine.actions).toEqual([]);

      const positions = { main: { x: 10, y: 20 } };
      adapter.dispatchPositions(positions);
      expect(engine.actions).toEqual([
        {
          type: 'UPDATE_WINDOW_POSITIONS',
          positions,
          absolute: true,
        },
      ]);
    });
  });

  describe('multi-selection fallbacks', () => {
    it('readDeliberateSelection falls back to lastSelectedIndex when lastActedTrackId leaves selectedTracks', async () => {
      const { engine, adapter } = await createAdapter();
      const unsub = adapter.observeSelection(() => {});

      // Establish lastActedTrackId = 1 while subscribed.
      engine.state.playlist.selectedTracks = [1];
      engine.state.playlist.lastSelectedIndex = 1;
      engine.notify();
      expect(adapter.selectedStation()).toBe(Stations.stations[1]);

      // Unsubscribe so lastActedTrackId remains stale (1), then remove 1 from selectedTracks.
      unsub();
      engine.state.playlist.selectedTracks = [0, 2];
      engine.state.playlist.lastSelectedIndex = 0;

      expect(adapter.selectedStation()).toBe(Stations.stations[0]);
    });

    it('readDeliberateSelection falls back to the last selected track when neither lastActedTrackId nor anchor is selected', async () => {
      const { engine, adapter } = await createAdapter();
      const unsub = adapter.observeSelection(() => {});

      engine.state.playlist.selectedTracks = [1];
      engine.state.playlist.lastSelectedIndex = 1;
      engine.notify();
      unsub();

      // Neither lastActedTrackId (1) nor lastSelectedIndex (1) is in selectedTracks.
      engine.state.playlist.selectedTracks = [0, 3];
      engine.state.playlist.lastSelectedIndex = 1;
      expect(adapter.selectedStation()).toBe(Stations.stations[3]);

      // Also falls back to lastSelectedId when lastSelectedIndex is null.
      engine.state.playlist.lastSelectedIndex = null;
      expect(adapter.selectedStation()).toBe(Stations.stations[3]);
    });

    it('updateLastActed falls back to the last remaining selected track when Ctrl-click deselects the anchor', async () => {
      const { engine, adapter } = await createAdapter();
      const observed: (Station | undefined)[] = [];
      const unsub = adapter.observeSelection(() => {
        observed.push(adapter.selectedStation());
      });

      // Select rows 0, 1, 2 with anchor at 2.
      engine.state.playlist.selectedTracks = [0, 1, 2];
      engine.state.playlist.lastSelectedIndex = 2;
      engine.notify();
      expect(adapter.selectedStation()).toBe(Stations.stations[2]);

      // Ctrl-click row 1 to deselect it: lastSelectedIndex moves to 1, which is no longer selected.
      engine.state.playlist.selectedTracks = [0, 2];
      engine.state.playlist.lastSelectedIndex = 1;
      engine.notify();
      expect(adapter.selectedStation()).toBe(Stations.stations[2]);

      // Ctrl-click row 2 to deselect it while rows 0 and 3 remain selected: falls back to last selected (3).
      engine.state.playlist.selectedTracks = [0, 3];
      engine.state.playlist.lastSelectedIndex = 2;
      engine.notify();
      expect(adapter.selectedStation()).toBe(Stations.stations[3]);
      expect(observed).toEqual([Stations.stations[2], Stations.stations[3]]);

      unsub();
    });
  });

  describe('playlist reopen and reveal bounds', () => {
    it('open dispatches TOGGLE_WINDOW for playlist when genWindows.playlist.open is false', async () => {
      const { engine, adapter } = await createAdapter();
      engine.state.windows.genWindows['playlist'].open = false;

      adapter.open();

      expect(engine.reopenCalls).toBe(0);
      expect(engine.actions).toEqual([
        { type: 'TOGGLE_WINDOW', windowId: 'playlist' },
      ]);
      expect(engine.state.windows.genWindows['playlist'].open).toBe(true);
    });

    it('open reopens a closed player and reopens a closed playlist window', async () => {
      const { engine, adapter } = await createAdapter();
      engine.state.display.closed = true;
      engine.mediaStatus = 'CLOSED';
      engine.state.windows.genWindows['playlist'].open = false;

      adapter.open();

      expect(engine.reopenCalls).toBe(1);
      expect(engine.actions).toEqual([
        { type: 'TOGGLE_WINDOW', windowId: 'playlist' },
      ]);
      expect(engine.state.display.closed).toBe(false);
      expect(engine.state.windows.genWindows['playlist'].open).toBe(true);
    });

    it('open is a no-op when both player and playlist window are already open', async () => {
      const { engine, adapter } = await createAdapter();

      adapter.open();

      expect(engine.reopenCalls).toBe(0);
      expect(engine.actions).toEqual([]);
    });

    it('reveal returns early for an unknown station', async () => {
      const { engine, adapter } = await createAdapter();

      adapter.reveal(UNKNOWN_STATION);

      expect(engine.actions).toEqual([]);
    });

    it('reveal returns early when playlist overflow is zero', async () => {
      const fewStations = Stations.stations.slice(0, visiblePlaylistRows(0));
      const { engine, adapter } = await createAdapter(fewStations);

      adapter.reveal(fewStations[fewStations.length - 1]);

      expect(engine.actions).toEqual([]);
    });

    it('reveal returns early when the target row is already visible', async () => {
      const { engine, adapter } = await createAdapter();
      // With sizeY = 0, visible rows are indices 0..3 at offset 0.
      adapter.reveal(Stations.stations[2]);
      expect(engine.actions).toEqual([]);

      // Scroll to row 6 (visible rows 6..9), then reveal row 8: already visible.
      const overflow = Stations.stations.length - visiblePlaylistRows(0);
      engine.state.display.playlistScrollPosition = (6 / overflow) * 100;
      adapter.reveal(Stations.stations[8]);
      expect(engine.actions).toEqual([]);
    });

    it('visiblePlaylistRows computes rows for zero and non-zero sizeY segments', () => {
      expect(visiblePlaylistRows(0)).toBe(4);
      expect(visiblePlaylistRows(1)).toBe(6);
      expect(visiblePlaylistRows(2)).toBe(8);
      expect(visiblePlaylistRows(3)).toBe(11);
      expect(visiblePlaylistRows(4)).toBe(13);
    });

    it('reveal scrolls using non-zero sizeY bounds and respects expanded visibility', async () => {
      const { engine, adapter } = await createAdapter();
      const sizeY = 2; // 8 visible rows
      const visible = visiblePlaylistRows(sizeY);
      const trackCount = Stations.stations.length;
      const overflow = trackCount - visible;
      engine.state.windows.genWindows['playlist'].size = [0, sizeY];

      // Row 7 is within [0, 8), so it is already visible at sizeY = 2.
      adapter.reveal(Stations.stations[visible - 1]);
      expect(engine.actions).toEqual([]);

      // Row 8 is just below the viewport, so reveal scrolls to offset 8.
      const targetIndex = visible;
      const expectedPosition =
        (Math.min(overflow, targetIndex) / overflow) * 100;
      adapter.reveal(Stations.stations[targetIndex]);

      expect(engine.actions).toEqual([
        {
          type: 'SET_PLAYLIST_SCROLL_POSITION',
          position: expectedPosition,
        },
      ]);
      expect(adapter.playlistScrollOffset()).toBe(
        Math.min(overflow, targetIndex),
      );
    });
  });
});
