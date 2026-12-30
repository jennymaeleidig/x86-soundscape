import {
  ApplicationRef,
  Inject,
  Injectable,
  OnDestroy,
  afterNextRender,
} from '@angular/core';
import { AmbienceService } from '../ambience/ambience';
import { SurferService } from '../surfer/surfer.service';
import { WeatherStarService } from '../weather-star/weather-star.service';
import { FeatureRegistry } from '../feature/feature-registry';
import { externalFeatureId } from '../feature/feature';
import { PopUpService } from '../pop-up/pop-up.service';
import { POP_UP_VIEWS } from '../pop-up/pop-up.shapes';
import { WindowService } from '../window/window.service';
import { DesktopBounds } from '../window/desktop-bounds';
import { WinampService } from '../winamp/winamp.service';
import {
  validateWinampLayout,
  validateWinampWindowId,
  type WinampLayout,
  type WinampWindowId,
} from '../winamp/layout';
import type {
  AutomationState,
  X86AutomationApi,
  X86CommandDetail,
  X86ErrorDetail,
} from './automation.types';
import type { WindowBounds } from '../window/window.bounds';
import { StationLinkService } from '../station-link/station-link.service';
import type { StationLinkUrl } from '../station-link/station-link';
import { URL_SURFACE } from '../station-link/url-surface';
import { isRecord } from '../guards';
import {
  optionalArgString,
  requireArgBoolean,
  requireArgInteger,
  requireArgNumber,
  requireArgString,
  validateBounds,
} from './validation';
import { findFeature, windowFeature, windowOptions } from './features';
import { applyUrlBootstrap } from './bootstrap';
import { applyLayoutPreset } from './apply-preset';
import {
  ambienceSnapshot,
  buildAutomationState,
  defaultAmbienceSnapshot,
  defaultSurferSnapshot,
  defaultWeatherSnapshot,
  surferSnapshot,
} from './snapshot';

interface QueuedMutation {
  action: string;
  run: () => void;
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

  private initialise(): void {
    if (this.destroyed || this.ready) return;
    applyUrlBootstrap({
      url: this.url,
      selectedStation: () => this.stationLinks.selectedStation(),
      tuneStation: (slug) => this.winamp.tuneStation(slug),
      applyPreset: (name) => this.applyPresetNow(name),
      reportError: (action, error) => this.reportError(action, error),
    });
    this.flushQueue();
    this.appRef.tick();
    this.ready = true;
    window.dispatchEvent(new CustomEvent('x86:ready'));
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
          const feature = windowFeature(this.features, id, 'open');
          this.windows.open(windowOptions(feature), bounds);
        },
      ),
      close: this.mutatingAction(
        'close',
        (args): [id: string] => [
          requireArgString(args, 0, 'close', 'Feature id'),
        ],
        (id) => {
          const feature = windowFeature(this.features, id, 'close');
          this.windows.close(feature.id);
        },
      ),
      hide: this.mutatingAction(
        'hide',
        (args): [id: string] => [
          requireArgString(args, 0, 'hide', 'Feature id'),
        ],
        (id) => {
          const feature = windowFeature(this.features, id, 'hide');
          this.windows.hide(feature.id);
        },
      ),
      show: this.mutatingAction(
        'show',
        (args): [id: string] => [
          requireArgString(args, 0, 'show', 'Feature id'),
        ],
        (id) => {
          const feature = windowFeature(this.features, id, 'show');
          this.windows.show(feature.id);
        },
      ),
      raise: this.mutatingAction(
        'raise',
        (args): [id: string] => [
          requireArgString(args, 0, 'raise', 'Feature id'),
        ],
        (id) => {
          const feature = windowFeature(this.features, id, 'raise');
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
          const feature = windowFeature(this.features, id, 'setBounds');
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
          const feature = findFeature(this.features, id, 'openPopUp');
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
      scrollPlaylist: this.mutatingAction(
        'scrollPlaylist',
        (args): [delta: number] => [
          requireArgInteger(args, 0, 'scrollPlaylist', 'delta'),
        ],
        (delta) => {
          this.winamp.scrollPlaylist(delta);
        },
      ),
      setPlaylistScroll: this.mutatingAction(
        'setPlaylistScroll',
        (args): [position: number] => [
          requireArgInteger(args, 0, 'setPlaylistScroll', 'position'),
        ],
        (position) => {
          this.winamp.setPlaylistScroll(position);
        },
      ),
      reopenWinamp: this.mutatingAction('reopenWinamp', noArgs, () => {
        this.winamp.reopenWinamp();
      }),
      openWinampWindow: this.mutatingAction(
        'openWinampWindow',
        (args): [id: WinampWindowId] => [validateWinampWindowId(args[0])],
        (id) => {
          this.winamp.openWinampWindow(id);
        },
      ),
      closeWinampWindow: this.mutatingAction(
        'closeWinampWindow',
        (args): [id: WinampWindowId] => [validateWinampWindowId(args[0])],
        (id) => {
          this.winamp.closeWinampWindow(id);
        },
      ),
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
        setAutoSurf: this.mutatingAction(
          'surfer.setAutoSurf',
          (args): [autoSurf: boolean] => [
            requireArgBoolean(args, 0, 'surfer.setAutoSurf', 'autoSurf'),
          ],
          (autoSurf) => {
            this.surferService.setAutoSurf(autoSurf);
          },
        ),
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
    applyLayoutPreset(name, {
      desktopBounds: this.desktopBounds,
      features: this.features,
      windows: this.windows,
      winamp: this.winamp,
    });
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
    const ready = this.ready;
    const winamp = ready ? this.winamp.getState() : null;
    return buildAutomationState({
      ready,
      windows: ready ? this.windows.listWindows() : [],
      popUp: ready ? this.activePopUpId() : null,
      winamp,
      ambience: this.ambienceSnapshot(),
      surfer: this.surferSnapshot(),
      weather: ready
        ? {
            app: this.weatherService.activeAppId(),
            location: this.weatherService.location(),
          }
        : defaultWeatherSnapshot(),
    });
  }

  private ambienceSnapshot() {
    return this.ready
      ? ambienceSnapshot(this.ambienceService.state())
      : defaultAmbienceSnapshot();
  }

  private surferSnapshot() {
    return this.ready
      ? surferSnapshot(
          this.surferService.currentChannel(),
          this.surferService.autoSurf(),
          this.surferService.intervalMinutes(),
          this.surferService.videoUrl(),
        )
      : defaultSurferSnapshot();
  }

  private activePopUpId(): string | null {
    const id = this.popUps.activeId();
    return id === null ? null : externalFeatureId(id);
  }
}
