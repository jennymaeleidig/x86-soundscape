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
import type { WinampLayout, WinampWindowId } from '../winamp/layout';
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
import { findFeature, windowFeature, windowOptions } from './features';
import { applyUrlBootstrap } from './bootstrap';
import {
  applyLayoutDefinition,
  applyLayoutPreset,
  type ApplyLayoutDeps,
} from './apply-layout';
import type { NormalizedLayoutDefinition } from './layout-definition';
import { assertAutoSurfInterval } from '../surfer/surfer.service';
import {
  actionArgs,
  booleanArg,
  boundsArg,
  integerArg,
  layoutDefinitionArg,
  noArgsSpec,
  numberArg,
  optionalArgsArrayArg,
  stringArg,
  winampLayoutArg,
  winampWindowIdArg,
  type ActionArgsSpec,
} from './action-spec';
import {
  buildCapabilities,
  capabilityCatalogs,
  createCapabilitySchemas,
  featureCatalogs,
  type ActionDescriptor,
  type CapabilityCatalogs,
  type CapabilityManifest,
  type CapabilitySchemas,
} from './capabilities';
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
  private initialising = false;
  private destroyed = false;
  private readonly queue: QueuedMutation[] = [];
  private readonly readyWaiters: ((state: AutomationState) => void)[] = [];
  private readonly actions = new Map<
    string,
    (args: readonly unknown[]) => unknown
  >();
  private readonly descriptors = new Map<string, ActionDescriptor>();
  private readonly capabilityCatalogs: CapabilityCatalogs;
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
    this.capabilityCatalogs = capabilityCatalogs(
      this.features.features,
      POP_UP_VIEWS,
    );
    this.api = this.buildApi(createCapabilitySchemas(this.capabilityCatalogs));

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
    this.readyWaiters.length = 0;
    window.removeEventListener('x86:command', this.onCommand);
    if (window.x86 === this.api) {
      Reflect.deleteProperty(window, 'x86');
    }
  }

  private async initialise(): Promise<void> {
    if (this.destroyed || this.ready || this.initialising) return;
    this.initialising = true;
    try {
      await Promise.all([
        this.winamp.whenReady(),
        this.stationLinks.whenReady(),
      ]);
    } catch (error) {
      this.initialising = false;
      if (!this.destroyed) {
        this.reportError('initialise', error);
      }
      return;
    }
    if (this.destroyed || this.ready) return;
    this.stationLinks.init();
    const pending = this.queue.splice(0);
    applyUrlBootstrap({
      url: this.url,
      selectedStation: () => this.stationLinks.selectedStation(),
      enqueue: (action, args) => {
        this.invokeAction(action, args);
      },
    });
    this.queue.push(...pending);
    this.flushQueue();
    this.appRef.tick();
    this.ready = true;
    window.dispatchEvent(new CustomEvent('x86:ready'));
    for (const resolve of this.readyWaiters.splice(0)) {
      resolve(this.getState());
    }
  }

  private buildApi(schemas: CapabilitySchemas): X86AutomationApi {
    const noArgs = noArgsSpec();
    const featureId = () =>
      stringArg('Feature id', schemas.WINDOW_ID, { skipEnum: true });
    return {
      open: this.mutatingAction(
        'open',
        actionArgs<[string, WindowBounds | undefined]>(
          [featureId(), boundsArg(true)],
          1,
        ),
        (id, bounds) => {
          const feature = windowFeature(this.features, id, 'open');
          this.windows.open(windowOptions(feature), bounds);
        },
      ),
      close: this.mutatingAction(
        'close',
        actionArgs<[string]>([featureId()]),
        (id) => {
          const feature = windowFeature(this.features, id, 'close');
          this.windows.close(feature.id);
        },
      ),
      hide: this.mutatingAction(
        'hide',
        actionArgs<[string]>([featureId()]),
        (id) => {
          const feature = windowFeature(this.features, id, 'hide');
          this.windows.hide(feature.id);
        },
      ),
      show: this.mutatingAction(
        'show',
        actionArgs<[string]>([featureId()]),
        (id) => {
          const feature = windowFeature(this.features, id, 'show');
          this.windows.show(feature.id);
        },
      ),
      raise: this.mutatingAction(
        'raise',
        actionArgs<[string]>([featureId()]),
        (id) => {
          const feature = windowFeature(this.features, id, 'raise');
          this.windows.raise(feature.id);
        },
      ),
      setBounds: this.mutatingAction(
        'setBounds',
        actionArgs<[string, WindowBounds]>([featureId(), boundsArg()]),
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
        actionArgs<[string]>([
          stringArg('Feature id', schemas.POP_UP_ID, { skipEnum: true }),
        ]),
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
        actionArgs<[string | undefined]>(
          [
            stringArg('Station slug', schemas.STATION_SLUG, {
              optional: true,
              enumError: (value) => `Unknown Station slug "${value}"`,
            }),
          ],
          0,
        ),
        (slug) => {
          this.winamp.playRadio(slug);
        },
      ),
      tuneStation: this.mutatingAction(
        'tuneStation',
        actionArgs<[string]>([
          stringArg('Station slug', schemas.STATION_SLUG, {
            enumError: (value) => `Unknown Station slug "${value}"`,
          }),
        ]),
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
      togglePlayback: this.mutatingAction('togglePlayback', noArgs, () => {
        this.winamp.togglePlayback();
      }),
      next: this.mutatingAction('next', noArgs, () => {
        this.winamp.next();
      }),
      prev: this.mutatingAction('prev', noArgs, () => {
        this.winamp.prev();
      }),
      scrollPlaylist: this.mutatingAction(
        'scrollPlaylist',
        actionArgs<[number]>([integerArg('delta')]),
        (delta) => {
          this.winamp.scrollPlaylist(delta);
        },
      ),
      setPlaylistScroll: this.mutatingAction(
        'setPlaylistScroll',
        actionArgs<[number]>([integerArg('position')]),
        (position) => {
          this.winamp.setPlaylistScroll(position);
        },
      ),
      reopenWinamp: this.mutatingAction('reopenWinamp', noArgs, () => {
        this.winamp.reopenWinamp();
      }),
      openWinampWindow: this.mutatingAction(
        'openWinampWindow',
        actionArgs<[WinampWindowId]>([
          winampWindowIdArg(schemas.WINAMP_WINDOW_ID),
        ]),
        (id) => {
          this.winamp.openWinampWindow(id);
        },
      ),
      closeWinampWindow: this.mutatingAction(
        'closeWinampWindow',
        actionArgs<[WinampWindowId]>([
          winampWindowIdArg(schemas.WINAMP_WINDOW_ID),
        ]),
        (id) => {
          this.winamp.closeWinampWindow(id);
        },
      ),
      setWinampLayout: this.mutatingAction(
        'setWinampLayout',
        actionArgs<[WinampLayout]>([winampLayoutArg(schemas.WINAMP_LAYOUT)]),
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
        setMuted: this.mutatingAction(
          'ambience.setMuted',
          actionArgs<[boolean]>([booleanArg('muted')]),
          (muted) => {
            this.ambienceService.setMuted(muted);
          },
        ),
        setVolume: this.mutatingAction(
          'ambience.setVolume',
          actionArgs<[number]>([numberArg('volume')]),
          (volume) => {
            this.ambienceService.setVolume(volume);
          },
        ),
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
          actionArgs<[boolean]>([booleanArg('autoSurf')]),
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
          actionArgs<[number]>([
            numberArg(
              'minutes',
              schemas.SURFER_INTERVAL,
              assertAutoSurfInterval,
            ),
          ]),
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
          actionArgs<[string]>([
            stringArg('Weather source id', schemas.WEATHER_SOURCE_ID, {
              enumError: (value) => `Unknown Weather source "${value}"`,
            }),
          ]),
          (id) => {
            this.weatherService.setActiveApp(id);
          },
        ),
        setLocation: this.mutatingAction(
          'weather.setLocation',
          actionArgs<[string]>([stringArg('location')]),
          (location) => {
            this.weatherService.updateLocation(location);
          },
        ),
      },
      applyPreset: this.mutatingAction(
        'applyPreset',
        actionArgs<[string]>([
          stringArg('preset name', schemas.PRESET_NAME, {
            enumError: (value) => `Unknown layout preset "${value}"`,
          }),
        ]),
        (name) => {
          this.applyPresetNow(name);
        },
      ),
      applyLayout: this.mutatingAction(
        'applyLayout',
        actionArgs<[NormalizedLayoutDefinition]>([
          layoutDefinitionArg(
            schemas.layoutDefinition,
            featureCatalogs(this.features.features),
          ),
        ]),
        (definition) => {
          applyLayoutDefinition(definition, this.applyLayoutDeps());
        },
        'Validate and apply one declarative layout definition.',
      ),
      getState: this.readAction('getState', noArgs, () => this.getState()),
      whenReady: this.readAction(
        'whenReady',
        noArgs,
        () => this.whenReady(),
        'Resolve with the ready snapshot, waiting until the app is ready.',
      ),
      invoke: this.readAction(
        'invoke',
        actionArgs<[string, unknown[] | undefined]>(
          [stringArg('action'), optionalArgsArrayArg({ type: 'array' })],
          1,
        ),
        (action, invokeArgs = []) => this.invokeAction(action, invokeArgs),
        'Run any action path through the same registry as direct calls.',
      ),
      getCapabilities: this.readAction(
        'getCapabilities',
        noArgs,
        () => this.getCapabilities(),
        'A stable, JSON-serializable capability manifest.',
      ),
    };
  }

  /**
   * Defines one mutating action once: its command path, its argument schema,
   * its argument narrowing, and its effect. The returned typed function is the
   * API method, while the same handler backs x86:command and invoke, so direct
   * calls and events validate identically. Before ready the raw arguments are
   * queued and validated when the queue runs; after ready a failure throws to
   * a direct caller or is caught and reported by the command bus.
   */
  private mutatingAction<A extends unknown[]>(
    name: string,
    args: ActionArgsSpec<A>,
    perform: (...args: A) => void,
    description?: string,
  ): (...args: A) => void {
    const run = (rawArgs: readonly unknown[]): void => {
      perform(...args.parse(rawArgs, name));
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
    this.descriptors.set(name, {
      path: name,
      mutating: true,
      args: args.schema,
      ...(description === undefined ? {} : { description }),
    });
    return (...args: A): void => handler(args);
  }

  /** Defines one read-only action once for the API, x86:command, and invoke. */
  private readAction<A extends unknown[], R>(
    name: string,
    args: ActionArgsSpec<A>,
    perform: (...args: A) => R,
    description?: string,
  ): (...args: A) => R {
    const handler = (rawArgs: readonly unknown[]): R =>
      perform(...args.parse(rawArgs, name));
    this.actions.set(name, handler);
    this.descriptors.set(name, {
      path: name,
      mutating: false,
      args: args.schema,
      ...(description === undefined ? {} : { description }),
    });
    return (...args: A): R => handler(args);
  }

  private invokeAction(action: string, args: readonly unknown[]): unknown {
    const entry = this.actions.get(action);
    if (!entry) {
      throw new Error(`Unknown automation action "${action}"`);
    }
    return entry(args);
  }

  private whenReady(): Promise<AutomationState> {
    if (this.ready) return Promise.resolve(this.getState());
    return new Promise((resolve) => {
      this.readyWaiters.push(resolve);
    });
  }

  private getCapabilities(): CapabilityManifest {
    return buildCapabilities(
      [...this.descriptors.values()],
      this.capabilityCatalogs,
    );
  }

  private applyLayoutDeps(): ApplyLayoutDeps {
    return {
      features: this.features,
      windows: this.windows,
      winamp: this.winamp,
      ambience: this.ambienceService,
      surfer: this.surferService,
      weather: this.weatherService,
    };
  }

  private applyPresetNow(name: string): void {
    const element = this.desktopBounds.element;
    if (!element) {
      throw new Error('applyPreset: Desktop bounds are not published yet');
    }
    const rect = element.getBoundingClientRect();
    applyLayoutPreset(
      name,
      { width: rect.width, height: rect.height },
      this.applyLayoutDeps(),
    );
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
