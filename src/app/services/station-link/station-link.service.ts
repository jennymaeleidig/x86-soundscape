import { Inject, Injectable, OnDestroy, signal } from '@angular/core';
import Stations, { type Station } from '../../data/stations';
import { WEBAMP_ENGINE } from '../winamp/engine';
import type { Engine } from '../winamp/engine';
import { wireStationLink } from './station-link';
import { URL_SURFACE } from './url-surface';
import type { StationLinkUrl } from './station-link';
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
    this.cleanups.push(
      engine.observeSelection(() => {
        this.selected.set(engine.selectedStation());
      }),
    );
    this.cleanups.push(
      wireStationLink(engine, url, Stations.stations).unsubscribe,
    );
    this.selected.set(engine.selectedStation());
  }

  ngOnDestroy(): void {
    for (const cleanup of this.cleanups.splice(0)) {
      cleanup();
    }
  }
}
