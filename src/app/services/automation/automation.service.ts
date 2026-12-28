import {
  ApplicationRef,
  Inject,
  Injectable,
  OnDestroy,
  afterNextRender,
} from '@angular/core';
import { type Channel } from '../archive/channels';
import { AmbienceService, INITIAL_AMBIENCE_STATE } from '../ambience/ambience';
import { INITIAL_SURFER_STATE, SurferService } from '../surfer/surfer.service';
import {
  DEFAULT_WEATHER_APP,
  DEFAULT_WEATHER_LOCATION,
  WeatherStarService,
} from '../weather-star/weather-star.service';
import { FeatureRegistry } from '../feature/feature-registry';
import {
  externalFeatureId,
  type Feature,
  type WindowDescription,
} from '../feature/feature';
import { PopUpService } from '../pop-up/pop-up.service';
import { POP_UP_VIEWS } from '../pop-up/pop-up.shapes';
import { WindowService } from '../window/window.service';
import { DesktopBounds } from '../window/desktop-bounds';
import type { Options } from '../window/window.options';
import { WinampService } from '../winamp/winamp.service';
import {
  defaultWinampWindows,
  validateWinampLayout,
  type WinampLayout,
} from '../winamp/layout';
import type {
  AmbienceStateSnapshot,
  AutomationState,
  SurferStateSnapshot,
  WeatherStateSnapshot,
  X86AutomationApi,
  X86CommandDetail,
  X86ErrorDetail,
} from './automation.types';
import { WINDOW_BOUNDS_KEYS, type WindowBounds } from '../window/window.bounds';
import { resolvePreset } from './presets';
import Stations from '../../data/stations';
import { StationLinkService } from '../station-link/station-link.service';
import {
  stationFromPath,
  stationFromQuery,
  type StationLinkUrl,
} from '../station-link/station-link';
import { URL_SURFACE } from '../station-link/url-surface';

interface QueuedMutation {
  action: string;
  run: () => void;
}

type WindowFeature = Feature & { window: WindowDescription };

function hasWindow(feature: Feature): feature is WindowFeature {
  return feature.window !== undefined;
}

function windowOptions(feature: WindowFeature): Options {
  return { id: feature.id, title: feature.title, window: feature.window };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function plainChannel(channel: Channel): Channel {
  return { name: channel.name, collections: [...channel.collections] };
}

function validateBounds(value: unknown, action: string): WindowBounds {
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

function requireArgString(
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

function optionalArgString(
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

function requireArgNumber(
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

@Injectable({ providedIn: 'root' })
export class AutomationService implements OnDestroy {
  private ready = false;
  private destroyed = false;
  private readonly queue: QueuedMutation[] = [];
  private readonly actions = new Map<
    string,
    (args: readonly unknown[]) => void
  >();
  private readonly api: X86AutomationApi;

  private readonly onCommand = (event: Event): void => {
    let action = '';
    try {
      const detail = (event as CustomEvent<unknown>).detail;
      if (!isRecord(detail)) {
        throw new Error(
          'x86:command detail must be an object with action and args',
        );
      }
      const rawAction = detail['action'];
      action = typeof rawAction === 'string' ? rawAction : String(rawAction);
      if (typeof rawAction !== 'string') {
        throw new Error('x86:command action must be a string');
      }
      const rawArgs = detail['args'];
      if (!Array.isArray(rawArgs)) {
        throw new Error('x86:command args must be an array');
      }
      const command: X86CommandDetail = { action, args: rawArgs };
      const entry = this.actions.get(command.action);
      if (!entry) {
        this.reportError(
          command.action,
          new Error(`Unknown automation action "${command.action}"`),
        );
        return;
      }
      try {
        entry(command.args);
      } catch (error) {
        this.reportError(command.action, error);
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
    this.api = this.buildApi();

    window.x86 = this.api;
    window.addEventListener('x86:command', this.onCommand);
    afterNextRender(() => {
      // afterNextRender runs inside ApplicationRef's tick; defer one microtask
      // so the initial change-detection pass it triggers is not recursive.
      void Promise.resolve().then(() => this.initialise());
    });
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

  private buildApi(): X86AutomationApi {
    const noArgs = (): [] => [];
    return {
      open: this.mutatingAction(
        'open',
        (args): [id: string, bounds?: WindowBounds] => {
          const id = requireArgString(args, 0, 'open', 'Feature id');
          const bounds =
            args[1] === undefined ? undefined : validateBounds(args[1], 'open');
          return bounds === undefined ? [id] : [id, bounds];
        },
        (id: string, bounds?: WindowBounds) => {
          const feature = this.windowFeature(id, 'open');
          this.windows.open(windowOptions(feature), bounds);
        },
      ),
      close: this.mutatingAction(
        'close',
        (args): [id: string] => [
          requireArgString(args, 0, 'close', 'Feature id'),
        ],
        (id) => {
          const feature = this.windowFeature(id, 'close');
          this.windows.close(feature.id);
        },
      ),
      raise: this.mutatingAction(
        'raise',
        (args): [id: string] => [
          requireArgString(args, 0, 'raise', 'Feature id'),
        ],
        (id) => {
          const feature = this.windowFeature(id, 'raise');
          this.windows.raise(feature.id);
        },
      ),
      setBounds: this.mutatingAction(
        'setBounds',
        (args): [id: string, bounds: WindowBounds] => [
          requireArgString(args, 0, 'setBounds', 'Feature id'),
          validateBounds(args[1], 'setBounds'),
        ],
        (id, bounds) => {
          const feature = this.windowFeature(id, 'setBounds');
          this.windows.setBounds(feature.id, bounds);
        },
      ),
      listWindows: this.readAction('listWindows', noArgs, () =>
        this.ready ? this.windows.listWindows() : [],
      ),
      openPopUp: this.mutatingAction(
        'openPopUp',
        (args): [id: string] => [
          requireArgString(args, 0, 'openPopUp', 'Feature id'),
        ],
        (id) => {
          const feature = this.findFeature(id, 'openPopUp');
          if (!POP_UP_VIEWS[feature.id]) {
            throw new Error(
              `Feature "${externalFeatureId(feature.id)}" has no Pop-up view`,
            );
          }
          this.popUps.open(feature.id);
        },
      ),
      closePopUp: this.mutatingAction('closePopUp', noArgs, () => {
        this.popUps.close();
      }),
      playRadio: this.mutatingAction(
        'playRadio',
        (args): [slug?: string] => {
          const slug = optionalArgString(args, 0, 'playRadio', 'Station slug');
          return slug === undefined ? [] : [slug];
        },
        (slug?: string) => {
          this.winamp.playRadio(slug);
        },
      ),
      tuneStation: this.mutatingAction(
        'tuneStation',
        (args): [slug: string] => [
          requireArgString(args, 0, 'tuneStation', 'Station slug'),
        ],
        (slug) => {
          this.winamp.tuneStation(slug);
        },
      ),
      play: this.mutatingAction('play', noArgs, () => {
        this.winamp.play();
      }),
      pause: this.mutatingAction('pause', noArgs, () => {
        this.winamp.pause();
      }),
      stop: this.mutatingAction('stop', noArgs, () => {
        this.winamp.stop();
      }),
      next: this.mutatingAction('next', noArgs, () => {
        this.winamp.next();
      }),
      prev: this.mutatingAction('prev', noArgs, () => {
        this.winamp.prev();
      }),
      reopenWinamp: this.mutatingAction('reopenWinamp', noArgs, () => {
        this.winamp.reopenWinamp();
      }),
      setWinampLayout: this.mutatingAction(
        'setWinampLayout',
        (args): [layout: WinampLayout] => [validateWinampLayout(args[0])],
        (layout) => {
          this.winamp.setWinampLayout(layout);
        },
      ),
      ambience: {
        play: this.mutatingAction('ambience.play', noArgs, () => {
          this.ambienceService.play();
        }),
        stop: this.mutatingAction('ambience.stop', noArgs, () => {
          this.ambienceService.stop();
        }),
        toggle: this.mutatingAction('ambience.toggle', noArgs, () => {
          this.ambienceService.togglePlayback();
        }),
        shuffle: this.mutatingAction('ambience.shuffle', noArgs, () => {
          this.ambienceService.shuffle();
        }),
        mute: this.mutatingAction('ambience.mute', noArgs, () => {
          this.ambienceService.toggle();
        }),
        volumeUp: this.mutatingAction('ambience.volumeUp', noArgs, () => {
          this.ambienceService.volumeUp();
        }),
        volumeDown: this.mutatingAction('ambience.volumeDown', noArgs, () => {
          this.ambienceService.volumeDown();
        }),
        state: this.readAction('ambience.state', noArgs, () =>
          this.ambienceSnapshot(),
        ),
      },
      surfer: {
        next: this.mutatingAction('surfer.next', noArgs, () => {
          this.surferService.next();
        }),
        toggleAutoSurf: this.mutatingAction(
          'surfer.toggleAutoSurf',
          noArgs,
          () => {
            this.surferService.toggleAutoSurf();
          },
        ),
        setInterval: this.mutatingAction(
          'surfer.setInterval',
          (args): [minutes: number] => [
            requireArgNumber(args, 0, 'surfer.setInterval', 'minutes'),
          ],
          (minutes) => {
            this.surferService.setInterval(minutes);
          },
        ),
        state: this.readAction('surfer.state', noArgs, () =>
          this.surferSnapshot(),
        ),
      },
      weather: {
        toggle: this.mutatingAction('weather.toggle', noArgs, () => {
          this.weatherService.toggle();
        }),
        setApp: this.mutatingAction(
          'weather.setApp',
          (args): [id: string] => [
            requireArgString(args, 0, 'weather.setApp', 'Weather source id'),
          ],
          (id) => {
            this.weatherService.setActiveApp(id);
          },
        ),
        setLocation: this.mutatingAction(
          'weather.setLocation',
          (args): [location: string] => [
            requireArgString(args, 0, 'weather.setLocation', 'location'),
          ],
          (location) => {
            this.weatherService.updateLocation(location);
          },
        ),
      },
      applyPreset: this.mutatingAction(
        'applyPreset',
        (args): [name: string] => [
          requireArgString(args, 0, 'applyPreset', 'preset name'),
        ],
        (name) => {
          this.applyPresetNow(name);
        },
      ),
      getState: this.readAction('getState', noArgs, () => this.getState()),
    };
  }

  /**
   * Defines one mutating action once: its command path, its argument
   * narrowing, and its effect. The returned typed function is the API method,
   * while the same handler backs x86:command, so direct calls and events
   * validate identically. Before ready the raw arguments are queued and
   * validated when the queue runs; after ready a failure throws to a direct
   * caller or is caught and reported by the command bus.
   */
  private mutatingAction<A extends unknown[]>(
    name: string,
    parse: (args: readonly unknown[]) => A,
    perform: (...args: A) => void,
  ): (...args: A) => void {
    const run = (rawArgs: readonly unknown[]): void => {
      perform(...parse(rawArgs));
    };
    const handler = (rawArgs: readonly unknown[]): void => {
      if (!this.ready) {
        this.queue.push({ action: name, run: () => run(rawArgs) });
        return;
      }
      run(rawArgs);
      this.appRef.tick();
    };
    this.actions.set(name, handler);
    return (...args: A): void => handler(args);
  }

  /** Defines one read-only action once for both the API and x86:command. */
  private readAction<A extends unknown[], R>(
    name: string,
    parse: (args: readonly unknown[]) => A,
    perform: (...args: A) => R,
  ): (...args: A) => R {
    const handler = (rawArgs: readonly unknown[]): R =>
      perform(...parse(rawArgs));
    this.actions.set(name, handler);
    return (...args: A): R => handler(args);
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
      if (hasWindow(feature) && !listed.has(externalFeatureId(feature.id))) {
        this.windows.close(feature.id);
      }
    }
    for (const item of resolved.windows) {
      const feature = this.windowFeature(item.id, 'applyPreset');
      this.windows.open(windowOptions(feature), item.bounds);
      this.windows.setBounds(feature.id, item.bounds);
      this.windows.raise(feature.id);
    }
    this.winamp.setWinampLayout(resolved.winamp);
  }

  private initialise(): void {
    if (this.destroyed || this.ready) return;
    this.applyUrlBootstrap();
    this.flushQueue();
    this.appRef.tick();
    this.ready = true;
    window.dispatchEvent(new CustomEvent('x86:ready'));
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
      new CustomEvent<X86ErrorDetail>('x86:error', {
        detail: { action, message },
      }),
    );
  }

  private getState(): AutomationState {
    const winamp = this.ready ? this.winamp.getState() : null;
    return {
      ready: this.ready,
      windows: this.ready ? this.windows.listWindows() : [],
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

  private ambienceSnapshot(): AmbienceStateSnapshot {
    if (!this.ready) {
      return { ...INITIAL_AMBIENCE_STATE };
    }
    const state = this.ambienceService.state();
    return {
      sound: state.sound ? { ...state.sound } : null,
      volume: state.volume,
      muted: state.muted,
      playing: state.playing,
    };
  }

  private surferSnapshot(): SurferStateSnapshot {
    if (!this.ready) {
      return {
        channel: plainChannel(INITIAL_SURFER_STATE.channel),
        autoSurf: INITIAL_SURFER_STATE.autoSurf,
        intervalMinutes: INITIAL_SURFER_STATE.intervalMinutes,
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

  private weatherSnapshot(): WeatherStateSnapshot {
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

  private activePopUpId(): string | null {
    const id = this.popUps.activeId();
    return id === null ? null : externalFeatureId(id);
  }

  private findFeature(id: unknown, action: string): Feature {
    if (typeof id !== 'string') {
      throw new Error(`${action}: Feature id must be a string`);
    }
    const name = id.toLowerCase();
    const feature = this.features.features.find(
      (candidate) => externalFeatureId(candidate.id) === name,
    );
    if (!feature) {
      throw new Error(`Unknown Feature "${id}"`);
    }
    return feature;
  }

  private windowFeature(id: unknown, action: string): WindowFeature {
    const feature = this.findFeature(id, action);
    if (!hasWindow(feature)) {
      throw new Error(
        `Feature "${externalFeatureId(feature.id)}" has no Window`,
      );
    }
    return feature;
  }
}
