import {
  ApplicationRef,
  Inject,
  Injectable,
  OnDestroy,
  afterNextRender,
} from '@angular/core';
import { CHANNELS, type Channel } from '../archive/channels';
import { AmbienceService } from '../ambience/ambience';
import { SurferService } from '../surfer/surfer.service';
import { WeatherStarService } from '../weather-star/weather-star.service';
import { FeatureRegistry } from '../feature/feature-registry';
import { FeatureId, type Feature } from '../feature/feature';
import { PopUpService } from '../pop-up/pop-up.service';
import { POP_UP_VIEWS } from '../pop-up/pop-up.shapes';
import { WindowService } from '../window/window.service';
import { DesktopBounds } from '../window/desktop-bounds';
import { WinampService } from '../winamp/winamp.service';
import { defaultWinampWindows } from '../winamp/layout';
import type { WinampLayout } from '../winamp/layout';
import type {
  AmbienceStateSnapshot,
  AutomationState,
  SurferStateSnapshot,
  WeatherStateSnapshot,
  X86AutomationApi,
} from './automation.types';
import type { WindowBounds, WindowSnapshot } from '../window/window.bounds';
import { resolvePreset } from './presets';
import Stations from '../../data/stations';
import { StationLinkService } from '../station-link/station-link.service';
import {
  stationFromPath,
  stationFromQuery,
  type StationLinkUrl,
} from '../station-link/station-link';
import { URL_SURFACE } from '../station-link/url-surface';

const DEFAULT_VOLUME = 0.5;
const DEFAULT_SURF_INTERVAL = 5;
const DEFAULT_WEATHER_APP = 'ws4kp';
const DEFAULT_WEATHER_LOCATION = 'Richmond, VA, USA';
const BOUNDS_KEYS = ['x', 'y', 'w', 'h'] as const;

interface QueuedMutation {
  action: string;
  run: () => void;
}

interface ActionEntry {
  read: boolean;
  invoke: (args: unknown[]) => unknown;
}

function plainChannel(channel: Channel): Channel {
  return { name: channel.name, collections: [...channel.collections] };
}

function featureName(id: FeatureId): string {
  return FeatureId[id].toLowerCase();
}

function validateBounds(value: unknown, action: string): WindowBounds {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(
      `${action}: bounds must be an object with finite x, y, w, h`,
    );
  }
  const record = value as Record<string, unknown>;
  const bounds: WindowBounds = {};
  for (const key of BOUNDS_KEYS) {
    const field = record[key];
    if (field === undefined) continue;
    if (typeof field !== 'number' || !Number.isFinite(field)) {
      throw new Error(`${action}: bounds.${key} must be a finite number`);
    }
    bounds[key] = field;
  }
  return bounds;
}

@Injectable({ providedIn: 'root' })
export class AutomationService implements OnDestroy {
  private ready = false;
  private destroyed = false;
  private readonly queue: QueuedMutation[] = [];
  private readonly actions = new Map<string, ActionEntry>();
  private readonly api: X86AutomationApi;

  private readonly onCommand = (event: Event): void => {
    let action = '';
    try {
      const detail = (event as CustomEvent<unknown>).detail;
      if (
        typeof detail !== 'object' ||
        detail === null ||
        Array.isArray(detail)
      ) {
        throw new Error(
          'x86:command detail must be an object with action and args',
        );
      }
      const record = detail as Record<string, unknown>;
      const rawAction = record['action'];
      action = typeof rawAction === 'string' ? rawAction : String(rawAction);
      if (typeof rawAction !== 'string') {
        throw new Error('x86:command action must be a string');
      }
      if (!Array.isArray(record['args'])) {
        throw new Error('x86:command args must be an array');
      }
      const args = record['args'] as unknown[];
      const entry = this.actions.get(action);
      if (!entry) {
        this.reportError(
          action,
          new Error(`Unknown automation action "${action}"`),
        );
        return;
      }
      try {
        entry.invoke(args);
      } catch (error) {
        this.reportError(action, error);
      }
    } catch (error) {
      this.reportError(action, error);
    }
  };

  constructor(
    private readonly appRef: ApplicationRef,
    private readonly windows: WindowService,
    private readonly popUps: PopUpService,
    private readonly features: FeatureRegistry,
    private readonly winamp: WinampService,
    private readonly ambienceService: AmbienceService,
    private readonly surferService: SurferService,
    private readonly weatherService: WeatherStarService,
    private readonly desktopBounds: DesktopBounds,
    private readonly stationLinks: StationLinkService,
    @Inject(URL_SURFACE) private readonly url: StationLinkUrl,
  ) {
    this.api = {
      open: (id, bounds) => this.open(id, bounds),
      close: (id) => this.close(id),
      raise: (id) => this.raise(id),
      setBounds: (id, bounds) => this.setBounds(id, bounds),
      listWindows: () => this.listWindows(),
      openPopUp: (id) => this.openPopUp(id),
      closePopUp: () => this.closePopUp(),
      playRadio: (slug) => this.playRadio(slug),
      tuneStation: (slug) => this.tuneStation(slug),
      play: () => this.play(),
      pause: () => this.pause(),
      stop: () => this.stop(),
      next: () => this.next(),
      prev: () => this.prev(),
      reopenWinamp: () => this.reopenWinamp(),
      setWinampLayout: (layout) => this.setWinampLayout(layout),
      ambience: {
        play: () => this.ambiencePlay(),
        stop: () => this.ambienceStop(),
        toggle: () => this.ambienceToggle(),
        shuffle: () => this.ambienceShuffle(),
        mute: () => this.ambienceMute(),
        volumeUp: () => this.ambienceVolumeUp(),
        volumeDown: () => this.ambienceVolumeDown(),
        state: () => this.ambienceSnapshot(),
      },
      surfer: {
        next: () => this.surferNext(),
        toggleAutoSurf: () => this.surferToggleAutoSurf(),
        setInterval: (minutes) => this.surferSetInterval(minutes),
        state: () => this.surferSnapshot(),
      },
      weather: {
        toggle: () => this.weatherToggle(),
        setApp: (id) => this.weatherSetApp(id),
        setLocation: (location) => this.weatherSetLocation(location),
      },
      applyPreset: (name) => this.applyPreset(name),
      getState: () => this.getState(),
    };

    this.registerCommand('open', (args) =>
      this.open(args[0] as string, args[1] as WindowBounds | undefined),
    );
    this.registerCommand('close', (args) => this.close(args[0] as string));
    this.registerCommand('raise', (args) => this.raise(args[0] as string));
    this.registerCommand('setBounds', (args) =>
      this.setBounds(args[0] as string, args[1] as WindowBounds),
    );
    this.registerRead('listWindows', () => this.listWindows());
    this.registerCommand('openPopUp', (args) =>
      this.openPopUp(args[0] as string),
    );
    this.registerCommand('closePopUp', () => this.closePopUp());
    this.registerCommand('playRadio', (args) =>
      this.playRadio(args[0] as string | undefined),
    );
    this.registerCommand('tuneStation', (args) =>
      this.tuneStation(args[0] as string),
    );
    this.registerCommand('play', () => this.play());
    this.registerCommand('pause', () => this.pause());
    this.registerCommand('stop', () => this.stop());
    this.registerCommand('next', () => this.next());
    this.registerCommand('prev', () => this.prev());
    this.registerCommand('reopenWinamp', () => this.reopenWinamp());
    this.registerCommand('setWinampLayout', (args) =>
      this.setWinampLayout(args[0] as WinampLayout),
    );
    this.registerCommand('ambience.play', () => this.ambiencePlay());
    this.registerCommand('ambience.stop', () => this.ambienceStop());
    this.registerCommand('ambience.toggle', () => this.ambienceToggle());
    this.registerCommand('ambience.shuffle', () => this.ambienceShuffle());
    this.registerCommand('ambience.mute', () => this.ambienceMute());
    this.registerCommand('ambience.volumeUp', () => this.ambienceVolumeUp());
    this.registerCommand('ambience.volumeDown', () =>
      this.ambienceVolumeDown(),
    );
    this.registerRead('ambience.state', () => this.ambienceSnapshot());
    this.registerCommand('surfer.next', () => this.surferNext());
    this.registerCommand('surfer.toggleAutoSurf', () =>
      this.surferToggleAutoSurf(),
    );
    this.registerCommand('surfer.setInterval', (args) =>
      this.surferSetInterval(args[0] as number),
    );
    this.registerRead('surfer.state', () => this.surferSnapshot());
    this.registerCommand('weather.toggle', () => this.weatherToggle());
    this.registerCommand('weather.setApp', (args) =>
      this.weatherSetApp(args[0] as string),
    );
    this.registerCommand('weather.setLocation', (args) =>
      this.weatherSetLocation(args[0] as string),
    );
    this.registerCommand('applyPreset', (args) =>
      this.applyPreset(args[0] as string),
    );
    this.registerRead('getState', () => this.getState());

    window.x86 = this.api;
    window.addEventListener('x86:command', this.onCommand);
    afterNextRender(() => {
      // afterNextRender runs inside ApplicationRef's tick; defer one microtask
      // so the initial change-detection pass it triggers is not recursive.
      void Promise.resolve().then(() => this.initialise());
    });
  }

  open(id: string, bounds?: WindowBounds): void {
    this.mutate('open', () => {
      const feature = this.windowFeature(id, 'open');
      const options = {
        id: feature.id,
        title: feature.title,
        window: feature.window!,
      };
      const validated =
        bounds === undefined ? undefined : validateBounds(bounds, 'open');
      this.windows.open(options, validated);
    });
  }

  close(id: string): void {
    this.mutate('close', () => {
      const feature = this.windowFeature(id, 'close');
      this.windows.close(feature.id);
    });
  }

  raise(id: string): void {
    this.mutate('raise', () => {
      const feature = this.windowFeature(id, 'raise');
      this.windows.raise(feature.id);
    });
  }

  setBounds(id: string, bounds: WindowBounds): void {
    this.mutate('setBounds', () => {
      const feature = this.windowFeature(id, 'setBounds');
      const validated = validateBounds(bounds, 'setBounds');
      this.windows.setBounds(feature.id, validated);
    });
  }

  listWindows(): WindowSnapshot[] {
    return this.ready ? this.windows.listWindows() : [];
  }

  openPopUp(id: string): void {
    this.mutate('openPopUp', () => {
      const feature = this.findFeature(id, 'openPopUp');
      if (!POP_UP_VIEWS[feature.id]) {
        throw new Error(
          `Feature "${featureName(feature.id)}" has no Pop-up view`,
        );
      }
      this.popUps.open(feature.id);
    });
  }

  closePopUp(): void {
    this.mutate('closePopUp', () => {
      this.popUps.close();
    });
  }

  playRadio(slug?: string): void {
    this.mutate('playRadio', () => {
      this.winamp.playRadio(slug);
    });
  }

  tuneStation(slug: string): void {
    this.mutate('tuneStation', () => {
      this.winamp.tuneStation(slug);
    });
  }

  play(): void {
    this.mutate('play', () => {
      this.winamp.play();
    });
  }

  pause(): void {
    this.mutate('pause', () => {
      this.winamp.pause();
    });
  }

  stop(): void {
    this.mutate('stop', () => {
      this.winamp.stop();
    });
  }

  next(): void {
    this.mutate('next', () => {
      this.winamp.next();
    });
  }

  prev(): void {
    this.mutate('prev', () => {
      this.winamp.prev();
    });
  }

  reopenWinamp(): void {
    this.mutate('reopenWinamp', () => {
      this.winamp.reopenWinamp();
    });
  }

  setWinampLayout(layout: WinampLayout): void {
    this.mutate('setWinampLayout', () => {
      this.winamp.setWinampLayout(layout);
    });
  }

  ambiencePlay(): void {
    this.mutate('ambience.play', () => {
      this.ambienceService.play();
    });
  }

  ambienceStop(): void {
    this.mutate('ambience.stop', () => {
      this.ambienceService.stop();
    });
  }

  ambienceToggle(): void {
    this.mutate('ambience.toggle', () => {
      this.ambienceService.togglePlayback();
    });
  }

  ambienceShuffle(): void {
    this.mutate('ambience.shuffle', () => {
      this.ambienceService.shuffle();
    });
  }

  ambienceMute(): void {
    this.mutate('ambience.mute', () => {
      this.ambienceService.toggle();
    });
  }

  ambienceVolumeUp(): void {
    this.mutate('ambience.volumeUp', () => {
      this.ambienceService.volumeUp();
    });
  }

  ambienceVolumeDown(): void {
    this.mutate('ambience.volumeDown', () => {
      this.ambienceService.volumeDown();
    });
  }

  ambienceSnapshot(): AmbienceStateSnapshot {
    if (!this.ready) {
      return {
        sound: null,
        volume: DEFAULT_VOLUME,
        muted: false,
        playing: false,
      };
    }
    const state = this.ambienceService.state();
    return {
      sound: state.sound ? { ...state.sound } : null,
      volume: state.volume,
      muted: state.muted,
      playing: state.playing,
    };
  }

  surferNext(): void {
    this.mutate('surfer.next', () => {
      this.surferService.next();
    });
  }

  surferToggleAutoSurf(): void {
    this.mutate('surfer.toggleAutoSurf', () => {
      this.surferService.toggleAutoSurf();
    });
  }

  surferSetInterval(minutes: number): void {
    this.mutate('surfer.setInterval', () => {
      this.surferService.setInterval(minutes);
    });
  }

  surferSnapshot(): SurferStateSnapshot {
    if (!this.ready) {
      return {
        channel: plainChannel(CHANNELS[0]),
        autoSurf: false,
        intervalMinutes: DEFAULT_SURF_INTERVAL,
        videoUrl: null,
      };
    }
    return {
      channel: plainChannel(this.surferService.currentChannel()),
      autoSurf: this.surferService.autoSurf(),
      intervalMinutes: this.surferService.intervalMinutes(),
      videoUrl: this.surferService.videoUrl(),
    };
  }

  weatherToggle(): void {
    this.mutate('weather.toggle', () => {
      this.weatherService.toggle();
    });
  }

  weatherSetApp(id: string): void {
    this.mutate('weather.setApp', () => {
      this.weatherService.setActiveApp(id);
    });
  }

  weatherSetLocation(location: string): void {
    this.mutate('weather.setLocation', () => {
      this.weatherService.updateLocation(location);
    });
  }

  weatherSnapshot(): WeatherStateSnapshot {
    if (!this.ready) {
      return {
        app: DEFAULT_WEATHER_APP,
        location: DEFAULT_WEATHER_LOCATION,
      };
    }
    return {
      app: this.weatherService.activeAppId(),
      location: this.weatherService.location(),
    };
  }
  applyPreset(name: string): void {
    this.mutate('applyPreset', () => {
      this.applyPresetNow(name);
    });
  }

  getState(): AutomationState {
    const winamp = this.ready ? this.winamp.getState() : null;
    return {
      ready: this.ready,
      windows: this.listWindows(),
      popUp: this.ready ? this.activePopUpId() : null,
      radio: winamp
        ? {
            playbackState: winamp.playbackState,
            currentStation: winamp.currentStation,
            selectedStation: winamp.selectedStation,
          }
        : {
            playbackState: 'none',
            currentStation: null,
            selectedStation: null,
          },
      winampWindows: winamp ? winamp.winampWindows : defaultWinampWindows(),
      ambience: this.ambienceSnapshot(),
      surfer: this.surferSnapshot(),
      weather: this.weatherSnapshot(),
    };
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.queue.length = 0;
    window.removeEventListener('x86:command', this.onCommand);
    if (window.x86 === this.api) {
      Reflect.deleteProperty(window, 'x86');
    }
  }

  /**
   * Runs before queued commands: the initial Station link selection has
   * already applied during StationLinkService construction; here ?preset runs,
   * then ?autoplay=1 tunes the resolved Station, and each failure is reported
   * without blocking startup.
   */
  protected applyUrlBootstrap(): void {
    const search = this.url.search();
    const pathname = this.url.pathname();
    const params = new URLSearchParams(search);
    const preset = params.get('preset');
    if (preset !== null) {
      try {
        this.applyPresetNow(preset);
      } catch (error) {
        this.reportError('applyPreset', error);
      }
    }
    if (params.get('autoplay') !== '1') {
      return;
    }
    const station =
      stationFromPath(pathname, Stations.stations) ??
      stationFromQuery(search, Stations.stations) ??
      this.stationLinks.selectedStation();
    if (!station) {
      // pi-lens-ignore: no-console-except-error — an autoplay link with no resolved Station warns and no-ops.
      console.warn(
        'x86 automation: autoplay=1 requested but no Station was resolved',
      );
      return;
    }
    try {
      this.winamp.tuneStation(station.slug);
    } catch (error) {
      this.reportError('tuneStation', error);
    }
  }

  private applyPresetNow(name: string): void {
    const element = this.desktopBounds.element;
    if (!element) {
      throw new Error('applyPreset: Desktop bounds are not published yet');
    }
    const rect = element.getBoundingClientRect();
    const resolved = resolvePreset(name, {
      width: rect.width,
      height: rect.height,
    });
    const listed = new Set<string>(resolved.windows.map((window) => window.id));
    for (const feature of this.features.features) {
      if (feature.window && !listed.has(featureName(feature.id))) {
        this.windows.close(feature.id);
      }
    }
    for (const item of resolved.windows) {
      const feature = this.windowFeature(item.id, 'applyPreset');
      this.windows.open(
        {
          id: feature.id,
          title: feature.title,
          window: feature.window!,
        },
        item.bounds,
      );
      this.windows.setBounds(feature.id, item.bounds);
      this.windows.raise(feature.id);
    }
    this.winamp.setWinampLayout(resolved.winamp);
  }

  private registerCommand(
    action: string,
    invoke: (args: unknown[]) => unknown,
  ): void {
    this.actions.set(action, { read: false, invoke });
  }

  private registerRead(
    action: string,
    invoke: (args: unknown[]) => unknown,
  ): void {
    this.actions.set(action, { read: true, invoke });
  }

  private initialise(): void {
    if (this.destroyed || this.ready) return;
    this.applyUrlBootstrap();
    this.flushQueue();
    this.appRef.tick();
    this.ready = true;
    window.dispatchEvent(new CustomEvent('x86:ready'));
  }

  private mutate(action: string, run: () => void): void {
    if (!this.ready) {
      this.queue.push({ action, run });
      return;
    }
    run();
    this.appRef.tick();
  }

  private flushQueue(): void {
    for (const item of this.queue.splice(0)) {
      try {
        item.run();
      } catch (error) {
        this.reportError(item.action, error);
      }
      this.appRef.tick();
    }
  }

  private reportError(action: string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    // pi-lens-ignore: no-console-except-error — automation failures must be logged and reported via x86:error.
    console.error(`x86 automation: ${action} failed: ${message}`);
    window.dispatchEvent(
      new CustomEvent('x86:error', { detail: { action, message } }),
    );
  }

  private activePopUpId(): string | null {
    const id = this.popUps.activeId();
    return id === null ? null : featureName(id);
  }

  private findFeature(id: unknown, action: string): Feature {
    if (typeof id !== 'string') {
      throw new Error(`${action}: Feature id must be a string`);
    }
    const name = id.toLowerCase();
    const feature = this.features.features.find(
      (candidate) => featureName(candidate.id) === name,
    );
    if (!feature) {
      throw new Error(`Unknown Feature "${id}"`);
    }
    return feature;
  }

  private windowFeature(id: unknown, action: string): Feature {
    const feature = this.findFeature(id, action);
    if (!feature.window) {
      throw new Error(`Feature "${featureName(feature.id)}" has no Window`);
    }
    return feature;
  }
}
