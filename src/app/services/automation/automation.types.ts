import type { Station } from '../../data/stations';
import type { Channel } from '../archive/channels';
import type { Sound } from '../ambience/sounds';
import type { PlaybackState } from '../winamp/playback-state';
import type {
  WinampLayout,
  WinampWindowId,
  WinampWindowState,
  WinampWindowsState,
} from '../winamp/layout';
import type { WindowBounds, WindowSnapshot } from '../window/window.bounds';
import type { LayoutDefinition } from './layout-definition';
import type { CapabilityManifest } from './capabilities';

export type { WindowBounds, WindowSnapshot };
export type {
  WinampLayout,
  WinampWindowId,
  WinampWindowState,
  WinampWindowsState,
};
export type {
  CapabilityCatalogs,
  CapabilityManifest,
  ActionCapability,
  StationCapability,
  WeatherSourceCapability,
  JsonSchema,
} from './capabilities';
export type {
  LayoutAmbienceDefinition,
  LayoutDefinition,
  LayoutSurferDefinition,
  LayoutWeatherDefinition,
  LayoutWindowDefinition,
  LayoutWindowState,
  LayoutWindowStateInput,
  LayoutWinampDefinition,
  LayoutWinampInput,
} from './layout-definition';

export interface RadioState {
  playbackState: PlaybackState;
  currentStation: Station | null;
  selectedStation: Station | null;
  playlistScrollPosition: number;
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

export interface AmbienceAutomationApi {
  play(): void;
  stop(): void;
  toggle(): void;
  shuffle(): void;
  mute(): void;
  setMuted(muted: boolean): void;
  setVolume(volume: number): void;
  volumeUp(): void;
  volumeDown(): void;
  state(): AmbienceStateSnapshot;
}

export interface SurferAutomationApi {
  next(): void;
  setAutoSurf(autoSurf: boolean): void;
  toggleAutoSurf(): void;
  setInterval(minutes: number): void;
  state(): SurferStateSnapshot;
}

export interface WeatherAutomationApi {
  toggle(): void;
  setApp(id: string): void;
  setLocation(location: string): void;
}

/** The surface attached at window.x86. */
export interface X86AutomationApi {
  open(id: string, bounds?: WindowBounds): void;
  close(id: string): void;
  hide(id: string): void;
  show(id: string): void;
  raise(id: string): void;
  setBounds(id: string, bounds: WindowBounds): void;
  listWindows(): WindowSnapshot[];
  openPopUp(id: string): void;
  closePopUp(): void;
  playRadio(slug?: string): void;
  tuneStation(slug: string): void;
  play(): void;
  pause(): void;
  stop(): void;
  togglePlayback(): void;
  next(): void;
  prev(): void;
  scrollPlaylist(delta: number): void;
  setPlaylistScroll(position: number): void;
  reopenWinamp(): void;
  openWinampWindow(id: WinampWindowId): void;
  closeWinampWindow(id: WinampWindowId): void;
  setWinampLayout(layout: WinampLayout): void;
  ambience: AmbienceAutomationApi;
  surfer: SurferAutomationApi;
  weather: WeatherAutomationApi;
  applyPreset(name: string): void;
  applyLayout(definition: LayoutDefinition): void;
  getState(): AutomationState;
  /** Resolves with the ready snapshot, or waits until the app is ready. */
  whenReady(): Promise<AutomationState>;
  /** Invokes any manifest action path with positional arguments. */
  invoke(action: string, args?: unknown[]): unknown;
  /** A stable, JSON-serializable description of the automation surface. */
  getCapabilities(): CapabilityManifest;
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
