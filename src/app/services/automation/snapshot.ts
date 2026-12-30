import type { Channel } from '../archive/channels';
import type { AmbienceState } from '../ambience/ambience';
import { INITIAL_AMBIENCE_STATE } from '../ambience/ambience';
import { INITIAL_SURFER_STATE } from '../surfer/surfer.service';
import {
  DEFAULT_WEATHER_APP,
  DEFAULT_WEATHER_LOCATION,
} from '../weather-star/weather-star.service';
import type { WinampStateSnapshot } from '../winamp/winamp.service';
import { defaultWinampWindows } from '../winamp/layout';
import type {
  AmbienceStateSnapshot,
  AutomationState,
  RadioState,
  SurferStateSnapshot,
  WeatherStateSnapshot,
} from './automation.types';

export function plainChannel(channel: Channel): Channel {
  return { name: channel.name, collections: [...channel.collections] };
}

export function ambienceSnapshot(state: AmbienceState): AmbienceStateSnapshot {
  return {
    sound: state.sound ? { ...state.sound } : null,
    volume: state.volume,
    muted: state.muted,
    playing: state.playing,
  };
}

export function defaultAmbienceSnapshot(): AmbienceStateSnapshot {
  return { ...INITIAL_AMBIENCE_STATE };
}

export function surferSnapshot(
  channel: Channel,
  autoSurf: boolean,
  intervalMinutes: number,
  videoUrl: string | null,
): SurferStateSnapshot {
  return {
    channel: plainChannel(channel),
    autoSurf,
    intervalMinutes,
    videoUrl,
  };
}

export function defaultSurferSnapshot(): SurferStateSnapshot {
  return {
    channel: plainChannel(INITIAL_SURFER_STATE.channel),
    autoSurf: INITIAL_SURFER_STATE.autoSurf,
    intervalMinutes: INITIAL_SURFER_STATE.intervalMinutes,
    videoUrl: null,
  };
}

export function defaultWeatherSnapshot(): WeatherStateSnapshot {
  return {
    app: DEFAULT_WEATHER_APP,
    location: DEFAULT_WEATHER_LOCATION,
  };
}

export interface AutomationStateParts {
  ready: boolean;
  windows: AutomationState['windows'];
  popUp: string | null;
  winamp: WinampStateSnapshot | null;
  ambience: AmbienceStateSnapshot;
  surfer: SurferStateSnapshot;
  weather: WeatherStateSnapshot;
}

export function buildAutomationState(
  parts: AutomationStateParts,
): AutomationState {
  const radio: RadioState = parts.winamp
    ? {
        playbackState: parts.winamp.playbackState,
        currentStation: parts.winamp.currentStation,
        selectedStation: parts.winamp.selectedStation,
        playlistScrollPosition: parts.winamp.playlistScrollPosition,
      }
    : {
        playbackState: 'none',
        currentStation: null,
        selectedStation: null,
        playlistScrollPosition: 0,
      };
  return {
    ready: parts.ready,
    windows: parts.windows,
    popUp: parts.popUp,
    radio,
    winampWindows: parts.winamp
      ? parts.winamp.winampWindows
      : defaultWinampWindows(),
    ambience: parts.ambience,
    surfer: parts.surfer,
    weather: parts.weather,
  };
}
