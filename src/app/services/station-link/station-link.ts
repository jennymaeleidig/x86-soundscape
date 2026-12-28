import type { Station } from '../../data/stations';

/** The player surface Station links read and drive, without tuning audio. */
export interface StationLinkEngine {
  selectedStation(): Station | undefined;
  selectStation(station: Station): void;
  clearSelection(): void;
  currentStation(): Station | undefined;
  observeSelection(cb: () => void): () => void;
  observeCurrentTrack(cb: () => void): () => void;
  open(): void;
  reveal(station: Station): void;
}

/** The browser address surface, narrow enough to drive from a spec. */
export interface StationLinkUrl {
  pathname(): string;
  replace(path: string): void;
  onPopstate(cb: () => void): () => void;
}

const STATION_PREFIX = '/station/';

function stationPath(station: Station): string {
  return `${STATION_PREFIX}${station.slug}`;
}

function resolveStation(
  pathname: string,
  stations: readonly Station[],
): Station | undefined {
  if (!pathname.startsWith(STATION_PREFIX)) {
    return undefined;
  }
  const slug = pathname.slice(STATION_PREFIX.length);
  return stations.find((station) => station.slug === slug);
}

/**
 * Joins the player's playlist selection to the address bar. URL-driven
 * selection is presentation only — it never tunes — and a tune moves the
 * selection to the tuned Station; every selection-driven write replaces the
 * current history entry so clicking Stations never grows the Back stack.
 */
export function wireStationLink(
  engine: StationLinkEngine,
  url: StationLinkUrl,
  stations: readonly Station[],
): { unsubscribe(): void } {
  let applyingFromUrl = false;

  const applyUrl = (): void => {
    const station = resolveStation(url.pathname(), stations);
    if (station) {
      applyingFromUrl = true;
      try {
        engine.selectStation(station);
      } finally {
        applyingFromUrl = false;
      }
      engine.open();
      engine.reveal(station);
      return;
    }
    if (url.pathname() !== '/') {
      url.replace('/');
    }
    applyingFromUrl = true;
    try {
      engine.clearSelection();
    } finally {
      applyingFromUrl = false;
    }
  };

  const unsubSelection = engine.observeSelection(() => {
    if (applyingFromUrl) {
      return;
    }
    const station = engine.selectedStation();
    const path = station ? stationPath(station) : '/';
    if (url.pathname() !== path) {
      url.replace(path);
    }
  });

  const unsubCurrent = engine.observeCurrentTrack(() => {
    const station = engine.currentStation();
    if (station) {
      engine.selectStation(station);
    }
  });

  const unsubPopstate = url.onPopstate(() => applyUrl());
  applyUrl();

  return {
    unsubscribe(): void {
      unsubSelection();
      unsubCurrent();
      unsubPopstate();
    },
  };
}
