/**
 * The bounds contract shared by the Window host and the external automation
 * surface: desktop-relative pixels, every field optional so a caller can
 * constrain only the edge it cares about.
 */
export interface WindowBounds {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

/** The fields a bounds record can carry, in the order the API documents them. */
export const WINDOW_BOUNDS_KEYS = ['x', 'y', 'w', 'h'] as const;

/** Keeps only the fields a caller actually supplied, so absent fields stay absent. */
export function suppliedBounds(bounds?: WindowBounds): WindowBounds {
  const result: WindowBounds = {};
  if (!bounds) return result;
  for (const key of WINDOW_BOUNDS_KEYS) {
    if (bounds[key] !== undefined) result[key] = bounds[key];
  }
  return result;
}

/** A Window's resolved geometry: every field is present and in desktop pixels. */
export interface WindowGeometry {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What inspection reports for one open Window. */
export interface WindowSnapshot {
  id: string;
  active: boolean;
  visible: boolean;
  bounds: WindowGeometry;
}
