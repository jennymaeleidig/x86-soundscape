import type { Station } from '../../data/stations';

/** The player surface Station links read and drive, without tuning audio. */
export interface StationLinkEngine {
  selectedStation(): Station | undefined;
  selectStation(station: Station): void;
  clearSelection(): void;
  currentStation(): Station | undefined;
  playlistTrackId(station: Station): number | undefined;
  observeSelection(cb: () => void): () => void;
  observeCurrentTrack(cb: () => void): () => void;
  open(): void;
  reveal(station: Station): void;
}

/** The browser address surface, narrow enough to drive from a spec. */
export interface StationLinkUrl {
  pathname(): string;
  search(): string;
  hash(): string;
  replace(path: string): void;
  onPopstate(cb: () => void): () => void;
}

const STATION_PREFIX = '/station/';

function stationPath(station: Station): string {
  return `${STATION_PREFIX}${station.slug}`;
}

function stationBySlug(
  slug: string,
  stations: readonly Station[],
): Station | undefined {
  return stations.find((station) => station.slug === slug);
}

/** Resolves the Station named by a `/station/<slug>` pathname, ignoring query and hash. */
export function stationFromPath(
  pathname: string,
  stations: readonly Station[],
): Station | undefined {
  if (!pathname.startsWith(STATION_PREFIX)) {
    return undefined;
  }
  const slug = pathname.slice(STATION_PREFIX.length);
  return stationBySlug(slug, stations);
}

/** Resolves the Station named by a `?station=<slug>` query parameter. */
export function stationFromQuery(
  search: string,
  stations: readonly Station[],
): Station | undefined {
  const slug = new URLSearchParams(search).get('station');
  if (slug === null) {
    return undefined;
  }
  return stationBySlug(slug, stations);
}

/**
 * Resolves the Station a Station link names. A valid path slug wins over a
 * valid `?station` query parameter; the query only acts as a fallback.
 */
export function resolveStationLink(
  pathname: string,
  search: string,
  stations: readonly Station[],
): Station | undefined {
  return (
    stationFromPath(pathname, stations) ?? stationFromQuery(search, stations)
  );
}

/**
 * Joins the player's playlist selection to the address bar. URL-driven
 * selection is presentation only — it never tunes — and a tune moves the
 * selection to the tuned Station; every selection-driven write replaces the
 * current history entry so clicking Stations never grows the Back stack.
 * Query and hash are preserved across writes, and a valid initial Station
 * link is left exactly as loaded until a selection change writes the
 * canonical path.
 */
export function wireStationLink(
  engine: StationLinkEngine,
  url: StationLinkUrl,
  stations: readonly Station[],
): { unsubscribe(): void } {
  let applyingFromUrl = false;

  const withCurrentSearchAndHash = (path: string): string =>
    `${path}${url.search()}${url.hash()}`;

  const canonicalizeOffLink = (): void => {
    if (url.pathname() !== '/') {
      url.replace(withCurrentSearchAndHash('/'));
    }
    applyingFromUrl = true;
    try {
      engine.clearSelection();
    } finally {
      applyingFromUrl = false;
    }
  };

  const applyUrl = (): void => {
    const station = resolveStationLink(url.pathname(), url.search(), stations);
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
    canonicalizeOffLink();
  };

  const unsubSelection = engine.observeSelection(() => {
    if (applyingFromUrl) {
      return;
    }
    const station = engine.selectedStation();
    const path = station ? stationPath(station) : '/';
    if (url.pathname() !== path) {
      url.replace(withCurrentSearchAndHash(path));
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
