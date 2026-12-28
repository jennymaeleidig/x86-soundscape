import Stations from '../../data/stations';
import type { Station } from '../../data/stations';
import { resolveStationLink, type StationLinkUrl } from '../station-link/station-link';

export interface UrlBootstrapDeps {
  url: StationLinkUrl;
  selectedStation(): Station | undefined;
  tuneStation(slug: string): void;
  applyPreset(name: string): void;
  reportError(action: string, error: unknown): void;
}

/**
 * Applies the URL's initial configuration before queued commands: ?preset
 * first, then ?autoplay=1 tunes the resolved Station. Each failure is reported
 * without blocking startup.
 */
export function applyUrlBootstrap(deps: UrlBootstrapDeps): void {
  const search = deps.url.search();
  const pathname = deps.url.pathname();
  const params = new URLSearchParams(search);
  const preset = params.get('preset');
  if (preset !== null) {
    try {
      deps.applyPreset(preset);
    } catch (error) {
      deps.reportError('applyPreset', error);
    }
  }
  if (params.get('autoplay') !== '1') {
    return;
  }
  const station =
    resolveStationLink(pathname, search, Stations.stations) ??
    deps.selectedStation();
  if (!station) {
    // pi-lens-ignore: no-console-except-error — an autoplay link with no resolved Station warns and no-ops.
    console.warn(
      'x86 automation: autoplay=1 requested but no Station was resolved',
    );
    return;
  }
  try {
    deps.tuneStation(station.slug);
  } catch (error) {
    deps.reportError('tuneStation', error);
  }
}
