import type { Station } from '../../data/stations';
import type { Channel } from '../archive/channels';
import type { Sound } from '../ambience/sounds';
import type { PlaybackState } from '../winamp/playback-state';
import type { WindowBounds, WindowSnapshot } from '../window/window.bounds';

export type { WindowBounds, WindowSnapshot };

/** The four Webamp windows automation addresses by id. */
export type WinampWindowId = 'main' | 'playlist' | 'equalizer' | 'milkdrop';

/** One Webamp window as the store publishes it. */
export interface WinampWindowState {
  open: boolean;
  position: { x: number; y: number };
  size: [number, number];
  shade: boolean;
}

export type WinampWindowsState = Record<WinampWindowId, WinampWindowState>;

export interface RadioState {
  playbackState: PlaybackState;
  currentStation: Station | null;
  selectedStation: Station | null;
}

export interface AmbienceStateSnapshot {
  sound: Sound | null;
  volume: number;
  muted: boolean;
  playing: boolean;
}

export interface SurferStateSnapshot {
  channel: Channel;
  autoSurf: boolean;
  intervalMinutes: number;
  videoUrl: string | null;
}

export interface WeatherStateSnapshot {
  app: string;
  location: string;
}

/** The one plain JSON-serializable snapshot getState returns. */
export interface AutomationState {
  ready: boolean;
  windows: WindowSnapshot[];
  popUp: string | null;
  radio: RadioState;
  winampWindows: WinampWindowsState;
  ambience: AmbienceStateSnapshot;
  surfer: SurferStateSnapshot;
  weather: WeatherStateSnapshot;
}

/** The surface attached at window.x86. */
export interface X86AutomationApi {
  open(id: string, bounds?: WindowBounds): void;
  close(id: string): void;
  raise(id: string): void;
  setBounds(id: string, bounds: WindowBounds): void;
  listWindows(): WindowSnapshot[];
  openPopUp(id: string): void;
  closePopUp(): void;
  getState(): AutomationState;
}

/** Detail of an x86:command CustomEvent. */
export interface X86CommandDetail {
  action: string;
  args: unknown[];
}

/** Detail of an x86:error CustomEvent. */
export interface X86ErrorDetail {
  action: string;
  message: string;
}

declare global {
  interface Window {
    x86: X86AutomationApi;
  }
}
