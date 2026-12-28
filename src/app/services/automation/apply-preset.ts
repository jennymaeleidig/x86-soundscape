import { externalFeatureId } from '../feature/feature';
import type { FeatureRegistry } from '../feature/feature-registry';
import type { DesktopBounds } from '../window/desktop-bounds';
import type { WindowService } from '../window/window.service';
import type { WinampService } from '../winamp/winamp.service';
import { hasWindow, windowFeature, windowOptions } from './features';
import { resolvePreset } from './presets';

export interface ApplyPresetDeps {
  desktopBounds: DesktopBounds;
  features: FeatureRegistry;
  windows: WindowService;
  winamp: WinampService;
}

/** Applies one named layout preset: managed Windows first, then Winamp positions. */
export function applyLayoutPreset(
  name: string,
  deps: ApplyPresetDeps,
): void {
  const element = deps.desktopBounds.element;
  if (!element) {
    throw new Error('applyPreset: Desktop bounds are not published yet');
  }
  const rect = element.getBoundingClientRect();
  const resolved = resolvePreset(name, {
    width: rect.width,
    height: rect.height,
  });
  const listed = new Set<string>(
    resolved.windows.map((window) => window.id),
  );
  for (const feature of deps.features.features) {
    if (hasWindow(feature) && !listed.has(externalFeatureId(feature.id))) {
      deps.windows.close(feature.id);
    }
  }
  for (const item of resolved.windows) {
    const feature = windowFeature(deps.features, item.id, 'applyPreset');
    deps.windows.open(windowOptions(feature), item.bounds);
    deps.windows.raise(feature.id);
  }
  deps.winamp.setWinampLayout(resolved.winamp);
}
