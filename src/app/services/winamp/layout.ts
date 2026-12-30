import { isRecord } from '../guards';

/** The four Webamp windows automation addresses by id. */
export const WINAMP_WINDOW_IDS = [
  'main',
  'playlist',
  'equalizer',
  'milkdrop',
] as const;

export type WinampWindowId = (typeof WINAMP_WINDOW_IDS)[number];

/** One Webamp window as the store publishes it. */
export interface WinampWindowState {
  open: boolean;
  position: { x: number; y: number };
  size: [number, number];
  shade: boolean;
}

export type WinampWindowsState = Record<WinampWindowId, WinampWindowState>;

export interface WinampPoint {
  x: number;
  y: number;
}

/** A partial map of Webamp window positions; omitted windows stay unchanged. */
export type WinampPositionMap = Partial<Record<WinampWindowId, WinampPoint>>;

/** The named stack layouts. */
export const WINAMP_LAYOUT_NAMES = ['top-left', 'center'] as const;

/** The named stack layouts or an explicit position map. */
export type WinampLayout =
  (typeof WINAMP_LAYOUT_NAMES)[number] | WinampPositionMap;

export function defaultWinampWindows(): WinampWindowsState {
  return Object.fromEntries(
    WINAMP_WINDOW_IDS.map((id) => [
      id,
      {
        open: false,
        position: { x: 0, y: 0 },
        size: [0, 0],
        shade: false,
      },
    ]),
  ) as WinampWindowsState;
}

export function isWinampWindowId(value: string): value is WinampWindowId {
  return (WINAMP_WINDOW_IDS as readonly string[]).includes(value);
}

function describeValue(value: unknown): string {
  return typeof value === 'string' ? `"${value}"` : String(value);
}

/** Validates an untrusted Webamp window id with a descriptive error. */
export function validateWinampWindowId(value: unknown): WinampWindowId {
  if (typeof value !== 'string' || !isWinampWindowId(value)) {
    throw new Error(`Unknown Webamp window id ${describeValue(value)}`);
  }
  return value;
}

function isValidPoint(value: unknown): value is WinampPoint {
  if (!isRecord(value)) return false;
  const x = value['x'];
  const y = value['y'];
  return (
    typeof x === 'number' &&
    Number.isFinite(x) &&
    typeof y === 'number' &&
    Number.isFinite(y)
  );
}

/** Validates an untrusted partial position map, with descriptive errors. */
export function validateWinampPositionMap(value: unknown): WinampPositionMap {
  if (!isRecord(value)) {
    throw new Error(
      'Winamp positions must be an object mapping window ids to { x, y }',
    );
  }
  const positions: WinampPositionMap = {};
  for (const [id, raw] of Object.entries(value)) {
    const windowId = validateWinampWindowId(id);
    if (!isValidPoint(raw)) {
      throw new Error(`Winamp window "${id}" must have finite x and y`);
    }
    positions[windowId] = { x: raw.x, y: raw.y };
  }
  return positions;
}

/** Validates a named layout or raw position map, with descriptive errors. */
export function validateWinampLayout(value: unknown): WinampLayout {
  if (
    typeof value === 'string' &&
    (WINAMP_LAYOUT_NAMES as readonly string[]).includes(value)
  ) {
    return value as (typeof WINAMP_LAYOUT_NAMES)[number];
  }
  if (isRecord(value)) {
    return validateWinampPositionMap(value);
  }
  throw new Error(`Unknown Winamp layout ${describeValue(value)}`);
}
