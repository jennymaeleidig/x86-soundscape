import Stations, { type Station } from '../../data/stations';
import type { WebampAdapter } from '../winamp/webamp-adapter';
import type { StationLinkEngine, StationLinkUrl } from './station-link';
import { StationLinkService } from './station-link.service';

class StubWebampAdapter implements StationLinkEngine {
  selected: Station | undefined;
  current: Station | undefined;
  clearSelectionCalls = 0;
  selectStationCalls: Station[] = [];
  openCalls = 0;
  revealCalls: Station[] = [];

  private readonly selectionListeners = new Set<() => void>();
  private readonly currentListeners = new Set<() => void>();

  get selectionListenerCount(): number {
    return this.selectionListeners.size;
  }

  get currentListenerCount(): number {
    return this.currentListeners.size;
  }

  selectedStation(): Station | undefined {
    return this.selected;
  }

  selectStation(station: Station): void {
    this.selectStationCalls.push(station);
    this.selected = station;
    this.notifySelection();
  }

  clearSelection(): void {
    this.clearSelectionCalls += 1;
    this.selected = undefined;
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
    return () => {
      this.selectionListeners.delete(cb);
    };
  }

  observeCurrentTrack(cb: () => void): () => void {
    this.currentListeners.add(cb);
    return () => {
      this.currentListeners.delete(cb);
    };
  }

  open(): void {
    this.openCalls += 1;
  }

  reveal(station: Station): void {
    this.revealCalls.push(station);
  }

  notifySelection(): void {
    for (const cb of [...this.selectionListeners]) {
      cb();
    }
  }

  notifyCurrent(): void {
    for (const cb of [...this.currentListeners]) {
      cb();
    }
  }
}

class FakeStationLinkUrl implements StationLinkUrl {
  path = '/';
  searchValue = '';
  hashValue = '';
  writes: string[] = [];
  private readonly popstateListeners = new Set<() => void>();

  constructor(initialUrl = '/') {
    this.setAddress(initialUrl);
  }

  get popstateListenerCount(): number {
    return this.popstateListeners.size;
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

  onPopstate(cb: () => void): () => void {
    this.popstateListeners.add(cb);
    return () => {
      this.popstateListeners.delete(cb);
    };
  }

  navigate(url: string): void {
    this.setAddress(url);
    for (const cb of [...this.popstateListeners]) {
      cb();
    }
  }

  private setAddress(url: string): void {
    const parsed = new URL(url, 'http://example.test');
    this.path = parsed.pathname;
    this.searchValue = parsed.search;
    this.hashValue = parsed.hash;
  }
}

describe('StationLinkService', () => {
  let adapter: StubWebampAdapter;
  let url: FakeStationLinkUrl;
  let service: StationLinkService;

  function createService(initialUrl = '/'): StationLinkService {
    adapter = new StubWebampAdapter();
    url = new FakeStationLinkUrl(initialUrl);
    service = new StationLinkService(adapter as unknown as WebampAdapter, url);
    return service;
  }

  afterEach(() => {
    service?.ngOnDestroy();
  });

  describe('keydown filtering', () => {
    it('calls clearSelection when Escape is pressed on document', () => {
      createService();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

      expect(adapter.clearSelectionCalls).toBe(1);
    });

    it('ignores non-Escape keydown events on document', () => {
      createService();

      for (const key of ['Enter', 'ArrowDown', ' ', 'a', 'Tab']) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key }));
      }

      expect(adapter.clearSelectionCalls).toBe(0);
    });
  });

  describe('initialization and selection wiring', () => {
    it('applies the initial station URL on init and publishes selectedStation and currentStation', () => {
      const station = Stations.stations[2];
      createService(`/station/${station.slug}`);

      expect(service.selectedStation()).toBeUndefined();
      expect(adapter.selectStationCalls).toEqual([]);

      service.init();

      expect(adapter.selectStationCalls).toEqual([station]);
      expect(adapter.openCalls).toBe(1);
      expect(adapter.revealCalls).toEqual([station]);
      expect(service.selectedStation()).toBe(station);

      adapter.current = Stations.stations[4];
      expect(service.currentStation()).toBe(Stations.stations[4]);
    });
  });

  describe('ngOnDestroy cleanup', () => {
    it('detaches document keydown listeners, adapter observers, and popstate listeners', () => {
      const first = Stations.stations[0];
      const second = Stations.stations[1];
      createService();

      expect(adapter.selectionListenerCount).toBeGreaterThan(0);
      expect(adapter.currentListenerCount).toBeGreaterThan(0);
      expect(url.popstateListenerCount).toBe(1);

      adapter.selected = first;
      adapter.notifySelection();
      expect(service.selectedStation()).toBe(first);

      service.ngOnDestroy();

      expect(adapter.selectionListenerCount).toBe(0);
      expect(adapter.currentListenerCount).toBe(0);
      expect(url.popstateListenerCount).toBe(0);

      // Escape keydown events no longer trigger clearSelection.
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(adapter.clearSelectionCalls).toBe(0);

      // Adapter selection changes no longer update the signal or URL.
      const writesBefore = url.writes.length;
      adapter.selected = second;
      adapter.notifySelection();
      expect(service.selectedStation()).toBe(first);
      expect(url.writes.length).toBe(writesBefore);

      // Popstate events no longer drive the adapter.
      url.navigate(`/station/${second.slug}`);
      expect(adapter.selectStationCalls).toEqual([]);
    });

    it('is safe when ngOnDestroy is called repeatedly', () => {
      createService();

      expect(() => {
        service.ngOnDestroy();
        service.ngOnDestroy();
      }).not.toThrow();

      expect(adapter.selectionListenerCount).toBe(0);
      expect(adapter.currentListenerCount).toBe(0);
      expect(url.popstateListenerCount).toBe(0);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(adapter.clearSelectionCalls).toBe(0);
    });
  });
});
