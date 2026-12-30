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

export function requireArgString(
  args: readonly unknown[],
  index: number,
  action: string,
  label: string,
): string {
  const value = args[index];
  if (typeof value !== 'string') {
    throw new Error(`${action}: ${label} must be a string`);
  }
  return value;
}

export function optionalArgString(
  args: readonly unknown[],
  index: number,
  action: string,
  label: string,
): string | undefined {
  const value = args[index];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new Error(`${action}: ${label} must be a string`);
  }
  return value;
}

export function requireArgNumber(
  args: readonly unknown[],
  index: number,
  action: string,
  label: string,
): number {
  const value = args[index];
  if (typeof value !== 'number') {
    throw new Error(`${action}: ${label} must be a number`);
  }
  return value;
}

export function requireArgInteger(
  args: readonly unknown[],
  index: number,
  action: string,
  label: string,
): number {
  const value = args[index];
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new Error(`${action}: ${label} must be an integer`);
  }
  return value;
}

export function requireArgBoolean(
  args: readonly unknown[],
  index: number,
  action: string,
  label: string,
): boolean {
  const value = args[index];
  if (typeof value !== 'boolean') {
    throw new Error(`${action}: ${label} must be a boolean`);
  }
  return value;
}
