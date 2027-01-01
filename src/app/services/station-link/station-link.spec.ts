import Stations, { Station } from '../../data/stations';
import {
  StationLinkEngine,
  StationLinkUrl,
  resolveStationLink,
  stationFromPath,
  stationFromQuery,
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

describe('Station link resolution helpers', () => {
  it('resolves a Station from the pathname independently of query and hash', () => {
    expect(stationFromPath(stationLink(second), Stations.stations)).toBe(
      second,
    );
    expect(
      stationFromPath('/station/not-a-station', Stations.stations),
    ).toBeUndefined();
    expect(
      stationFromPath(`/station/${second.slug}/`, Stations.stations),
    ).toBeUndefined();
    expect(
      stationFromPath('/somewhere-else', Stations.stations),
    ).toBeUndefined();
  });

  it('resolves a Station from the station query parameter only when it is known', () => {
    expect(stationFromQuery(`?station=${second.slug}`, Stations.stations)).toBe(
      second,
    );
    expect(
      stationFromQuery(
        '?preset=compact&station=' + third.slug,
        Stations.stations,
      ),
    ).toBe(third);
    expect(
      stationFromQuery('?station=not-a-station', Stations.stations),
    ).toBeUndefined();
    expect(stationFromQuery('', Stations.stations)).toBeUndefined();
  });

  it('prefers a valid path Station over a valid query Station', () => {
    expect(
      resolveStationLink(
        stationLink(first),
        `?station=${second.slug}`,
        Stations.stations,
      ),
    ).toBe(first);
    expect(
      resolveStationLink(
        '/somewhere-else',
        `?station=${second.slug}`,
        Stations.stations,
      ),
    ).toBe(second);
    expect(
      resolveStationLink(
        '/somewhere-else',
        '?station=not-a-station',
        Stations.stations,
      ),
    ).toBeUndefined();
  });
});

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

  it('cold-loads a Station link with query and hash, selecting it without rewriting the URL', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl(
      `${stationLink(second)}?preset=compact&autoplay=1#top`,
    );

    wireStationLink(engine, url, Stations.stations);

    expect(engine.selectedStation()).toBe(second);
    expect(engine.opened).toBe(1);
    expect(engine.revealed).toEqual([second]);
    expect(engine.currentStation()).toBeUndefined();
    expect(url.pathname()).toBe(stationLink(second));
    expect(url.search()).toBe('?preset=compact&autoplay=1');
    expect(url.hash()).toBe('#top');
    expect(url.writes).toEqual([]);
  });

  it('cold-loads a valid ?station query as a fallback and leaves the URL exactly as loaded', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl(`/?station=${second.slug}&preset=compact#top`);

    wireStationLink(engine, url, Stations.stations);

    expect(engine.selectedStation()).toBe(second);
    expect(engine.opened).toBe(1);
    expect(engine.revealed).toEqual([second]);
    expect(engine.currentStation()).toBeUndefined();
    expect(url.pathname()).toBe('/');
    expect(url.search()).toBe(`?station=${second.slug}&preset=compact`);
    expect(url.hash()).toBe('#top');
    expect(url.writes).toEqual([]);
  });

  it('prefers a valid path slug over a valid ?station query without rewriting', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl(
      `${stationLink(first)}?station=${second.slug}&preset=split`,
    );

    wireStationLink(engine, url, Stations.stations);

    expect(engine.selectedStation()).toBe(first);
    expect(engine.revealed).toEqual([first]);
    expect(url.pathname()).toBe(stationLink(first));
    expect(url.search()).toBe(`?station=${second.slug}&preset=split`);
    expect(url.writes).toEqual([]);
  });

  it('uses a valid ?station query when the path does not name a valid Station', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl(
      `/station/not-a-station?station=${second.slug}&preset=compact`,
    );

    wireStationLink(engine, url, Stations.stations);

    expect(engine.selectedStation()).toBe(second);
    expect(engine.revealed).toEqual([second]);
    expect(url.pathname()).toBe('/station/not-a-station');
    expect(url.search()).toBe(`?station=${second.slug}&preset=compact`);
    expect(url.writes).toEqual([]);
  });

  it('does not resolve an unknown ?station query and canonicalises only the pathname', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl(
      '/somewhere-else?station=not-a-station&preset=compact#top',
    );

    wireStationLink(engine, url, Stations.stations);

    expect(engine.selectedStation()).toBeUndefined();
    expect(url.pathname()).toBe('/');
    expect(url.search()).toBe('?station=not-a-station&preset=compact');
    expect(url.hash()).toBe('#top');
    expect(url.writes).toEqual(['/?station=not-a-station&preset=compact#top']);
  });

  it('canonicalizes an unknown slug to the root and selects nothing', () => {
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
    [
      'unknown slug with query and hash',
      '/station/not-a-station?preset=compact#top',
      '/?preset=compact#top',
      '?preset=compact',
      '#top',
    ],
    [
      'off-route with query and hash',
      '/elsewhere?preset=split#top',
      '/?preset=split#top',
      '?preset=split',
      '#top',
    ],
    [
      'unknown ?station on the root',
      '/?station=not-a-station&preset=compact',
      undefined,
      '?station=not-a-station&preset=compact',
      '',
    ],
  ])(
    'canonicalizes %s by changing only the pathname',
    (_label, path, write, search, hash) => {
      const engine = new DrivenEngine();
      const url = new RecordingUrl(path);

      wireStationLink(engine, url, Stations.stations);

      expect(engine.selectedStation()).toBeUndefined();
      expect(url.pathname()).toBe('/');
      expect(url.search()).toBe(search);
      expect(url.hash()).toBe(hash);
      expect(url.writes).toEqual(write === undefined ? [] : [write]);
    },
  );

  it('writes the Station link with replaceState when a row is selected, and root when cleared, preserving query and hash', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl('/?preset=compact#top');
    wireStationLink(engine, url, Stations.stations);

    engine.clickStation(third);
    expect(url.writes).toEqual([`${stationLink(third)}?preset=compact#top`]);

    engine.clickStation(second);
    expect(url.writes).toEqual([
      `${stationLink(third)}?preset=compact#top`,
      `${stationLink(second)}?preset=compact#top`,
    ]);

    engine.clickStation(undefined);
    expect(url.writes).toEqual([
      `${stationLink(third)}?preset=compact#top`,
      `${stationLink(second)}?preset=compact#top`,
      '/?preset=compact#top',
    ]);
    expect(url.pathname()).toBe('/');
    expect(url.search()).toBe('?preset=compact');
    expect(url.hash()).toBe('#top');
  });

  it('writes the canonical path with the loaded query preserved when the next selection changes after an initial ?station load', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl(`/?station=${second.slug}&preset=compact`);
    wireStationLink(engine, url, Stations.stations);
    expect(url.writes).toEqual([]);

    engine.clickStation(third);

    expect(url.writes).toEqual([
      `${stationLink(third)}?station=${second.slug}&preset=compact`,
    ]);
    expect(url.pathname()).toBe(stationLink(third));
    expect(url.search()).toBe(`?station=${second.slug}&preset=compact`);
  });

  it('suppresses redundant writes by comparing pathname only', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl(`${stationLink(second)}?preset=compact#top`);
    wireStationLink(engine, url, Stations.stations);

    engine.clickStation(second);

    expect(url.writes).toEqual([]);
    expect(url.pathname()).toBe(stationLink(second));
    expect(url.search()).toBe('?preset=compact');
    expect(url.hash()).toBe('#top');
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

  it('popstate to a valid ?station query resolves it and leaves the URL unchanged', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl('/');
    wireStationLink(engine, url, Stations.stations);

    url.navigate(`/?station=${third.slug}&preset=split`);

    expect(engine.selectedStation()).toBe(third);
    expect(engine.revealed).toEqual([third]);
    expect(url.search()).toBe(`?station=${third.slug}&preset=split`);
    expect(url.writes).toEqual([]);
  });

  it('popstate to the root clears the selection without touching query parameters', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl(stationLink(second));
    wireStationLink(engine, url, Stations.stations);

    url.navigate('/?preset=split');

    expect(engine.selectedStation()).toBeUndefined();
    expect(url.pathname()).toBe('/');
    expect(url.search()).toBe('?preset=split');
  });

  it('popstate to an unknown slug clears selection and canonicalises only the pathname', () => {
    const engine = new DrivenEngine();
    const url = new RecordingUrl(stationLink(second));
    wireStationLink(engine, url, Stations.stations);

    url.navigate('/station/nope?preset=compact#top');

    expect(engine.selectedStation()).toBeUndefined();
    expect(url.pathname()).toBe('/');
    expect(url.search()).toBe('?preset=compact');
    expect(url.hash()).toBe('#top');
    expect(url.writes).toEqual(['/?preset=compact#top']);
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
