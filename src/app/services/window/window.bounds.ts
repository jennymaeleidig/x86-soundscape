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
  bounds: WindowGeometry;
}
