import Stations from '../../data/stations';
import type { Station } from '../../data/stations';
import {
  resolveStationLink,
  type StationLinkUrl,
} from '../station-link/station-link';

export interface UrlBootstrapDeps {
  url: StationLinkUrl;
  selectedStation(): Station | undefined;
  enqueue(action: string, args: unknown[]): void;
}

/**
 * Queues the URL's initial configuration before already-queued commands:
 * ?preset first, then ?autoplay=1 tunes the resolved Station. Both go through
 * the registered actions, so validation and error reporting match every
 * other startup mutation.
 */
export function applyUrlBootstrap(deps: UrlBootstrapDeps): void {
  const search = deps.url.search();
  const pathname = deps.url.pathname();
  const params = new URLSearchParams(search);
  const preset = params.get('preset');
  if (preset !== null) {
    deps.enqueue('applyPreset', [preset]);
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
  deps.enqueue('tuneStation', [station.slug]);
}
