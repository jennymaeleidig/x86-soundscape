import { Inject, Injectable, OnDestroy, signal } from '@angular/core';
import Stations, { type Station } from '../../data/stations';
import { WEBAMP_ENGINE } from '../winamp/engine';
import type { Engine } from '../winamp/engine';
import { wireStationLink } from './station-link';
import { URL_SURFACE } from './url-surface';
import type { StationLinkEngine, StationLinkUrl } from './station-link';
import { webampLinkEngine } from './webamp-link-engine';

/** Owns the live URL ↔ playlist-selection relationship and publishes it. */
@Injectable({ providedIn: 'root' })
export class StationLinkService implements OnDestroy {
  private readonly selected = signal<Station | undefined>(undefined);
  readonly selectedStation = this.selected.asReadonly();

  private readonly cleanups: (() => void)[] = [];

  constructor(
    @Inject(WEBAMP_ENGINE) webamp: Engine,
    @Inject(URL_SURFACE) url: StationLinkUrl,
  ) {
    const engine = webampLinkEngine(webamp, Stations.stations);
    this.engine = engine;
    this.cleanups.push(
      engine.observeSelection(() => {
        this.selected.set(engine.selectedStation());
      }),
    );
    this.cleanups.push(
      wireStationLink(engine, url, Stations.stations).unsubscribe,
    );
    const clearOnEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        engine.clearSelection();
      }
    };
    document.addEventListener('keydown', clearOnEscape);
    this.cleanups.push(() => {
      document.removeEventListener('keydown', clearOnEscape);
    });
    this.selected.set(engine.selectedStation());
  }

  private readonly engine: StationLinkEngine;

  /** The Station the player's current track names, if it is a Station. */
  currentStation(): Station | undefined {
    return this.engine.currentStation();
  }

  /** The playlist track id of a Station, for tuning it in place. */
  playlistTrackId(station: Station): number | undefined {
    return this.engine.playlistTrackId(station);
  }

  ngOnDestroy(): void {
    for (const cleanup of this.cleanups.splice(0)) {
      cleanup();
    }
  }
}
