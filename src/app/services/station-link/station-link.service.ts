import { Inject, Injectable, OnDestroy, signal } from '@angular/core';
import Stations, { type Station } from '../../data/stations';
import { WebampAdapter } from '../winamp/webamp-adapter';
import { wireStationLink } from './station-link';
import { URL_SURFACE } from './url-surface';
import type { StationLinkUrl } from './station-link';

/** Owns the live URL ↔ playlist-selection relationship and publishes it. */
@Injectable({ providedIn: 'root' })
export class StationLinkService implements OnDestroy {
  private readonly selected = signal<Station | undefined>(undefined);
  readonly selectedStation = this.selected.asReadonly();

  private readonly cleanups: (() => void)[] = [];
  private readonly applyUrl: () => void;

  constructor(
    private readonly engine: WebampAdapter,
    @Inject(URL_SURFACE) url: StationLinkUrl,
  ) {
    this.cleanups.push(
      engine.observeSelection(() => {
        this.selected.set(engine.selectedStation());
      }),
    );
    const wiring = wireStationLink(engine, url, Stations.stations, {
      applyInitial: false,
    });
    this.applyUrl = wiring.applyUrl;
    this.cleanups.push(wiring.unsubscribe);
    const clearOnEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        engine.clearSelection();
      }
    };
    document.addEventListener('keydown', clearOnEscape);
    this.cleanups.push(() => {
      document.removeEventListener('keydown', clearOnEscape);
    });
  }

  /** Resolves once the underlying Webamp engine has loaded and attached. */
  whenReady(): Promise<void> {
    return this.engine.whenReady().then(() => undefined);
  }

  /** Applies the initial Station link once startup reaches its ordering point. */
  init(): void {
    this.applyUrl();
    this.selected.set(this.engine.selectedStation());
  }

  /** The Station the player's current track names, if it is a Station. */
  currentStation(): Station | undefined {
    return this.engine.currentStation();
  }

  ngOnDestroy(): void {
    for (const cleanup of this.cleanups.splice(0)) {
      cleanup();
    }
  }
}
