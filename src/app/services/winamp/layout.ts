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

/** The named stack layouts or an explicit position map. */
export type WinampLayout = 'top-left' | 'center' | WinampPositionMap;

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
