import { Inject, Injectable } from '@angular/core';
import type { AppState } from 'webamp';
import Stations, { type Station } from '../../data/stations';
import type { StationLinkEngine } from '../station-link/station-link';
import { WEBAMP_ENGINE_LOADER } from './engine';
import type { Engine, EngineLoader } from './engine';
import type { EnginePlaybackStatus } from './playback-state';
import {
  WINAMP_WINDOW_IDS,
  defaultWinampWindows,
  type WinampLayout,
  type WinampPoint,
  type WinampPositionMap,
  type WinampWindowId,
  type WinampWindowsState,
} from './layout';
import {
  emptyWindowBox,
  groupSize$ as groupSizeSource,
  unionBounds,
  windowPixelSize,
  type GroupSize,
  type WindowBox,
} from './group-size';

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

interface PendingStoreSubscriber {
  onChange: () => void;
  unsubscribe: (() => void) | null;
}

/**
 * One adapter over the Webamp store: it owns the store protocol (window
 * geometry, playlist reads and scroll, Station ↔ track identity) and exposes
 * it in the domain's language. WinampService and StationLinkService both
 * reach Webamp through here, so the store's shape stays inside one module.
 */
@Injectable({ providedIn: 'root' })
export class WebampAdapter implements StationLinkEngine {
  private readonly byUrl = new Map(
    Stations.stations.map((station) => [station.url, station]),
  );
  private readonly selectionListeners = new Set<() => void>();
  private readonly currentListeners = new Set<() => void>();
  private readonly pendingStoreSubscribers = new Set<PendingStoreSubscriber>();
  private webamp: Engine | null = null;
  private enginePromise: Promise<Engine> | null = null;
  private unsubscribeStore: (() => void) | undefined;
  private prevSelected: number[] = [];
  private prevLastSelectedIndex: number | null = null;
  private lastActedTrackId: number | undefined;
  private selected: Station | undefined;
  private current: Station | undefined;

  constructor(
    @Inject(WEBAMP_ENGINE_LOADER) private readonly loadEngine: EngineLoader,
  ) {}

  /** Returns the loaded engine if already attached, or `null` before load. */
  loadedEngine(): Engine | null {
    return this.webamp;
  }

  /**
   * Loads the engine once on demand, attaches any pending store subscribers
   * and selection/current observers, and resolves to the engine instance.
   */
  whenReady(): Promise<Engine> {
    if (this.webamp) {
      return Promise.resolve(this.webamp);
    }
    if (!this.enginePromise) {
      this.enginePromise = this.loadEngine().then(
        (engine) => this.attachEngine(engine),
        (error: unknown) => {
          this.enginePromise = null;
          throw error;
        },
      );
    }
    return this.enginePromise;
  }

  /** The engine's current playback status, defaulting to `'STOPPED'` before load. */
  playerMediaStatus(): EnginePlaybackStatus {
    return this.webamp ? this.webamp.getPlayerMediaStatus() : 'STOPPED';
  }

  /** Subscribes to engine store changes without exposing the store. */
  subscribe(onChange: () => void): () => void {
    if (this.webamp) {
      return this.webamp.store.subscribe(onChange);
    }
    const entry: PendingStoreSubscriber = { onChange, unsubscribe: null };
    this.pendingStoreSubscribers.add(entry);
    return () => {
      this.pendingStoreSubscribers.delete(entry);
      entry.unsubscribe?.();
      entry.unsubscribe = null;
    };
  }

  /** The open-window group size, read from the store inside the adapter. */
  groupSize$() {
    return groupSizeSource({
      windows: () => this.storeWindows(),
      doubled: () => this.isDoubleSize(),
      subscribe: (onChange) => this.subscribe(onChange),
    });
  }

  /** Tunes a Station in place: reopen, select its row, play. */
  tune(station: Station): void {
    if (!this.webamp) {
      return;
    }
    this.webamp.reopen();
    const trackId = this.playlistTrackId(station);
    if (trackId != null) {
      this.webamp.setCurrentTrack(trackId);
    }
    this.webamp.play();
  }

  /** Loads the whole playlist and plays it, with no Station selected. */
  playAll(stations: readonly Station[]): void {
    if (!this.webamp) {
      return;
    }
    this.webamp.reopen();
    this.webamp.setTracksToPlay([...stations]);
    this.webamp.play();
  }

  // --- StationLinkEngine ---

  selectedStation(): Station | undefined {
    if (this.unsubscribeStore) {
      return this.selected;
    }
    if (!this.webamp) {
      return undefined;
    }
    const state = this.webamp.store.getState();
    return stationForTrackId(
      state,
      this.readDeliberateSelection(state),
      this.byUrl,
    );
  }

  currentStation(): Station | undefined {
    if (this.unsubscribeStore) {
      return this.current;
    }
    if (!this.webamp) {
      return undefined;
    }
    return this.readCurrent(this.webamp.store.getState());
  }

  selectStation(station: Station): void {
    if (!this.webamp) {
      return;
    }
    const state = this.webamp.store.getState();
    if (
      state.playlist.selectedTracks.length === 1 &&
      this.selectedStation() === station
    ) {
      return;
    }
    const index = playlistIndexFor(state, station, this.byUrl);
    if (index < 0) {
      return;
    }
    this.webamp.store.dispatch({ type: 'CLICKED_TRACK', index });
  }

  playlistTrackId(station: Station): number | undefined {
    if (!this.webamp) {
      return undefined;
    }
    const state = this.webamp.store.getState();
    const index = playlistIndexFor(state, station, this.byUrl);
    return index >= 0 ? state.playlist.trackOrder[index] : undefined;
  }

  clearSelection(): void {
    if (
      !this.webamp ||
      this.webamp.store.getState().playlist.selectedTracks.length === 0
    ) {
      return;
    }
    this.webamp.store.dispatch({ type: 'SELECT_ZERO' });
  }

  observeSelection(cb: () => void): () => void {
    this.selectionListeners.add(cb);
    this.startStoreSubscription();
    return () => {
      this.selectionListeners.delete(cb);
      this.stopStoreSubscriptionIfIdle();
    };
  }

  observeCurrentTrack(cb: () => void): () => void {
    this.currentListeners.add(cb);
    this.startStoreSubscription();
    return () => {
      this.currentListeners.delete(cb);
      this.stopStoreSubscriptionIfIdle();
    };
  }

  open(): void {
    if (!this.webamp) {
      return;
    }
    const state = this.webamp.store.getState();
    if (
      this.webamp.getPlayerMediaStatus() === 'CLOSED' ||
      state.display.closed
    ) {
      this.webamp.reopen();
    }
    const playlistWindow =
      this.webamp.store.getState().windows.genWindows['playlist'];
    if (playlistWindow && !playlistWindow.open) {
      this.webamp.store.dispatch({
        type: 'TOGGLE_WINDOW',
        windowId: 'playlist',
      });
    }
  }

  reveal(station: Station): void {
    if (!this.webamp) {
      return;
    }
    const state = this.webamp.store.getState();
    const index = playlistIndexFor(state, station, this.byUrl);
    if (index < 0) {
      return;
    }
    const trackCount = state.playlist.trackOrder.length;
    const sizeY = this.playlistSizeY(state);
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
    this.webamp.store.dispatch({
      type: 'SET_PLAYLIST_SCROLL_POSITION',
      position: playlistScrollPositionForOffset(
        targetOffset,
        trackCount,
        sizeY,
      ),
    });
  }

  // --- Playlist scroll ---

  playlistScrollOffset(): number {
    if (!this.webamp) {
      return 0;
    }
    const state = this.webamp.store.getState();
    return playlistScrollOffsetForPosition(
      state.display.playlistScrollPosition,
      state.playlist.trackOrder.length,
      this.playlistSizeY(state),
    );
  }

  setPlaylistScroll(position: number): void {
    if (!Number.isInteger(position)) {
      throw new Error('setPlaylistScroll: position must be an integer');
    }
    if (!this.webamp) {
      return;
    }
    const state = this.webamp.store.getState();
    const trackCount = state.playlist.trackOrder.length;
    const sizeY = this.playlistSizeY(state);
    const offset = clampPlaylistScrollOffset(position, trackCount, sizeY);
    this.webamp.store.dispatch({
      type: 'SET_PLAYLIST_SCROLL_POSITION',
      position: playlistScrollPositionForOffset(offset, trackCount, sizeY),
    });
  }

  scrollPlaylist(delta: number): void {
    if (!Number.isInteger(delta)) {
      throw new Error('scrollPlaylist: delta must be an integer');
    }
    if (!this.webamp) {
      return;
    }
    this.setPlaylistScroll(this.playlistScrollOffset() + delta);
  }

  // --- Windows ---

  private storeWindows() {
    return this.webamp ? this.webamp.store.getState().windows.genWindows : {};
  }

  isDoubleSize(): boolean {
    return this.webamp ? this.webamp.store.getState().display.doubled : false;
  }

  isClosed(): boolean {
    return this.webamp ? this.webamp.store.getState().display.closed : false;
  }

  winampWindows(): WinampWindowsState {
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

  windowSizes(): Record<WinampWindowId, GroupSize> {
    const windows = this.storeWindows();
    const doubled = this.isDoubleSize();
    const sizes = {} as Record<WinampWindowId, GroupSize>;
    for (const id of WINAMP_WINDOW_IDS) {
      const stored = windows[id];
      const box: WindowBox = stored ?? emptyWindowBox();
      sizes[id] = windowPixelSize(box, doubled);
    }
    return sizes;
  }

  setWindowOpen(id: WinampWindowId, open: boolean): void {
    if (!this.webamp) return;
    if (this.storeWindows()[id]?.open === open) return;
    this.webamp.store.dispatch({
      type: open ? 'TOGGLE_WINDOW' : 'CLOSE_WINDOW',
      windowId: id,
    });
  }

  dispatchPositions(positions: WinampPositionMap): void {
    if (!this.webamp || Object.keys(positions).length === 0) return;
    this.webamp.store.dispatch({
      type: 'UPDATE_WINDOW_POSITIONS',
      positions,
      absolute: true,
    });
  }

  stackedPositions(): Record<WinampWindowId, WinampPoint> {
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

  setLayout(layout: WinampLayout, mount: HTMLElement | null): void {
    if (layout === 'top-left') {
      this.dispatchPositions(this.stackedPositions());
      return;
    }
    if (layout === 'center') {
      this.dispatchPositions(this.centredPositions(mount));
      return;
    }
    this.dispatchPositions(layout);
  }

  private centredPositions(mount: HTMLElement | null): WinampPositionMap {
    const rect = mount?.isConnected ? mount.getBoundingClientRect() : null;
    if (!rect || !(rect.width > 0 && rect.height > 0)) {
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

  // --- Store subscription internals ---

  private playlistSizeY(state: AppState): number {
    return state.windows.genWindows['playlist']?.size[1] ?? 0;
  }

  private readDeliberateSelection(state: AppState): number | undefined {
    const { selectedTracks, trackOrder, lastSelectedIndex } = state.playlist;
    if (selectedTracks.length === 0) {
      return undefined;
    }
    if (selectedTracks.length === 1) {
      return selectedTracks[0];
    }
    if (
      this.lastActedTrackId != null &&
      selectedTracks.includes(this.lastActedTrackId)
    ) {
      return this.lastActedTrackId;
    }
    if (lastSelectedIndex != null) {
      const anchoredId = trackOrder[lastSelectedIndex];
      if (anchoredId != null && selectedTracks.includes(anchoredId)) {
        return anchoredId;
      }
    }
    return lastSelectedId(selectedTracks);
  }

  private updateLastActed(state: AppState): void {
    const { selectedTracks, lastSelectedIndex, trackOrder } = state.playlist;
    const selectionChanged = !sameIds(this.prevSelected, selectedTracks);
    const indexChanged = this.prevLastSelectedIndex !== lastSelectedIndex;
    if (!selectionChanged && !indexChanged) {
      return;
    }
    if (selectedTracks.length === 0) {
      this.lastActedTrackId = undefined;
    } else if (indexChanged && lastSelectedIndex != null) {
      const clickedId = trackOrder[lastSelectedIndex];
      this.lastActedTrackId =
        clickedId != null && selectedTracks.includes(clickedId)
          ? clickedId
          : lastSelectedId(selectedTracks);
    } else if (selectedTracks.length > 1) {
      const indices = selectedTracks
        .map((id) => trackOrder.indexOf(id))
        .filter((index) => index >= 0)
        .sort((a, b) => a - b);
      const start = indices[0] ?? 0;
      const end = indices[indices.length - 1] ?? start;
      const anchor = lastSelectedIndex ?? start;
      const clicked = anchor === start ? end : start;
      this.lastActedTrackId =
        trackOrder[clicked] ?? lastSelectedId(selectedTracks);
    } else {
      this.lastActedTrackId = lastSelectedId(selectedTracks);
    }
    this.prevSelected = [...selectedTracks];
    this.prevLastSelectedIndex = lastSelectedIndex;
  }

  private readCurrent(state: AppState): Station | undefined {
    return stationForTrackId(
      state,
      state.playlist.currentTrack ?? undefined,
      this.byUrl,
    );
  }

  private attachEngine(engine: Engine): Engine {
    if (this.webamp) {
      return this.webamp;
    }
    this.webamp = engine;
    for (const entry of [...this.pendingStoreSubscribers]) {
      if (!this.pendingStoreSubscribers.has(entry)) {
        continue;
      }
      entry.unsubscribe = engine.store.subscribe(entry.onChange);
      entry.onChange();
    }
    if (this.selectionListeners.size > 0 || this.currentListeners.size > 0) {
      this.startStoreSubscription();
      if (this.selected !== undefined) {
        for (const cb of [...this.selectionListeners]) {
          cb();
        }
      }
      if (this.current !== undefined) {
        for (const cb of [...this.currentListeners]) {
          cb();
        }
      }
    }
    return engine;
  }

  private refresh(): void {
    if (!this.webamp) {
      return;
    }
    const state = this.webamp.store.getState();
    this.updateLastActed(state);
    const nextSelected = stationForTrackId(
      state,
      this.readDeliberateSelection(state),
      this.byUrl,
    );
    if (nextSelected !== this.selected) {
      this.selected = nextSelected;
      for (const cb of [...this.selectionListeners]) {
        cb();
      }
    }
    const nextCurrent = this.readCurrent(state);
    if (nextCurrent !== this.current) {
      this.current = nextCurrent;
      for (const cb of [...this.currentListeners]) {
        cb();
      }
    }
  }

  private startStoreSubscription(): void {
    if (this.unsubscribeStore || !this.webamp) {
      return;
    }
    const state = this.webamp.store.getState();
    this.prevSelected = [...state.playlist.selectedTracks];
    this.prevLastSelectedIndex = state.playlist.lastSelectedIndex;
    this.lastActedTrackId = this.readDeliberateSelection(state);
    this.selected = stationForTrackId(state, this.lastActedTrackId, this.byUrl);
    this.current = this.readCurrent(state);
    this.unsubscribeStore = this.webamp.store.subscribe(() => this.refresh());
  }

  private stopStoreSubscriptionIfIdle(): void {
    if (this.selectionListeners.size > 0 || this.currentListeners.size > 0) {
      return;
    }
    this.unsubscribeStore?.();
    this.unsubscribeStore = undefined;
  }
}

const PLAYLIST_BASE_HEIGHT = 58;
const PLAYLIST_RESIZE_SEGMENT_HEIGHT = 29;
const TRACK_HEIGHT = 13;

/** How many playlist rows fit in a playlist window of the given size segment. */
export function visiblePlaylistRows(sizeY: number): number {
  return Math.floor(
    (PLAYLIST_BASE_HEIGHT + PLAYLIST_RESIZE_SEGMENT_HEIGHT * sizeY) /
      TRACK_HEIGHT,
  );
}

function maxPlaylistScrollOffset(trackCount: number, sizeY: number): number {
  return Math.max(0, trackCount - visiblePlaylistRows(sizeY));
}

function clampPlaylistScrollOffset(
  offset: number,
  trackCount: number,
  sizeY: number,
): number {
  const max = maxPlaylistScrollOffset(trackCount, sizeY);
  return Math.min(max, Math.max(0, offset));
}

function playlistScrollPositionForOffset(
  offset: number,
  trackCount: number,
  sizeY: number,
): number {
  const max = maxPlaylistScrollOffset(trackCount, sizeY);
  return max === 0 ? 0 : (offset / max) * 100;
}

function playlistScrollOffsetForPosition(
  position: number,
  trackCount: number,
  sizeY: number,
): number {
  const max = maxPlaylistScrollOffset(trackCount, sizeY);
  if (max === 0) return 0;
  return clampPlaylistScrollOffset(
    Math.round((position / 100) * max),
    trackCount,
    sizeY,
  );
}
