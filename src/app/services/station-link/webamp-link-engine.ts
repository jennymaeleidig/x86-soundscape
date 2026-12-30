import type { Action, AppState } from 'webamp';
import type { Station } from '../../data/stations';
import {
  clampPlaylistScrollOffset,
  maxPlaylistScrollOffset,
  playlistScrollOffsetForPosition,
  playlistScrollPositionForOffset,
  visiblePlaylistRows,
} from '../winamp/playlist-scroll';
import type { StationLinkEngine } from './station-link';

/** The slice of Webamp the Station link wiring reads and drives. */
export interface StationLinkWebamp {
  store: {
    getState(): AppState;
    subscribe(cb: () => void): () => void;
    dispatch(action: Action): unknown;
  };
  getPlayerMediaStatus(): string;
  reopen(): void;
}

function stationForTrackId(
  state: AppState,
  trackId: number | undefined,
  byUrl: ReadonlyMap<string, Station>,
): Station | undefined {
  if (trackId == null) {
    return undefined;
  }
  const url = state.tracks[String(trackId)]?.url;
  return url == null ? undefined : byUrl.get(url);
}

function playlistIndexFor(
  state: AppState,
  station: Station,
  byUrl: ReadonlyMap<string, Station>,
): number {
  return state.playlist.trackOrder.findIndex(
    (id) => stationForTrackId(state, id, byUrl) === station,
  );
}

function sameIds(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

function lastSelectedId(selectedTracks: readonly number[]): number | undefined {
  return selectedTracks[selectedTracks.length - 1];
}

/**
 * The Webamp-backed engine surface. Selection is the engine store's own
 * playlist selection — not its current track — so selecting never buffers or
 * requests a stream. The store is the one authority for both selection and
 * the tuned track, and its subscription is held only while someone observes.
 */
export function webampLinkEngine(
  webamp: StationLinkWebamp,
  stations: readonly Station[],
): StationLinkEngine {
  const byUrl = new Map(stations.map((station) => [station.url, station]));
  const selectionListeners = new Set<() => void>();
  const currentListeners = new Set<() => void>();

  let unsubscribeStore: (() => void) | undefined;
  let prevSelected: number[] = [];
  let prevLastSelectedIndex: number | null = null;
  let lastActedTrackId: number | undefined;
  let selected: Station | undefined;
  let current: Station | undefined;

  function readDeliberateSelection(state: AppState): number | undefined {
    const { selectedTracks, trackOrder, lastSelectedIndex } = state.playlist;
    if (selectedTracks.length === 0) {
      return undefined;
    }
    if (selectedTracks.length === 1) {
      return selectedTracks[0];
    }
    if (lastActedTrackId != null && selectedTracks.includes(lastActedTrackId)) {
      return lastActedTrackId;
    }
    if (lastSelectedIndex != null) {
      const anchoredId = trackOrder[lastSelectedIndex];
      if (anchoredId != null && selectedTracks.includes(anchoredId)) {
        return anchoredId;
      }
    }
    return lastSelectedId(selectedTracks);
  }

  function updateLastActed(state: AppState): void {
    const { selectedTracks, lastSelectedIndex, trackOrder } = state.playlist;
    const selectionChanged = !sameIds(prevSelected, selectedTracks);
    const indexChanged = prevLastSelectedIndex !== lastSelectedIndex;
    if (!selectionChanged && !indexChanged) {
      return;
    }
    if (selectedTracks.length === 0) {
      lastActedTrackId = undefined;
    } else if (indexChanged && lastSelectedIndex != null) {
      const clickedId = trackOrder[lastSelectedIndex];
      lastActedTrackId =
        clickedId != null && selectedTracks.includes(clickedId)
          ? clickedId
          : lastSelectedId(selectedTracks);
    } else if (selectedTracks.length > 1) {
      // Shift-click leaves lastSelectedIndex on the anchor; the acted-on row
      // is the opposite endpoint of the selected range.
      const indices = selectedTracks
        .map((id) => trackOrder.indexOf(id))
        .filter((index) => index >= 0)
        .sort((a, b) => a - b);
      const start = indices[0] ?? 0;
      const end = indices[indices.length - 1] ?? start;
      const anchor = lastSelectedIndex ?? start;
      const clicked = anchor === start ? end : start;
      lastActedTrackId = trackOrder[clicked] ?? lastSelectedId(selectedTracks);
    } else {
      lastActedTrackId = lastSelectedId(selectedTracks);
    }
    prevSelected = [...selectedTracks];
    prevLastSelectedIndex = lastSelectedIndex;
  }

  function readCurrent(state: AppState): Station | undefined {
    return stationForTrackId(
      state,
      state.playlist.currentTrack ?? undefined,
      byUrl,
    );
  }

  function refresh(): void {
    const state = webamp.store.getState();
    updateLastActed(state);
    const nextSelected = stationForTrackId(
      state,
      readDeliberateSelection(state),
      byUrl,
    );
    if (nextSelected !== selected) {
      selected = nextSelected;
      for (const cb of [...selectionListeners]) {
        cb();
      }
    }
    const nextCurrent = readCurrent(state);
    if (nextCurrent !== current) {
      current = nextCurrent;
      for (const cb of [...currentListeners]) {
        cb();
      }
    }
  }

  function startStoreSubscription(): void {
    if (unsubscribeStore) {
      return;
    }
    const state = webamp.store.getState();
    prevSelected = [...state.playlist.selectedTracks];
    prevLastSelectedIndex = state.playlist.lastSelectedIndex;
    lastActedTrackId = readDeliberateSelection(state);
    selected = stationForTrackId(state, lastActedTrackId, byUrl);
    current = readCurrent(state);
    unsubscribeStore = webamp.store.subscribe(refresh);
  }

  function stopStoreSubscriptionIfIdle(): void {
    if (selectionListeners.size > 0 || currentListeners.size > 0) {
      return;
    }
    unsubscribeStore?.();
    unsubscribeStore = undefined;
  }

  function knownSelection(): Station | undefined {
    if (unsubscribeStore) {
      return selected;
    }
    const state = webamp.store.getState();
    return stationForTrackId(state, readDeliberateSelection(state), byUrl);
  }

  function knownCurrent(): Station | undefined {
    if (unsubscribeStore) {
      return current;
    }
    return readCurrent(webamp.store.getState());
  }

  return {
    selectedStation: knownSelection,
    currentStation: knownCurrent,

    selectStation(station: Station): void {
      const state = webamp.store.getState();
      if (
        state.playlist.selectedTracks.length === 1 &&
        knownSelection() === station
      ) {
        return;
      }
      const index = playlistIndexFor(state, station, byUrl);
      if (index < 0) {
        return;
      }
      webamp.store.dispatch({ type: 'CLICKED_TRACK', index });
    },

    playlistTrackId(station: Station): number | undefined {
      const state = webamp.store.getState();
      const index = playlistIndexFor(state, station, byUrl);
      return index >= 0 ? state.playlist.trackOrder[index] : undefined;
    },

    clearSelection(): void {
      if (webamp.store.getState().playlist.selectedTracks.length === 0) {
        return;
      }
      webamp.store.dispatch({ type: 'SELECT_ZERO' });
    },

    observeSelection(cb: () => void): () => void {
      selectionListeners.add(cb);
      startStoreSubscription();
      return () => {
        selectionListeners.delete(cb);
        stopStoreSubscriptionIfIdle();
      };
    },

    observeCurrentTrack(cb: () => void): () => void {
      currentListeners.add(cb);
      startStoreSubscription();
      return () => {
        currentListeners.delete(cb);
        stopStoreSubscriptionIfIdle();
      };
    },

    open(): void {
      const state = webamp.store.getState();
      if (webamp.getPlayerMediaStatus() === 'CLOSED' || state.display.closed) {
        webamp.reopen();
      }
      const playlistWindow =
        webamp.store.getState().windows.genWindows['playlist'];
      if (playlistWindow && !playlistWindow.open) {
        webamp.store.dispatch({
          type: 'TOGGLE_WINDOW',
          windowId: 'playlist',
        });
      }
    },

    reveal(station: Station): void {
      const state = webamp.store.getState();
      const index = playlistIndexFor(state, station, byUrl);
      if (index < 0) {
        return;
      }
      const trackCount = state.playlist.trackOrder.length;
      const playlistWindow = state.windows.genWindows['playlist'];
      const sizeY = playlistWindow ? playlistWindow.size[1] : 0;
      const visible = visiblePlaylistRows(sizeY);
      const overflow = maxPlaylistScrollOffset(trackCount, sizeY);
      if (overflow === 0) {
        return;
      }
      const offset = playlistScrollOffsetForPosition(
        state.display.playlistScrollPosition,
        trackCount,
        sizeY,
      );
      if (index >= offset && index < offset + visible) {
        return;
      }
      const targetOffset = clampPlaylistScrollOffset(index, trackCount, sizeY);
      webamp.store.dispatch({
        type: 'SET_PLAYLIST_SCROLL_POSITION',
        position: playlistScrollPositionForOffset(
          targetOffset,
          trackCount,
          sizeY,
        ),
      });
    },
  };
}
