import { InjectionToken } from '@angular/core';
import type { StationLinkUrl } from './station-link';

/** The browser's address seam: pathname, search, hash, replaceState, and popstate. */
export function browserUrlSurface(win: Window): StationLinkUrl {
  return {
    pathname: () => win.location.pathname,
    search: () => win.location.search,
    hash: () => win.location.hash,
    replace: (path) => {
      win.history.replaceState(null, '', path);
    },
    onPopstate: (cb) => {
      win.addEventListener('popstate', cb);
      return () => win.removeEventListener('popstate', cb);
    },
  };
}

export const URL_SURFACE = new InjectionToken<StationLinkUrl>(
  'station link url surface',
  {
    providedIn: 'root',
    factory: () => browserUrlSurface(window),
  },
);
