import { isRecord } from '../guards';
import { WINDOW_BOUNDS_KEYS, type WindowBounds } from '../window/window.bounds';

/** Validates untrusted bounds input, keeping only finite supplied fields. */
export function validateBounds(value: unknown, action: string): WindowBounds {
  if (!isRecord(value)) {
    throw new Error(
      `${action}: bounds must be an object with finite x, y, w, h`,
    );
  }
  const bounds: WindowBounds = {};
  for (const key of WINDOW_BOUNDS_KEYS) {
    const field = value[key];
    if (field === undefined) continue;
    if (typeof field !== 'number' || !Number.isFinite(field)) {
      throw new Error(`${action}: bounds.${key} must be a finite number`);
    }
    bounds[key] = field;
  }
  return bounds;
}
