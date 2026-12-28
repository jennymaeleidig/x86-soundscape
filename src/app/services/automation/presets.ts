import type { WinampLayout } from '../winamp/layout';
import type { WindowGeometry } from '../window/window.bounds';

/** The desktop size fractional preset bounds resolve against at apply time. */
export interface DesktopSize {
  width: number;
  height: number;
}

/** The managed Windows a layout preset can place. */
export type PresetWindowId =
  'about' | 'announcements' | 'visualizer' | 'weather';

/** A Window's placement as a fraction of the Desktop's width and height. */
export interface FractionalBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PresetWindow {
  id: PresetWindowId;
  bounds: FractionalBounds;
}

/** One editable layout preset: its ordered Windows and its Winamp layout. */
export interface LayoutPreset {
  windows: readonly PresetWindow[];
  winamp: WinampLayout;
}

/** One Window's placement resolved to integer desktop-relative pixels. */
export interface ResolvedPresetWindow {
  id: PresetWindowId;
  bounds: WindowGeometry;
}

export interface ResolvedPreset {
  windows: ResolvedPresetWindow[];
  winamp: WinampLayout;
}

/**
 * The editable preset table. Fractions are relative to the Desktop bounds
 * element at apply time; add or tune a preset here without touching logic.
 */
export const LAYOUT_PRESETS: Readonly<Record<string, LayoutPreset>> = {
  default: {
    windows: [],
    winamp: 'center',
  },
  split: {
    windows: [
      {
        id: 'announcements',
        bounds: { x: 0.04, y: 0.08, w: 0.42, h: 0.84 },
      },
      {
        id: 'visualizer',
        bounds: { x: 0.54, y: 0.08, w: 0.42, h: 0.84 },
      },
    ],
    winamp: 'center',
  },
  compact: {
    windows: [
      {
        id: 'about',
        bounds: { x: 0.04, y: 0.54, w: 0.3, h: 0.4 },
      },
      {
        id: 'weather',
        bounds: { x: 0.64, y: 0.08, w: 0.32, h: 0.52 },
      },
    ],
    winamp: 'top-left',
  },
};

/** Resolves a named preset against the current desktop size. */
export function resolvePreset(
  name: string,
  desktop: DesktopSize,
): ResolvedPreset {
  const preset = Object.prototype.hasOwnProperty.call(LAYOUT_PRESETS, name)
    ? LAYOUT_PRESETS[name]
    : undefined;
  if (!preset) {
    throw new Error(`Unknown layout preset "${name}"`);
  }
  return {
    winamp: preset.winamp,
    windows: preset.windows.map((window) => ({
      id: window.id,
      bounds: {
        x: Math.round(window.bounds.x * desktop.width),
        y: Math.round(window.bounds.y * desktop.height),
        w: Math.round(window.bounds.w * desktop.width),
        h: Math.round(window.bounds.h * desktop.height),
      },
    })),
  };
}
