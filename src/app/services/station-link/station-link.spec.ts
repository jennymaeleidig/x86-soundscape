import Stations, { Station } from '../../data/stations';
import {
  StationLinkEngine,
  StationLinkUrl,
  wireStationLink,
} from './station-link';

class RecordingUrl implements StationLinkUrl {
  path = '/';
  searchValue = '';
  hashValue = '';
  writes: string[] = [];
  popstates = new Set<() => void>();

  constructor(path = '/') {
    this.setAddress(path);
  }

  pathname(): string {
    return this.path;
  }

  search(): string {
    return this.searchValue;
  }

  hash(): string {
    return this.hashValue;
  }

  replace(path: string): void {
    this.writes.push(path);
    this.setAddress(path);
  }

  private setAddress(path: string): void {
    const parsed = new URL(path, 'http://example.test');
    this.path = parsed.pathname;
    this.searchValue = parsed.search;
    this.hashValue = parsed.hash;
  }

  onPopstate(cb: () => void): () => void {
    this.popstates.add(cb);
    return () => this.popstates.delete(cb);
  }

  navigate(path: string): void {
    this.setAddress(path);
    for (const cb of [...this.popstates]) {
      cb();
    }
  }
}

class DrivenEngine implements StationLinkEngine {
  selectionCalls: (Station | undefined)[] = [];
  opened = 0;
  revealed: Station[] = [];
  private selection: Station | undefined;
  private current: Station | undefined;
  private selectionListeners = new Set<() => void>();
  private currentListeners = new Set<() => void>();

  selectedStation(): Station | undefined {
    return this.selection;
  }

  selectStation(station: Station): void {
    this.selectionCalls.push(station);
    this.selection = station;
    this.notifySelection();
  }

  clearSelection(): void {
    this.selectionCalls.push(undefined);
    this.selection = undefined;
    this.notifySelection();
  }

  currentStation(): Station | undefined {
    return this.current;
  }

  playlistTrackId(station: Station): number | undefined {
    const index = Stations.stations.indexOf(station);
    return index >= 0 ? index : undefined;
  }

  observeSelection(cb: () => void): () => void {
    this.selectionListeners.add(cb);
    return () => this.selectionListeners.delete(cb);
  }

  observeCurrentTrack(cb: () => void): () => void {
    this.currentListeners.add(cb);
    return () => this.currentListeners.delete(cb);
  }

  open(): void {
    this.opened += 1;
  }

  reveal(station: Station): void {
    this.revealed.push(station);
  }

  /** A playlist click: the engine's selection changed on its own. */
  clickStation(station: Station | undefined): void {
    this.selection = station;
    this.notifySelection();
  }

  /** Several rows highlighted; the engine names the most recently acted-on. */
  selectMany(mostRecent: Station): void {
    this.selection = mostRecent;
    this.notifySelection();
  }

  /** A tune by any gesture: the player's current track changed. */
  tune(station: Station | undefined): void {
    this.current = station;
    for (const cb of [...this.currentListeners]) {
      cb();
    }
  }

  private notifySelection(): void {
    for (const cb of [...this.selectionListeners]) {
      cb();
    }
  }
}

const [first, second, third] = Stations.stations;
const stationLink = (station: Station) => `/station/${station.slug}`;

describe('Station link wiring', () => {
  it('cold-loads a valid slug by selecting it and revealing the row without tuning', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl(stationLink(second));

    wireStationLink(engine, url, Stations.stations);

    expect(engine.selectedStation()).toBe(second);
    expect(engine.opened).toBe(1);
    expect(engine.revealed).toEqual([second]);
    expect(engine.currentStation()).toBeUndefined();
    expect(engine.selectionCalls).toEqual([second]);
    expect(url.writes).toEqual([]);
  });

  it('canonicalizes an unknown slug to the bare root and selects nothing', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl('/station/not-a-station');

    wireStationLink(engine, url, Stations.stations);

    expect(engine.selectedStation()).toBeUndefined();
    expect(url.pathname()).toBe('/');
    expect(url.writes).toEqual(['/']);
  });

  it.each([
    ['wrong case', '/station/SOMA-FM-GROOVE-SALAD'],
    ['trailing slash', `/station/${second.slug}/`],
    ['unknown path', '/somewhere-else'],
  ])('rejects %s and canonicalizes to the root', (_label, path) => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl(path);

    wireStationLink(engine, url, Stations.stations);

    expect(engine.selectedStation()).toBeUndefined();
    expect(url.pathname()).toBe('/');
    expect(url.writes).toEqual(['/']);
  });

  it.each([
    ['query parameter', `${stationLink(second)}?x=1`],
    ['hash fragment', `${stationLink(second)}#x`],
    ['root query', '/?x=1'],
  ])('rejects a %s variant and canonicalizes to the root', (_label, path) => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl(path);

    wireStationLink(engine, url, Stations.stations);

    expect(engine.selectedStation()).toBeUndefined();
    expect(url.pathname()).toBe('/');
    expect(url.search()).toBe('');
    expect(url.hash()).toBe('');
    expect(url.writes).toEqual(['/']);
  });

  it('writes the Station link with replaceState when a row is selected, and root when cleared', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl('/');
    wireStationLink(engine, url, Stations.stations);

    engine.clickStation(third);
    expect(url.writes).toEqual([stationLink(third)]);

    engine.clickStation(second);
    expect(url.writes).toEqual([stationLink(third), stationLink(second)]);

    engine.clickStation(undefined);
    expect(url.writes).toEqual([stationLink(third), stationLink(second), '/']);
  });

  it('writes the most recently acted-on Station when several rows are selected', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl('/');
    wireStationLink(engine, url, Stations.stations);

    engine.selectMany(second);
    expect(url.pathname()).toBe(stationLink(second));
  });

  it('moves selection to a Station tuned by a gesture and updates the link', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl('/');
    wireStationLink(engine, url, Stations.stations);

    engine.tune(second);

    expect(engine.selectedStation()).toBe(second);
    expect(url.pathname()).toBe(stationLink(second));
  });

  it('does not move selection on a tune that is not a Station', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl(stationLink(first));
    wireStationLink(engine, url, Stations.stations);
    engine.selectionCalls.length = 0;

    engine.tune(undefined);

    expect(engine.selectedStation()).toBe(first);
    expect(engine.selectionCalls).toEqual([]);
    expect(url.pathname()).toBe(stationLink(first));
  });

  it('resolves popstate to selection and reveal without tuning or rewriting a valid link', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl('/');
    wireStationLink(engine, url, Stations.stations);

    url.navigate(stationLink(third));

    expect(engine.selectedStation()).toBe(third);
    expect(engine.opened).toBe(1);
    expect(engine.revealed).toEqual([third]);
    expect(engine.currentStation()).toBeUndefined();
    expect(url.writes).toEqual([]);
  });

  it('popstate to the root clears the selection', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl(stationLink(second));
    wireStationLink(engine, url, Stations.stations);

    url.navigate('/');

    expect(engine.selectedStation()).toBeUndefined();
    expect(url.pathname()).toBe('/');
  });

  it('popstate to an unknown slug clears selection and rewrites the root', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl(stationLink(second));
    wireStationLink(engine, url, Stations.stations);

    url.navigate('/station/nope');

    expect(engine.selectedStation()).toBeUndefined();
    expect(url.pathname()).toBe('/');
    expect(url.writes).toEqual(['/']);
  });

  it('disposing the wiring releases both engine subscriptions and popstate', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl('/');
    const handle = wireStationLink(engine, url, Stations.stations);

    handle.unsubscribe();
    engine.clickStation(second);
    engine.tune(third);
    url.navigate(stationLink(first));

    expect(engine.selectedStation()).toBe(second);
    expect(url.writes).toEqual([]);
    expect(engine.revealed).toEqual([]);
    expect(url.popstates.size).toBe(0);
  });
});
