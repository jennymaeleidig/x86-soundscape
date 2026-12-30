import { externalFeatureId } from '../feature/feature';
import type { FeatureRegistry } from '../feature/feature-registry';
import type { WindowService } from '../window/window.service';
import type { WinampService } from '../winamp/winamp.service';
import { WINAMP_WINDOW_IDS } from '../winamp/layout';
import type { AmbienceService } from '../ambience/ambience';
import type { SurferService } from '../surfer/surfer.service';
import type { WeatherStarService } from '../weather-star/weather-star.service';
import { hasWindow, windowFeature, windowOptions } from './features';
import { resolvePreset } from './presets';
import {
  parseLayoutDefinition,
  type LayoutDefinition,
  type LayoutDefinitionCatalogs,
  type NormalizedLayoutDefinition,
} from './layout-definition';

export interface ApplyLayoutDeps {
  features: FeatureRegistry;
  windows: WindowService;
  winamp: WinampService;
  ambience: AmbienceService;
  surfer: SurferService;
  weather: WeatherStarService;
}

/** Feature catalogs used both to validate layouts and describe capabilities. */
export function layoutCatalogs(
  features: FeatureRegistry,
): LayoutDefinitionCatalogs {
  return {
    featureIds: features.features.map((feature) =>
      externalFeatureId(feature.id),
    ),
    managedWindowIds: features.features
      .filter(hasWindow)
      .map((feature) => externalFeatureId(feature.id)),
  };
}

/** Applies one named preset by resolving it into the shared layout definition. */
export function applyLayoutPreset(
  name: string,
  desktop: { width: number; height: number },
  deps: ApplyLayoutDeps,
): void {
  const resolved = resolvePreset(name, desktop);
  const definition: LayoutDefinition = {
    windows: resolved.windows.map((window) => ({
      id: window.id,
      state: 'open',
      bounds: window.bounds,
    })),
    winamp: { layout: resolved.winamp },
  };
  const parsed = parseLayoutDefinition(
    definition,
    layoutCatalogs(deps.features),
    'applyPreset',
  );
  applyLayoutDefinition(parsed, deps);
}

/** Applies a validated layout definition; validation must happen beforehand. */
export function applyLayoutDefinition(
  definition: NormalizedLayoutDefinition,
  deps: ApplyLayoutDeps,
): void {
  if (definition.windows !== undefined) {
    const listed = new Set(definition.windows.map((window) => window.id));
    if (definition.unlistedWindows !== 'keep') {
      for (const feature of deps.features.features) {
        if (hasWindow(feature) && !listed.has(externalFeatureId(feature.id))) {
          deps.windows.close(feature.id);
        }
      }
    }
    for (const directive of definition.windows) {
      const feature = windowFeature(deps.features, directive.id, 'applyLayout');
      const externalId = externalFeatureId(feature.id);
      const isOpen = () =>
        deps.windows.listWindows().some((window) => window.id === externalId);
      switch (directive.state) {
        case 'open':
          deps.windows.open(windowOptions(feature), directive.bounds);
          break;
        case 'close':
          deps.windows.close(feature.id);
          break;
        case 'hide':
          if (isOpen()) {
            if (directive.bounds !== undefined) {
              deps.windows.setBounds(feature.id, directive.bounds);
            }
            // Move the Window to its directive position whether it was visible
            // or hidden, then hide it without unmounting.
            deps.windows.raise(feature.id);
            deps.windows.show(feature.id);
            deps.windows.hide(feature.id);
          }
          break;
        case 'show':
          if (isOpen()) {
            if (directive.bounds !== undefined) {
              deps.windows.setBounds(feature.id, directive.bounds);
            }
            deps.windows.raise(feature.id);
            deps.windows.show(feature.id);
          }
          break;
      }
    }
  }

  if (definition.winamp !== undefined) {
    const { windows, layout } = definition.winamp;
    if (windows !== undefined) {
      for (const id of WINAMP_WINDOW_IDS) {
        const open = windows[id];
        if (open === true) deps.winamp.openWinampWindow(id);
        if (open === false) deps.winamp.closeWinampWindow(id);
      }
    }
    if (layout !== undefined) deps.winamp.setWinampLayout(layout);
  }

  if (definition.weather !== undefined) {
    const { app, location } = definition.weather;
    if (app !== undefined && deps.weather.activeAppId() !== app) {
      deps.weather.setActiveApp(app);
    }
    if (location !== undefined && deps.weather.location() !== location) {
      deps.weather.updateLocation(location);
    }
  }

  if (definition.surfer !== undefined) {
    const { autoSurf, intervalMinutes } = definition.surfer;
    if (autoSurf !== undefined) deps.surfer.setAutoSurf(autoSurf);
    if (
      intervalMinutes !== undefined &&
      deps.surfer.intervalMinutes() !== intervalMinutes
    ) {
      deps.surfer.setInterval(intervalMinutes);
    }
  }

  if (definition.ambience !== undefined) {
    const { playing, muted, volume } = definition.ambience;
    if (playing !== undefined && deps.ambience.state().playing !== playing) {
      if (playing) deps.ambience.play();
      else deps.ambience.stop();
    }
    if (muted !== undefined && deps.ambience.state().muted !== muted) {
      deps.ambience.setMuted(muted);
    }
    if (volume !== undefined) deps.ambience.setVolume(volume);
  }
}
