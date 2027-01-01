import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Mock } from 'vitest';
import {
  ApplicationRef,
  type EnvironmentProviders,
  type Provider,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { drainMicrotasks, withFakeTimers } from '../../../testing/flush';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { CHANNELS } from '../archive/channels';
import { SEARCH_URL } from '../../../testing/archive-http';

import { AutomationService } from './automation.service';
import { StationLinkService } from '../station-link/station-link.service';
import Stations, { type Station } from '../../data/stations';
import { WEBAMP_ENGINE_LOADER } from '../winamp/engine';
import { DesktopBounds } from '../window/desktop-bounds';
import { MountService } from '../mount/mount';
import {
  WinampService,
  type WinampStateSnapshot,
} from '../winamp/winamp.service';
import { AmbienceService } from '../ambience/ambience';
import { SurferService } from '../surfer/surfer.service';
import { WeatherStarService } from '../weather-star/weather-star.service';
import { defaultWinampWindows } from '../winamp/layout';

interface AmbienceMock {
  state: Mock;
  play: Mock;
  stop: Mock;
  togglePlayback: Mock;
  shuffle: Mock;
  toggle: Mock;
  setMuted: Mock;
  setVolume: Mock;
  volumeUp: Mock;
  volumeDown: Mock;
}

interface SurferMock {
  currentChannel: Mock;
  videoUrl: Mock;
  autoSurf: Mock;
  intervalMinutes: Mock;
  next: Mock;
  setAutoSurf: Mock;
  toggleAutoSurf: Mock;
  setInterval: Mock;
}

interface WeatherMock {
  activeAppId: Mock;
  location: Mock;
  toggle: Mock;
  setActiveApp: Mock;
  updateLocation: Mock;
}

type WinampMock = ReturnType<typeof winampMock>;

function ambienceMock(): AmbienceMock {
  return {
    state: vi.fn(() => ({
      sound: null,
      volume: 0.5,
      muted: false,
      playing: false,
    })),
    play: vi.fn(),
    stop: vi.fn(),
    togglePlayback: vi.fn(),
    shuffle: vi.fn(),
    toggle: vi.fn(),
    setMuted: vi.fn(),
    setVolume: vi.fn(),
    volumeUp: vi.fn(),
    volumeDown: vi.fn(),
  };
}

function surferMock(): SurferMock {
  return {
    currentChannel: vi.fn(() => CHANNELS[0]),
    videoUrl: vi.fn(() => null),
    autoSurf: vi.fn(() => false),
    intervalMinutes: vi.fn(() => 5),
    next: vi.fn(),
    setAutoSurf: vi.fn(),
    toggleAutoSurf: vi.fn(),
    setInterval: vi.fn(),
  };
}

function weatherMock(): WeatherMock {
  return {
    activeAppId: vi.fn(() => 'ws4kp'),
    location: vi.fn(() => 'Richmond, VA, USA'),
    toggle: vi.fn(),
    setActiveApp: vi.fn(),
    updateLocation: vi.fn(),
  };
}

function winampMock() {
  return {
    whenReady: vi.fn(() => Promise.resolve()),
    reopenWinamp: vi.fn(),
    openWinampWindow: vi.fn(),
    closeWinampWindow: vi.fn(),
    playRadio: vi.fn(),
    tuneStation: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    togglePlayback: vi.fn(),
    next: vi.fn(),
    prev: vi.fn(),
    scrollPlaylist: vi.fn(),
    setPlaylistScroll: vi.fn(),
    setWinampLayout: vi.fn(),
    getState: vi.fn((): WinampStateSnapshot => ({
      playbackState: 'none',
      currentStation: null,
      selectedStation: null,
      playlistScrollPosition: 0,
      winampWindows: defaultWinampWindows(),
    })),
  };
}

const desktopRect =
  (width = 1000, height = 500) =>
  () =>
    ({
      left: 0,
      top: 0,
      width,
      height,
      right: width,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;

interface AutomationFixtureOptions {
  desktopRect?: () => DOMRect;
  providers?: () => (Provider | EnvironmentProviders)[];
  winamp?: WinampMock;
  ambience?: AmbienceMock | null;
  surfer?: SurferMock | null;
  weather?: WeatherMock | null;
  selectedStation?: () => Station | undefined;
  provideStationLink?: boolean;
  provideMount?: boolean;
  spyConsoleError?: boolean;
}

const activeWindowListeners: {
  type: string;
  listener: EventListenerOrEventListenerObject;
}[] = [];

type WindowListenerHelper = (
  type: string,
  listener: EventListenerOrEventListenerObject,
) => void;

function setupAutomationFixture(options: AutomationFixtureOptions = {}) {
  window.history.replaceState(null, '', '/');
  const desktop = document.createElement('div');
  desktop.className = 'desktop-bounds';
  if (options.desktopRect) desktop.getBoundingClientRect = options.desktopRect;
  document.body.append(desktop);
  const mount = vi.fn(() => ({ destroy: vi.fn() }));
  const winamp = options.winamp ?? winampMock();
  const ambience =
    options.ambience === null ? null : (options.ambience ?? ambienceMock());
  const surfer =
    options.surfer === null ? null : (options.surfer ?? surferMock());
  const weather =
    options.weather === null ? null : (options.weather ?? weatherMock());
  const onWindow: WindowListenerHelper = (type, listener) => {
    window.addEventListener(type, listener);
    activeWindowListeners.push({ type, listener });
  };
  if (options.spyConsoleError) {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  }
  const providers: (Provider | EnvironmentProviders)[] = [
    { provide: DesktopBounds, useValue: { element: desktop } },
    { provide: WinampService, useValue: winamp },
    ...(options.providers?.() ?? []),
  ];
  if (options.provideMount !== false) {
    providers.push({ provide: MountService, useValue: { mount } });
  }
  if (options.provideStationLink !== false) {
    providers.push({
      provide: StationLinkService,
      useValue: {
        selectedStation: options.selectedStation ?? (() => undefined),
        whenReady: () => Promise.resolve(),
        init: () => undefined,
      },
    });
  }
  if (ambience) {
    providers.push({ provide: AmbienceService, useValue: ambience });
  }
  if (surfer) {
    providers.push({ provide: SurferService, useValue: surfer });
  }
  if (weather) {
    providers.push({ provide: WeatherStarService, useValue: weather });
  }
  TestBed.configureTestingModule({ providers });
  return { desktop, mount, winamp, ambience, surfer, weather, onWindow };
}

function cleanupAutomationFixture(desktop: HTMLDivElement | undefined) {
  for (const { type, listener } of activeWindowListeners.splice(0)) {
    window.removeEventListener(type, listener);
  }
  TestBed.resetTestingModule();
  Reflect.deleteProperty(window, 'x86');
  desktop?.remove();
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
}

const command = (action: unknown, args: unknown = []) =>
  window.dispatchEvent(
    new CustomEvent('x86:command', { detail: { action, args } }),
  );

async function becomeReady(appRef?: ApplicationRef): Promise<void> {
  const ref = appRef ?? TestBed.inject(ApplicationRef);
  ref.tick();
  await window.x86.whenReady();
}

describe('AutomationService', () => {
  let desktop: HTMLDivElement;

  beforeEach(() => {
    desktop = setupAutomationFixture().desktop;
  });

  afterEach(() => cleanupAutomationFixture(desktop));

  it('attaches window.x86 immediately on construction', () => {
    TestBed.inject(AutomationService);

    expect(window.x86).toBeDefined();
    expect(typeof window.x86.open).toBe('function');
    expect(typeof window.x86.getState).toBe('function');
  });

  it('returns ready: false and default snapshot fields before ready without loading services', () => {
    TestBed.inject(AutomationService);

    const state = window.x86.getState();
    expect(state.ready).toBe(false);
    expect(state.windows).toEqual([]);
    expect(state.popUp).toBeNull();
    expect(state.radio).toEqual({
      playbackState: 'none',
      currentStation: null,
      selectedStation: null,
      playlistScrollPosition: 0,
    });
    expect(Object.keys(state.winampWindows).sort()).toEqual([
      'equalizer',
      'main',
      'milkdrop',
      'playlist',
    ]);
    expect(state.ambience).toEqual({
      sound: null,
      volume: 0.5,
      muted: false,
      playing: false,
    });
    expect(state.surfer).toMatchObject({
      autoSurf: false,
      intervalMinutes: 5,
      videoUrl: null,
    });
    expect(state.weather).toEqual({
      app: 'ws4kp',
      location: 'Richmond, VA, USA',
    });
  });
});

describe('AutomationService window commands and initialisation', () => {
  let desktop: HTMLDivElement;
  let onWindow: WindowListenerHelper;

  beforeEach(() => {
    ({ desktop, onWindow } = setupAutomationFixture());
  });

  afterEach(() => cleanupAutomationFixture(desktop));

  it('queues mutations before ready, then flushes them in arrival order, ticks, and emits ready once', async () => {
    const ready = vi.fn();
    const tick = vi.fn();
    onWindow('x86:ready', ready);
    TestBed.inject(AutomationService);
    const appRef = TestBed.inject(ApplicationRef);
    const realTick = appRef.tick.bind(appRef);
    vi.spyOn(appRef, 'tick').mockImplementation(() => {
      tick();
      realTick();
    });

    window.x86.open('About', { x: 1, y: 2, w: 100, h: 50 });
    window.x86.open('weather');
    window.x86.close('about');

    expect(window.x86.listWindows()).toEqual([]);
    expect(window.x86.getState().ready).toBe(false);
    expect(ready).not.toHaveBeenCalled();

    appRef.tick();
    await drainMicrotasks();

    expect(ready).toHaveBeenCalledTimes(1);
    expect(window.x86.getState().ready).toBe(true);
    expect(window.x86.listWindows().map((w) => w.id)).toEqual(['weather']);
    expect(window.x86.listWindows()[0]).toMatchObject({
      id: 'weather',
      active: true,
    });
    expect(tick).toHaveBeenCalled();

    appRef.tick();
    expect(ready).toHaveBeenCalledTimes(1);
  });

  it('hides and shows open Windows through the API and x86:command without closing them', async () => {
    TestBed.inject(AutomationService);
    await becomeReady();
    window.x86.open('about');
    window.x86.open('visualizer');

    window.x86.hide('visualizer');

    expect(window.x86.listWindows()).toEqual([
      {
        id: 'about',
        active: true,
        visible: true,
        bounds: { x: 0, y: 0, w: 0, h: 0 },
      },
      {
        id: 'visualizer',
        active: false,
        visible: false,
        bounds: { x: 0, y: 0, w: 0, h: 0 },
      },
    ]);
    expect(window.x86.getState().windows).toEqual(window.x86.listWindows());

    command('show', ['visualizer']);
    expect(window.x86.listWindows()[1]).toMatchObject({
      id: 'visualizer',
      active: true,
      visible: true,
    });

    command('hide', ['about']);
    expect(window.x86.listWindows()[0]).toMatchObject({
      id: 'about',
      active: false,
      visible: false,
    });
  });

  it('queues hide and show before ready and applies them in arrival order', async () => {
    TestBed.inject(AutomationService);

    window.x86.open('about');
    window.x86.hide('about');
    expect(window.x86.listWindows()).toEqual([]);

    await becomeReady();

    expect(window.x86.listWindows()[0]).toMatchObject({
      id: 'about',
      active: false,
      visible: false,
    });
  });

  it('runs a queued failing mutation through x86:error without throwing out of the listener', async () => {
    const error = vi.fn();
    onWindow('x86:error', error);
    TestBed.inject(AutomationService);
    const appRef = TestBed.inject(ApplicationRef);

    window.x86.open('unknown-feature');

    expect(() => appRef.tick()).not.toThrow();
    await drainMicrotasks();
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0][0].detail).toMatchObject({
      action: 'open',
    });
    expect(error.mock.calls[0][0].detail.message).toContain(
      'Unknown Feature "unknown-feature"',
    );
  });

  it('cancels queued mutations, ready waiters, and late initialise when destroyed before ready', async () => {
    const ready = vi.fn();
    onWindow('x86:ready', ready);
    const service = TestBed.inject(AutomationService);
    const appRef = TestBed.inject(ApplicationRef);
    let resolved = false;
    void window.x86.whenReady().then(() => {
      resolved = true;
    });

    window.x86.open('about');
    service.ngOnDestroy();

    expect(window.x86).toBeUndefined();

    appRef.tick();
    await drainMicrotasks();

    expect(ready).not.toHaveBeenCalled();
    expect(resolved).toBe(false);
    expect(desktop.childElementCount).toBe(0);
  });
});

describe('AutomationService Pop-up commands', () => {
  let desktop: HTMLDivElement;

  beforeEach(() => {
    desktop = setupAutomationFixture().desktop;
    TestBed.inject(AutomationService);
  });

  afterEach(() => cleanupAutomationFixture(desktop));

  it('opens and closes Pop-ups by lowercase name and reports the active id in getState', async () => {
    await becomeReady();

    window.x86.openPopUp('About');
    expect(window.x86.getState().popUp).toBe('about');

    window.x86.openPopUp('announcements');
    expect(window.x86.getState().popUp).toBe('announcements');

    window.x86.closePopUp();
    expect(window.x86.getState().popUp).toBeNull();

    expect(() => window.x86.openPopUp('weather')).toThrow(
      /Feature "weather" has no Pop-up view/,
    );
    expect(() => window.x86.openPopUp('nope')).toThrow(
      /Unknown Feature "nope"/,
    );
  });

  it('queues a Pop-up command issued before ready', async () => {
    window.x86.openPopUp('about');

    expect(window.x86.getState().popUp).toBeNull();

    await becomeReady();

    expect(window.x86.getState().popUp).toBe('about');
  });
});

describe('AutomationService validation and command bus', () => {
  let desktop: HTMLDivElement;
  let onWindow: WindowListenerHelper;
  let appRef: ApplicationRef;

  beforeEach(() => {
    ({ desktop, onWindow } = setupAutomationFixture({
      spyConsoleError: true,
    }));
    TestBed.inject(AutomationService);
    appRef = TestBed.inject(ApplicationRef);
  });

  afterEach(() => cleanupAutomationFixture(desktop));

  it('matches Feature ids case-insensitively and reports lowercase ids with partial bounds merging', async () => {
    await becomeReady();

    window.x86.open('ABOUT', { x: 10, y: 20, w: 300 });
    window.x86.open('Visualizer', { x: 40 });
    window.x86.setBounds('about', { w: 400, h: 220 });
    window.x86.raise('about');

    expect(window.x86.listWindows()).toEqual([
      {
        id: 'visualizer',
        active: false,
        visible: true,
        bounds: { x: 40, y: 0, w: 0, h: 0 },
      },
      {
        id: 'about',
        active: true,
        visible: true,
        bounds: { x: 10, y: 20, w: 400, h: 220 },
      },
    ]);

    window.x86.close('about');
    expect(window.x86.listWindows().map((w) => w.id)).toEqual(['visualizer']);
    expect(() => window.x86.close('about')).not.toThrow();
    expect(() => window.x86.raise('about')).not.toThrow();
    expect(() => window.x86.setBounds('about', { x: 1 })).not.toThrow();
    expect(window.x86.listWindows()[0].active).toBe(true);
  });

  it('rejects unknown and non-Window Features from every Window method', async () => {
    await becomeReady();

    for (const action of ['close', 'raise', 'hide', 'show'] as const) {
      expect(() => window.x86[action]('nope')).toThrow(
        /Unknown Feature "nope"/,
      );
      expect(() => window.x86[action]('webamp')).toThrow(
        /Feature "webamp" has no Window/,
      );
    }
    expect(() => window.x86.open('nope')).toThrow(/Unknown Feature "nope"/);
    expect(() => window.x86.open('ambience')).toThrow(
      /Feature "ambience" has no Window/,
    );
    expect(() => window.x86.setBounds('playradio', { x: 1 })).toThrow(
      /Feature "playradio" has no Window/,
    );
    expect(() => window.x86.hide('webamp')).toThrow(
      /Feature "webamp" has no Window/,
    );
    expect(() => window.x86.show('nope')).toThrow(/Unknown Feature "nope"/);
    expect(() => window.x86.setBounds('nope', { x: 1 })).toThrow(
      /Unknown Feature "nope"/,
    );
  });

  it('rejects malformed bounds descriptively', async () => {
    await becomeReady();

    expect(() => window.x86.setBounds('about', null as never)).toThrow(
      /bounds must be an object/,
    );
    expect(() => window.x86.setBounds('about', { x: Number.NaN })).toThrow(
      /bounds\.x must be a finite number/,
    );
    expect(() => window.x86.open('about', { w: '10' as never })).toThrow(
      /bounds\.w must be a finite number/,
    );
  });

  it('narrows x86:command arguments at the boundary instead of bypassing validation', async () => {
    await becomeReady();
    const errors: { action: string; message: string }[] = [];
    onWindow('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });

    expect(() => command('setBounds', ['about', { x: 'bad' }])).not.toThrow();
    expect(() => command('hide', [5])).not.toThrow();
    expect(() => command('playRadio', [5])).not.toThrow();
    expect(() => command('surfer.setInterval', ['5'])).not.toThrow();
    expect(() => command('weather.setApp', [5])).not.toThrow();
    expect(() => command('setWinampLayout', ['bogus'])).not.toThrow();

    expect(errors).toEqual([
      {
        action: 'setBounds',
        message: 'setBounds: bounds.x must be a finite number',
      },
      { action: 'hide', message: 'hide: Feature id must be a string' },
      {
        action: 'playRadio',
        message: 'playRadio: Station slug must be a string',
      },
      {
        action: 'surfer.setInterval',
        message: 'surfer.setInterval: minutes must be a number',
      },
      {
        action: 'weather.setApp',
        message: 'weather.setApp: Weather source id must be a string',
      },
      { action: 'setWinampLayout', message: 'Unknown Winamp layout "bogus"' },
    ]);
  });

  it('ticks after each post-ready mutation', async () => {
    await becomeReady();
    const tick = vi.spyOn(appRef, 'tick').mockImplementation(() => {});

    window.x86.open('about');
    window.x86.setBounds('about', { x: 5 });
    window.x86.raise('about');
    window.x86.hide('about');
    window.x86.show('about');
    window.x86.openPopUp('about');
    window.x86.closePopUp();
    window.x86.close('about');

    expect(tick).toHaveBeenCalledTimes(8);
  });

  it('queues x86:command mutations before ready and runs them in arrival order', async () => {
    command('open', ['about', { x: 10 }]);
    command('open', ['weather', { x: 20 }]);

    expect(window.x86.getState().ready).toBe(false);
    expect(window.x86.listWindows()).toEqual([]);

    await becomeReady();

    expect(window.x86.listWindows().map((w) => [w.id, w.active])).toEqual([
      ['about', false],
      ['weather', true],
    ]);
    expect(window.x86.listWindows()[1].bounds.x).toBe(20);
  });

  it('dispatches flat x86:command actions after ready with observable tick', async () => {
    await becomeReady();
    const tick = vi.spyOn(appRef, 'tick').mockImplementation(() => {});

    command('open', ['About', { x: 12, y: 34 }]);
    command('setBounds', ['about', { w: 200 }]);
    command('openPopUp', ['announcements']);

    expect(tick).toHaveBeenCalledTimes(3);
    expect(window.x86.listWindows()).toEqual([
      {
        id: 'about',
        active: true,
        visible: true,
        bounds: { x: 12, y: 34, w: 200, h: 0 },
      },
    ]);
    expect(window.x86.getState().popUp).toBe('announcements');
  });

  it('reports unknown actions and command failures via x86:error without throwing', async () => {
    await becomeReady();
    const errors: { action: string; message: string }[] = [];
    onWindow('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });

    expect(() => command('doesNotExist', [])).not.toThrow();
    expect(() => command('open', ['nope'])).not.toThrow();
    expect(() => command('setBounds', ['about'])).not.toThrow();
    expect(() => command('getState', 'not-an-array')).not.toThrow();
    expect(() => command(42, [])).not.toThrow();

    expect(errors).toHaveLength(5);
    expect(errors[0]).toEqual({
      action: 'doesNotExist',
      message: 'Unknown automation action "doesNotExist"',
    });
    expect(errors[1]).toEqual({
      action: 'open',
      message: 'Unknown Feature "nope"',
    });
    expect(errors[2].action).toBe('setBounds');
    expect(errors[2].message).toContain('bounds must be an object');
    expect(errors[3].message).toContain('args must be an array');
    expect(errors[4].message).toContain('action must be a string');
  });

  it('reports non-object x86:command details via x86:error without throwing', async () => {
    await becomeReady();
    const errors: { action: string; message: string }[] = [];
    onWindow('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });

    for (const detail of [null, 'open', 42, ['open']]) {
      expect(() =>
        window.dispatchEvent(new CustomEvent('x86:command', { detail })),
      ).not.toThrow();
    }

    expect(errors).toEqual(
      Array.from({ length: 4 }, () => ({
        action: '',
        message: 'x86:command detail must be an object with action and args',
      })),
    );
  });

  it('rejects extra trailing arguments across direct calls, invoke, and x86:command', async () => {
    await becomeReady();
    const errors: { action: string; message: string }[] = [];
    onWindow('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });

    expect(() =>
      (window.x86.closePopUp as (...args: unknown[]) => void)('extra'),
    ).toThrow(/closePopUp: expected at most 0 arguments, got 1/);
    expect(() =>
      (window.x86.close as (...args: unknown[]) => void)('about', 'extra'),
    ).toThrow(/close: expected at most 1 argument, got 2/);
    expect(() =>
      (window.x86.open as (...args: unknown[]) => void)(
        'about',
        { x: 1 },
        'extra',
      ),
    ).toThrow(/open: expected at most 2 arguments, got 3/);

    expect(() => window.x86.invoke('closePopUp', ['extra'])).toThrow(
      /closePopUp: expected at most 0 arguments, got 1/,
    );
    expect(() => window.x86.invoke('close', ['about', 'extra'])).toThrow(
      /close: expected at most 1 argument, got 2/,
    );
    expect(() =>
      window.x86.invoke('open', ['about', { x: 1 }, 'extra']),
    ).toThrow(/open: expected at most 2 arguments, got 3/);

    expect(() => command('closePopUp', ['extra'])).not.toThrow();
    expect(() => command('close', ['about', 'extra'])).not.toThrow();
    expect(() => command('open', ['about', { x: 1 }, 'extra'])).not.toThrow();

    expect(window.x86.listWindows()).toEqual([]);
    expect(errors).toEqual([
      {
        action: 'closePopUp',
        message: 'closePopUp: expected at most 0 arguments, got 1',
      },
      {
        action: 'close',
        message: 'close: expected at most 1 argument, got 2',
      },
      {
        action: 'open',
        message: 'open: expected at most 2 arguments, got 3',
      },
    ]);
  });

  it('supports x86:command read actions without throwing', async () => {
    await becomeReady();
    const errors = vi.fn();
    onWindow('x86:error', errors);

    expect(() => command('listWindows', [])).not.toThrow();
    expect(() => command('getState', [])).not.toThrow();
    expect(errors).not.toHaveBeenCalled();
  });

  it('runs queued failures through x86:error and continues with later queued commands', async () => {
    const errors: { action: string; message: string }[] = [];
    onWindow('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });

    window.x86.open('nope');
    window.x86.open('about');

    await becomeReady();

    expect(errors).toEqual([
      { action: 'open', message: 'Unknown Feature "nope"' },
    ]);
    expect(window.x86.listWindows().map((w) => w.id)).toEqual(['about']);
  });

  it('removes its listener and the global property on destroy', async () => {
    await becomeReady();
    TestBed.resetTestingModule();

    expect(window.x86).toBeUndefined();
    expect(() => command('open', ['about'])).not.toThrow();
    expect(desktop.childElementCount).toBe(0);
  });
});

describe('AutomationService radio and Webamp commands', () => {
  let desktop: HTMLDivElement;
  let onWindow: WindowListenerHelper;
  let appRef: ApplicationRef;
  let winamp: ReturnType<typeof winampMock>;

  beforeEach(() => {
    ({ desktop, winamp, onWindow } = setupAutomationFixture());
    TestBed.inject(AutomationService);
    appRef = TestBed.inject(ApplicationRef);
  });

  afterEach(() => cleanupAutomationFixture(desktop));

  it('exposes flat radio and layout methods and delegates each call', async () => {
    await becomeReady();

    window.x86.playRadio();
    window.x86.playRadio('soma-fm-groove-salad');
    window.x86.tuneStation('locafm-ambient');
    window.x86.play();
    window.x86.pause();
    window.x86.stop();
    window.x86.next();
    window.x86.prev();
    window.x86.scrollPlaylist(2);
    window.x86.setPlaylistScroll(7);
    window.x86.reopenWinamp();
    window.x86.openWinampWindow('equalizer');
    window.x86.closeWinampWindow('milkdrop');
    window.x86.setWinampLayout('center');
    window.x86.setWinampLayout({ main: { x: 5, y: 6 } });

    expect(winamp.playRadio).toHaveBeenNthCalledWith(1, undefined);
    expect(winamp.playRadio).toHaveBeenNthCalledWith(2, 'soma-fm-groove-salad');
    expect(winamp.tuneStation).toHaveBeenCalledWith('locafm-ambient');
    expect(winamp.play).toHaveBeenCalledOnce();
    expect(winamp.pause).toHaveBeenCalledOnce();
    expect(winamp.stop).toHaveBeenCalledOnce();
    expect(winamp.next).toHaveBeenCalledOnce();
    expect(winamp.prev).toHaveBeenCalledOnce();
    expect(winamp.scrollPlaylist).toHaveBeenCalledWith(2);
    expect(winamp.setPlaylistScroll).toHaveBeenCalledWith(7);
    expect(winamp.reopenWinamp).toHaveBeenCalledOnce();
    expect(winamp.openWinampWindow).toHaveBeenCalledWith('equalizer');
    expect(winamp.closeWinampWindow).toHaveBeenCalledWith('milkdrop');
    expect(winamp.setWinampLayout).toHaveBeenNthCalledWith(1, 'center');
    expect(winamp.setWinampLayout).toHaveBeenNthCalledWith(2, {
      main: { x: 5, y: 6 },
    });
  });

  it('rejects non-integer playlist scroll arguments before delegating', async () => {
    await becomeReady();

    expect(() => window.x86.scrollPlaylist(0.5)).toThrow(/integer/);
    expect(() => window.x86.setPlaylistScroll(1.5)).toThrow(/integer/);
    expect(winamp.scrollPlaylist).not.toHaveBeenCalled();
    expect(winamp.setPlaylistScroll).not.toHaveBeenCalled();
  });

  it('ticks after each post-ready radio and layout mutation', async () => {
    await becomeReady();
    const tick = vi.spyOn(appRef, 'tick').mockImplementation(() => {});

    window.x86.playRadio();
    window.x86.tuneStation('locafm-ambient');
    window.x86.play();
    window.x86.pause();
    window.x86.stop();
    window.x86.next();
    window.x86.prev();
    window.x86.scrollPlaylist(1);
    window.x86.setPlaylistScroll(3);
    window.x86.reopenWinamp();
    window.x86.openWinampWindow('equalizer');
    window.x86.closeWinampWindow('playlist');
    window.x86.setWinampLayout('top-left');

    expect(tick).toHaveBeenCalledTimes(13);
  });

  it('mirrors flat x86:command action names for radio and layout', async () => {
    await becomeReady();

    command('playRadio');
    command('playRadio', ['locafm-ambient']);
    command('tuneStation', ['locafm-ambient']);
    command('play');
    command('pause');
    command('stop');
    command('next');
    command('prev');
    command('scrollPlaylist', [2]);
    command('setPlaylistScroll', [7]);
    command('reopenWinamp');
    command('openWinampWindow', ['equalizer']);
    command('closeWinampWindow', ['playlist']);
    command('setWinampLayout', ['center']);
    command('setWinampLayout', [{ main: { x: 7, y: 8 } }]);

    expect(winamp.playRadio).toHaveBeenNthCalledWith(1, undefined);
    expect(winamp.playRadio).toHaveBeenNthCalledWith(2, 'locafm-ambient');
    expect(winamp.tuneStation).toHaveBeenCalledWith('locafm-ambient');
    expect(winamp.play).toHaveBeenCalledOnce();
    expect(winamp.pause).toHaveBeenCalledOnce();
    expect(winamp.stop).toHaveBeenCalledOnce();
    expect(winamp.next).toHaveBeenCalledOnce();
    expect(winamp.prev).toHaveBeenCalledOnce();
    expect(winamp.scrollPlaylist).toHaveBeenCalledWith(2);
    expect(winamp.setPlaylistScroll).toHaveBeenCalledWith(7);
    expect(winamp.reopenWinamp).toHaveBeenCalledOnce();
    expect(winamp.openWinampWindow).toHaveBeenCalledWith('equalizer');
    expect(winamp.closeWinampWindow).toHaveBeenCalledWith('playlist');
    expect(winamp.setWinampLayout).toHaveBeenNthCalledWith(1, 'center');
    expect(winamp.setWinampLayout).toHaveBeenNthCalledWith(2, {
      main: { x: 7, y: 8 },
    });
  });

  it('queues radio and Webamp mutations before ready and runs them in order', async () => {
    const order: string[] = [];
    winamp.tuneStation.mockImplementation(() => order.push('tune'));
    winamp.setWinampLayout.mockImplementation(() => order.push('layout'));
    winamp.closeWinampWindow.mockImplementation(() => order.push('close'));

    window.x86.tuneStation('locafm-ambient');
    window.x86.closeWinampWindow('equalizer');
    window.x86.setWinampLayout('top-left');
    window.x86.open('about');

    expect(winamp.tuneStation).not.toHaveBeenCalled();
    expect(winamp.closeWinampWindow).not.toHaveBeenCalled();
    expect(winamp.setWinampLayout).not.toHaveBeenCalled();
    expect(window.x86.getState().ready).toBe(false);

    await becomeReady();

    expect(order).toEqual(['tune', 'close', 'layout']);
    expect(window.x86.listWindows().map((w) => w.id)).toEqual(['about']);
  });

  it('reports queued radio and layout failures through x86:error and continues', async () => {
    const errors: { action: string; message: string }[] = [];
    onWindow('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    winamp.tuneStation.mockImplementation(() => {
      throw new Error('Unknown Station slug "nope"');
    });
    winamp.setWinampLayout.mockImplementation(() => {
      throw new Error('Unknown Winamp layout "nope"');
    });

    window.x86.tuneStation('nope');
    window.x86.setWinampLayout('nope' as never);
    window.x86.play();

    await becomeReady();

    expect(errors).toEqual([
      { action: 'tuneStation', message: 'Unknown Station slug "nope"' },
      { action: 'setWinampLayout', message: 'Unknown Winamp layout "nope"' },
    ]);
    expect(winamp.play).toHaveBeenCalledOnce();
  });

  it('throws synchronously from direct post-ready calls while x86:command reports via x86:error', async () => {
    const errors: { action: string; message: string }[] = [];
    onWindow('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await becomeReady();
    winamp.tuneStation.mockImplementation(() => {
      throw new Error('Unknown Station slug "nope"');
    });
    winamp.setWinampLayout.mockImplementation(() => {
      throw new Error('Winamp mount is missing or not rendered');
    });

    expect(() => window.x86.tuneStation('nope')).toThrow(
      /Unknown Station slug "nope"/,
    );
    expect(() => window.x86.setWinampLayout('center')).toThrow(
      /Winamp mount is missing or not rendered/,
    );
    expect(() => command('tuneStation', ['nope'])).not.toThrow();
    expect(() => command('setWinampLayout', ['center'])).not.toThrow();

    expect(errors).toEqual([
      { action: 'tuneStation', message: 'Unknown Station slug "nope"' },
      {
        action: 'setWinampLayout',
        message: 'Winamp mount is missing or not rendered',
      },
    ]);
  });

  it('validates Winamp window ids for open and close through direct calls and x86:command', async () => {
    const errors: { action: string; message: string }[] = [];
    onWindow('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await becomeReady();

    expect(() => window.x86.openWinampWindow('bogus' as never)).toThrow(
      /Unknown Webamp window id "bogus"/,
    );
    expect(() => window.x86.closeWinampWindow('bogus' as never)).toThrow(
      /Unknown Webamp window id "bogus"/,
    );
    expect(() => command('openWinampWindow', ['bogus'])).not.toThrow();
    expect(() => command('closeWinampWindow', ['bogus'])).not.toThrow();

    expect(errors).toEqual([
      {
        action: 'openWinampWindow',
        message: 'Unknown Webamp window id "bogus"',
      },
      {
        action: 'closeWinampWindow',
        message: 'Unknown Webamp window id "bogus"',
      },
    ]);
  });

  it('maps the Winamp service snapshot into radio and winampWindows when ready', async () => {
    const current = {
      url: 'https://one',
      slug: 'one',
      metaData: { artist: 'A', title: 'B' },
    };
    const selected = {
      url: 'https://two',
      slug: 'two',
      metaData: { artist: 'C', title: 'D' },
    };
    const winampWindows = defaultWinampWindows();
    winampWindows.main = {
      open: true,
      position: { x: 1, y: 2 },
      size: [3, 4],
      shade: true,
    };
    winamp.getState.mockReturnValue({
      playbackState: 'paused',
      currentStation: current,
      selectedStation: selected,
      playlistScrollPosition: 4,
      winampWindows,
    });

    expect(winamp.getState).not.toHaveBeenCalled();
    expect(window.x86.getState().radio).toEqual({
      playbackState: 'none',
      currentStation: null,
      selectedStation: null,
      playlistScrollPosition: 0,
    });

    await becomeReady();

    const state = window.x86.getState();
    expect(winamp.getState).toHaveBeenCalled();
    expect(state.radio).toEqual({
      playbackState: 'paused',
      currentStation: current,
      selectedStation: selected,
      playlistScrollPosition: 4,
    });
    expect(state.winampWindows).toEqual(winampWindows);
  });
});

describe('AutomationService Ambience, Surfer, and Weather commands', () => {
  let desktop: HTMLDivElement;
  let onWindow: WindowListenerHelper;
  let appRef: ApplicationRef;
  let ambience: {
    state: Mock;
    play: Mock;
    stop: Mock;
    togglePlayback: Mock;
    shuffle: Mock;
    toggle: Mock;
    volumeUp: Mock;
    volumeDown: Mock;
  };
  let surfer: {
    currentChannel: Mock;
    videoUrl: Mock;
    autoSurf: Mock;
    intervalMinutes: Mock;
    next: Mock;
    setAutoSurf: Mock;
    toggleAutoSurf: Mock;
    setInterval: Mock;
  };
  let weather: {
    activeAppId: Mock;
    location: Mock;
    toggle: Mock;
    setActiveApp: Mock;
    updateLocation: Mock;
  };

  const ambienceState = {
    sound: { path: 'a.mp3', name: 'A', creator: 'C' },
    volume: 0.7,
    muted: true,
    playing: true,
  };
  const surferChannel = {
    name: 'VHS Vault',
    collections: ['vhsvault'],
  };

  beforeEach(() => {
    const fixture = setupAutomationFixture({ provideStationLink: false });
    desktop = fixture.desktop;
    onWindow = fixture.onWindow;
    ambience = fixture.ambience!;
    surfer = fixture.surfer!;
    weather = fixture.weather!;
    TestBed.inject(AutomationService);
    appRef = TestBed.inject(ApplicationRef);
  });

  afterEach(() => cleanupAutomationFixture(desktop));

  it('exposes the ambience namespace with toggle/mute mappings and state', async () => {
    await becomeReady();

    window.x86.ambience.play();
    window.x86.ambience.stop();
    window.x86.ambience.toggle();
    window.x86.ambience.shuffle();
    window.x86.ambience.mute();
    window.x86.ambience.volumeUp();
    window.x86.ambience.volumeDown();

    expect(ambience.play).toHaveBeenCalledOnce();
    expect(ambience.stop).toHaveBeenCalledOnce();
    expect(ambience.togglePlayback).toHaveBeenCalledOnce();
    expect(ambience.shuffle).toHaveBeenCalledOnce();
    expect(ambience.toggle).toHaveBeenCalledOnce();
    expect(ambience.volumeUp).toHaveBeenCalledOnce();
    expect(ambience.volumeDown).toHaveBeenCalledOnce();

    ambience.state.mockReturnValue(ambienceState);
    expect(window.x86.ambience.state()).toEqual(ambienceState);
    expect(window.x86.getState().ambience).toEqual(ambienceState);
  });

  it('exposes the surfer and weather namespaces and delegates each call', async () => {
    await becomeReady();

    window.x86.surfer.next();
    window.x86.surfer.setAutoSurf(true);
    window.x86.surfer.setAutoSurf(false);
    window.x86.surfer.toggleAutoSurf();
    window.x86.surfer.setInterval(10);
    window.x86.weather.toggle();
    window.x86.weather.setApp('retro');
    window.x86.weather.setLocation('Seattle, WA, USA');

    expect(surfer.next).toHaveBeenCalledOnce();
    expect(surfer.setAutoSurf).toHaveBeenNthCalledWith(1, true);
    expect(surfer.setAutoSurf).toHaveBeenNthCalledWith(2, false);
    expect(surfer.toggleAutoSurf).toHaveBeenCalledOnce();
    expect(surfer.setInterval).toHaveBeenCalledWith(10);
    expect(weather.toggle).toHaveBeenCalledOnce();
    expect(weather.setActiveApp).toHaveBeenCalledWith('retro');
    expect(weather.updateLocation).toHaveBeenCalledWith('Seattle, WA, USA');
  });

  it('ticks after each post-ready Ambience, Surfer, and Weather mutation', async () => {
    await becomeReady();
    const tick = vi.spyOn(appRef, 'tick').mockImplementation(() => {});

    window.x86.ambience.play();
    window.x86.ambience.stop();
    window.x86.ambience.toggle();
    window.x86.ambience.shuffle();
    window.x86.ambience.mute();
    window.x86.ambience.volumeUp();
    window.x86.ambience.volumeDown();
    window.x86.surfer.next();
    window.x86.surfer.setAutoSurf(true);
    window.x86.surfer.toggleAutoSurf();
    window.x86.surfer.setInterval(5);
    window.x86.weather.toggle();
    window.x86.weather.setApp('retro');
    window.x86.weather.setLocation('Seattle, WA, USA');

    expect(tick).toHaveBeenCalledTimes(14);
  });

  it('mirrors namespace paths on x86:command and supports namespace state reads', async () => {
    await becomeReady();
    const errors = vi.fn();
    onWindow('x86:error', errors);
    ambience.state.mockReturnValue(ambienceState);

    command('ambience.play');
    command('ambience.mute');
    command('surfer.next');
    command('surfer.setAutoSurf', [true]);
    command('surfer.setInterval', [15]);
    command('weather.setApp', ['retro']);
    command('weather.setLocation', ['Seattle, WA, USA']);
    command('ambience.state');
    command('surfer.state');

    expect(ambience.play).toHaveBeenCalledOnce();
    expect(ambience.toggle).toHaveBeenCalledOnce();
    expect(surfer.next).toHaveBeenCalledOnce();
    expect(surfer.setAutoSurf).toHaveBeenCalledWith(true);
    expect(surfer.setInterval).toHaveBeenCalledWith(15);
    expect(weather.setActiveApp).toHaveBeenCalledWith('retro');
    expect(weather.updateLocation).toHaveBeenCalledWith('Seattle, WA, USA');
    expect(errors).not.toHaveBeenCalled();
  });

  it('returns synchronous pre-ready namespace defaults without invoking services', () => {
    expect(ambience.state).not.toHaveBeenCalled();
    expect(surfer.next).not.toHaveBeenCalled();
    expect(weather.toggle).not.toHaveBeenCalled();

    expect(window.x86.ambience.state()).toEqual({
      sound: null,
      volume: 0.5,
      muted: false,
      playing: false,
    });
    expect(window.x86.surfer.state()).toEqual({
      channel: {
        name: 'Somewhat Commercial',
        collections: [
          'vhscommercials',
          'vhsopenings',
          'vhstrailers',
          'classic_tv_commercials',
          'movie_trailers',
        ],
      },
      autoSurf: false,
      intervalMinutes: 5,
      videoUrl: null,
    });
    expect(window.x86.getState().surfer).toEqual(window.x86.surfer.state());
    expect(ambience.state).not.toHaveBeenCalled();
    expect(surfer.next).not.toHaveBeenCalled();
    expect(weather.toggle).not.toHaveBeenCalled();
  });

  it('queues namespace mutations before ready in arrival order and flushes them', async () => {
    const order: string[] = [];
    ambience.play.mockImplementation(() => order.push('ambience.play'));
    surfer.next.mockImplementation(() => order.push('surfer.next'));
    weather.toggle.mockImplementation(() => order.push('weather.toggle'));

    window.x86.ambience.play();
    window.x86.surfer.next();
    window.x86.weather.toggle();

    expect(order).toEqual([]);
    expect(window.x86.getState().ready).toBe(false);

    await becomeReady();

    expect(order).toEqual(['ambience.play', 'surfer.next', 'weather.toggle']);
    expect(window.x86.getState().ready).toBe(true);
  });

  it('reports queued namespace failures via x86:error and continues', async () => {
    const errors: { action: string; message: string }[] = [];
    onWindow('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    surfer.setInterval.mockImplementation(() => {
      throw new RangeError(
        'Unsupported auto-surf interval 2. Expected one of 1, 5, 10, 15, 30 minutes.',
      );
    });
    weather.setActiveApp.mockImplementation(() => {
      throw new Error('Unknown Weather source "nope"');
    });

    window.x86.surfer.setInterval(2);
    window.x86.weather.setApp('nope');
    window.x86.ambience.play();

    await becomeReady();

    expect(errors).toEqual([
      {
        action: 'surfer.setInterval',
        message:
          'Unsupported auto-surf interval 2. Expected one of 1, 5, 10, 15, 30 minutes.',
      },
      { action: 'weather.setApp', message: 'Unknown Weather source "nope"' },
    ]);
    expect(ambience.play).toHaveBeenCalledOnce();
  });

  it('throws synchronously for invalid namespace input while x86:command reports via x86:error', async () => {
    const errors: { action: string; message: string }[] = [];
    onWindow('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await becomeReady();
    surfer.setInterval.mockImplementation(() => {
      throw new RangeError('Unsupported auto-surf interval 2.');
    });
    weather.setActiveApp.mockImplementation(() => {
      throw new Error('Unknown Weather source "nope"');
    });

    expect(() => window.x86.surfer.setInterval(2)).toThrow(
      /Unsupported auto-surf interval 2/,
    );
    expect(() => window.x86.surfer.setAutoSurf('yes' as never)).toThrow(
      /surfer.setAutoSurf: autoSurf must be a boolean/,
    );
    expect(() => window.x86.weather.setApp('nope')).toThrow(
      /Unknown Weather source "nope"/,
    );
    expect(() => command('surfer.setInterval', [2])).not.toThrow();
    expect(() => command('surfer.setAutoSurf', ['yes'])).not.toThrow();
    expect(() => command('weather.setApp', ['nope'])).not.toThrow();

    expect(errors).toEqual([
      {
        action: 'surfer.setInterval',
        message:
          'Unsupported auto-surf interval 2. Expected one of 1, 5, 10, 15, 30 minutes.',
      },
      {
        action: 'surfer.setAutoSurf',
        message: 'surfer.setAutoSurf: autoSurf must be a boolean',
      },
      { action: 'weather.setApp', message: 'Unknown Weather source "nope"' },
    ]);
  });

  it('returns the complete plain JSON-serializable snapshot when ready', async () => {
    await becomeReady();
    ambience.state.mockReturnValue(ambienceState);
    surfer.currentChannel.mockReturnValue(surferChannel);
    surfer.videoUrl.mockReturnValue('https://archive.org/download/item/a.mp4');
    surfer.autoSurf.mockReturnValue(true);
    surfer.intervalMinutes.mockReturnValue(15);
    weather.activeAppId.mockReturnValue('retro');
    weather.location.mockReturnValue('Seattle, WA, USA');

    const state = window.x86.getState();

    expect(state.ambience).toEqual(ambienceState);
    expect(state.surfer).toEqual({
      channel: surferChannel,
      autoSurf: true,
      intervalMinutes: 15,
      videoUrl: 'https://archive.org/download/item/a.mp4',
    });
    expect(state.weather).toEqual({
      app: 'retro',
      location: 'Seattle, WA, USA',
    });
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
  });
});

describe('AutomationService Surfer integration without a Window', () => {
  let desktop: HTMLDivElement;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    desktop = setupAutomationFixture({
      surfer: null,
      provideStationLink: false,
      providers: () => [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
      ],
    }).desktop;
  });

  afterEach(() => {
    httpMock?.verify();
    cleanupAutomationFixture(desktop);
  });

  it('loads no Surfer video before ready, records auto-surf without background fetches when closed, and fetches on demand for next()', async () => {
    TestBed.inject(AutomationService);
    httpMock = TestBed.inject(HttpTestingController);

    expect(window.x86.surfer.state().videoUrl).toBeNull();
    httpMock.expectNone((r) => r.url === SEARCH_URL);

    await becomeReady();
    httpMock.expectNone((r) => r.url === SEARCH_URL);

    await withFakeTimers(async () => {
      window.x86.surfer.setAutoSurf(true);
      window.x86.surfer.setInterval(10);
      expect(window.x86.getState().surfer.autoSurf).toBe(true);
      expect(window.x86.getState().surfer.intervalMinutes).toBe(10);
      expect(window.x86.listWindows()).toEqual([]);

      vi.advanceTimersByTime(10 * 60_000);
      await drainMicrotasks();
      expect(window.x86.surfer.state().channel).toEqual(CHANNELS[0]);
      expect(window.x86.surfer.state().videoUrl).toBeNull();
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      // Explicit surfer.next() still advances and fetches on demand when closed.
      window.x86.surfer.next();
      expect(window.x86.surfer.state().channel).toEqual(CHANNELS[1]);
      expect(window.x86.surfer.state().videoUrl).toBeNull();
      expect(
        httpMock.match((r) => r.url === SEARCH_URL).length,
      ).toBeGreaterThan(0);

      expect(() => window.x86.surfer.setInterval(2)).toThrow(
        /Unsupported auto-surf interval 2/,
      );

      window.x86.surfer.setAutoSurf(false);
      expect(window.x86.getState().surfer.autoSurf).toBe(false);
    });
  });
});

describe('AutomationService layout presets', () => {
  let mount: Mock;
  let desktop: HTMLDivElement;
  let onWindow: WindowListenerHelper;
  let winamp: ReturnType<typeof winampMock>;

  beforeEach(() => {
    ({ mount, desktop, winamp, onWindow } = setupAutomationFixture({
      desktopRect: desktopRect(),
      spyConsoleError: true,
    }));
    TestBed.inject(AutomationService);
  });

  afterEach(() => cleanupAutomationFixture(desktop));

  it('applies split: closes unlisted managed Windows, opens listed Windows in order with resolved bounds, and centres Winamp', async () => {
    await becomeReady();
    window.x86.open('about');

    window.x86.applyPreset('split');

    expect(window.x86.listWindows()).toEqual([
      {
        id: 'announcements',
        active: false,
        visible: true,
        bounds: { x: 40, y: 40, w: 420, h: 420 },
      },
      {
        id: 'visualizer',
        active: true,
        visible: true,
        bounds: { x: 540, y: 40, w: 420, h: 420 },
      },
    ]);
    expect(winamp.setWinampLayout).toHaveBeenCalledWith('center');
  });

  it('shows hidden listed Windows and closes hidden unlisted Windows', async () => {
    await becomeReady();
    window.x86.open('about');
    window.x86.open('visualizer');
    window.x86.hide('about');
    window.x86.hide('visualizer');

    window.x86.applyPreset('split');

    expect(window.x86.listWindows()).toEqual([
      {
        id: 'announcements',
        active: false,
        visible: true,
        bounds: { x: 40, y: 40, w: 420, h: 420 },
      },
      {
        id: 'visualizer',
        active: true,
        visible: true,
        bounds: { x: 540, y: 40, w: 420, h: 420 },
      },
    ]);
  });

  it('applies compact idempotently: reuses open Windows, overwrites moved bounds, and restores order and Active Window', async () => {
    await becomeReady();
    window.x86.applyPreset('compact');
    const opened = mount.mock.calls.length;

    window.x86.raise('about');
    window.x86.setBounds('weather', { x: 999, y: 888, w: 50 });
    window.x86.applyPreset('compact');

    expect(mount.mock.calls.length).toBe(opened);
    expect(window.x86.listWindows()).toEqual([
      {
        id: 'about',
        active: false,
        visible: true,
        bounds: { x: 40, y: 270, w: 300, h: 200 },
      },
      {
        id: 'weather',
        active: true,
        visible: true,
        bounds: { x: 640, y: 40, w: 320, h: 260 },
      },
    ]);
    expect(winamp.setWinampLayout).toHaveBeenLastCalledWith('top-left');
  });

  it('default closes every managed Window and centres Winamp', async () => {
    await becomeReady();
    window.x86.open('about');
    window.x86.open('weather');
    window.x86.openPopUp('about');

    window.x86.applyPreset('default');

    expect(window.x86.listWindows()).toEqual([]);
    expect(winamp.setWinampLayout).toHaveBeenCalledWith('center');
    expect(window.x86.getState().popUp).toBe('about');
    expect(winamp.tuneStation).not.toHaveBeenCalled();
    expect(winamp.play).not.toHaveBeenCalled();
    expect(winamp.setWinampLayout).toHaveBeenCalledTimes(1);
  });

  it('rejects an unknown preset synchronously and through x86:command reports it via x86:error', async () => {
    await becomeReady();
    const errors: { action: string; message: string }[] = [];
    onWindow('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });

    expect(() => window.x86.applyPreset('nope')).toThrow(
      /Unknown layout preset "nope"/,
    );
    expect(() =>
      window.dispatchEvent(
        new CustomEvent('x86:command', {
          detail: { action: 'applyPreset', args: ['missing'] },
        }),
      ),
    ).not.toThrow();

    expect(errors).toEqual([
      {
        action: 'applyPreset',
        message: 'Unknown layout preset "missing"',
      },
    ]);
  });

  it('queues applyPreset before ready and applies it in order with queued mutations', async () => {
    window.x86.applyPreset('compact');
    window.x86.close('about');

    expect(window.x86.getState().ready).toBe(false);

    await becomeReady();

    expect(window.x86.listWindows().map((w) => w.id)).toEqual(['weather']);
    expect(winamp.setWinampLayout).toHaveBeenCalledWith('top-left');
  });

  it('rejects applyPreset when desktop bounds are not published yet', async () => {
    await becomeReady();
    const errors: { action: string; message: string }[] = [];
    onWindow('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });
    (
      TestBed.inject(DesktopBounds) as { element: HTMLDivElement | null }
    ).element = null;

    expect(() => window.x86.applyPreset('split')).toThrow(
      /applyPreset: Desktop bounds are not published yet/,
    );
    expect(() => command('applyPreset', ['split'])).not.toThrow();

    expect(errors).toEqual([
      {
        action: 'applyPreset',
        message: 'applyPreset: Desktop bounds are not published yet',
      },
    ]);
  });
});

describe('AutomationService URL bootstrap', () => {
  let desktop: HTMLDivElement;
  let onWindow: WindowListenerHelper;
  let winamp: ReturnType<typeof winampMock>;
  let selected: Station | undefined;

  beforeEach(() => {
    selected = undefined;
    ({ desktop, winamp, onWindow } = setupAutomationFixture({
      desktopRect: desktopRect(),
      spyConsoleError: true,
      selectedStation: () => selected,
    }));
  });

  afterEach(() => cleanupAutomationFixture(desktop));

  it('applies ?preset before queued commands and emits x86:ready last', async () => {
    window.history.replaceState(null, '', '/?preset=split');
    const order: string[] = [];
    winamp.setWinampLayout.mockImplementation((layout) => {
      order.push(`layout:${String(layout)}`);
    });
    onWindow('x86:ready', () => order.push('ready'));

    TestBed.inject(AutomationService);
    window.x86.close('announcements');
    window.x86.open('about');

    await becomeReady();

    expect(order).toEqual(['layout:center', 'ready']);
    expect(
      window.x86.listWindows().map((window) => [window.id, window.active]),
    ).toEqual([
      ['visualizer', false],
      ['about', true],
    ]);
    expect(winamp.tuneStation).not.toHaveBeenCalled();
  });

  it('logs and emits x86:error for an unknown ?preset, then still autoplays, runs queued commands and reaches ready', async () => {
    const station = Stations.stations[1];
    window.history.replaceState(
      null,
      '',
      `/?station=${station.slug}&preset=nope&autoplay=1`,
    );
    selected = Stations.stations[2];
    const errors: { action: string; message: string }[] = [];
    const ready = vi.fn();
    onWindow('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });
    onWindow('x86:ready', ready);

    TestBed.inject(AutomationService);
    window.x86.play();

    await becomeReady();

    expect(errors).toEqual([
      { action: 'applyPreset', message: 'Unknown layout preset "nope"' },
    ]);
    expect(console.error).toHaveBeenCalled();
    expect(winamp.setWinampLayout).not.toHaveBeenCalled();
    expect(winamp.tuneStation).toHaveBeenCalledWith(station.slug);
    expect(winamp.play).toHaveBeenCalledTimes(1);
    expect(ready).toHaveBeenCalledTimes(1);
    expect(window.x86.getState().ready).toBe(true);
  });

  it('orders ?preset, then ?autoplay with valid path slug winning over ?station and existing selection, then queued commands, then ready', async () => {
    const [first, second, third] = [
      Stations.stations[0],
      Stations.stations[1],
      Stations.stations[2],
    ];
    window.history.replaceState(
      null,
      '',
      `/station/${first.slug}?station=${second.slug}&preset=compact&autoplay=1`,
    );
    selected = third;
    const order: string[] = [];
    winamp.setWinampLayout.mockImplementation((layout) => {
      order.push(`layout:${String(layout)}`);
    });
    winamp.tuneStation.mockImplementation((slug) => {
      order.push(`tune:${slug}`);
    });
    winamp.play.mockImplementation(() => order.push('play'));
    onWindow('x86:ready', () => order.push('ready'));

    TestBed.inject(AutomationService);
    window.x86.play();

    await becomeReady();

    expect(order).toEqual([
      'layout:top-left',
      `tune:${first.slug}`,
      'play',
      'ready',
    ]);
    expect(window.x86.listWindows().map((window) => window.id)).toEqual([
      'about',
      'weather',
    ]);
    expect(window.location.pathname).toBe(`/station/${first.slug}`);
    expect(window.location.search).toBe(
      `?station=${second.slug}&preset=compact&autoplay=1`,
    );
  });

  it('resolves ?autoplay=1 with a valid ?station query before the existing selection', async () => {
    const second = Stations.stations[1];
    window.history.replaceState(
      null,
      '',
      `/?station=${second.slug}&autoplay=1`,
    );
    selected = Stations.stations[2];

    TestBed.inject(AutomationService);

    await becomeReady();

    expect(winamp.tuneStation).toHaveBeenCalledWith(second.slug);
  });

  it('resolves ?autoplay=1 to the existing selection when the URL names no Station', async () => {
    const selectedStation = Stations.stations[3];
    window.history.replaceState(null, '', '/?autoplay=1');
    selected = selectedStation;

    TestBed.inject(AutomationService);

    await becomeReady();

    expect(winamp.tuneStation).toHaveBeenCalledWith(selectedStation.slug);
  });

  it('warns and no-ops for ?autoplay=1 when no Station resolves, without blocking ready or queued commands', async () => {
    window.history.replaceState(null, '', '/?autoplay=1');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errors = vi.fn();
    onWindow('x86:error', errors);

    TestBed.inject(AutomationService);
    window.x86.open('about');

    await becomeReady();

    expect(warn).toHaveBeenCalled();
    expect(winamp.tuneStation).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    expect(window.x86.getState().ready).toBe(true);
    expect(window.x86.listWindows().map((window) => window.id)).toEqual([
      'about',
    ]);
  });
});

describe('AutomationService URL bootstrap with the real Station link service', () => {
  let desktop: HTMLDivElement;
  let winamp: ReturnType<typeof winampMock>;

  beforeEach(() => {
    ({ desktop, winamp } = setupAutomationFixture({
      desktopRect: desktopRect(),
      spyConsoleError: true,
      provideStationLink: false,
      providers: () => [
        {
          provide: WEBAMP_ENGINE_LOADER,
          useValue: () => Promise.resolve(new LinkStoreEngine()),
        },
      ],
    }));
  });

  afterEach(() => cleanupAutomationFixture(desktop));

  it('selects the path Station first, keeps combined URL parameters unrewritten, applies the preset and autoplays it', async () => {
    const [first, second] = [Stations.stations[0], Stations.stations[1]];
    window.history.replaceState(
      null,
      '',
      `/station/${first.slug}?station=${second.slug}&preset=compact&autoplay=1`,
    );

    TestBed.inject(AutomationService);
    const links = TestBed.inject(StationLinkService);
    const appRef = TestBed.inject(ApplicationRef);
    appRef.tick();
    await drainMicrotasks();

    expect(links.selectedStation()).toBe(first);
    expect(window.location.pathname).toBe(`/station/${first.slug}`);
    expect(window.location.search).toBe(
      `?station=${second.slug}&preset=compact&autoplay=1`,
    );
    expect(window.x86.listWindows().map((window) => window.id)).toEqual([
      'about',
      'weather',
    ]);
    expect(winamp.tuneStation).toHaveBeenCalledWith(first.slug);
    expect(window.x86.getState().ready).toBe(true);
  });

  it('waits for the async engine loader before applying Station links, flushing queued commands, and emitting x86:ready', async () => {
    const first = Stations.stations[0];
    let resolveEngine!: (engine: LinkStoreEngine) => void;
    const pendingEngine = new Promise<LinkStoreEngine>((resolve) => {
      resolveEngine = resolve;
    });
    TestBed.resetTestingModule();
    cleanupAutomationFixture(desktop);
    ({ desktop, winamp } = setupAutomationFixture({
      desktopRect: desktopRect(),
      spyConsoleError: true,
      provideStationLink: false,
      providers: () => [
        { provide: WEBAMP_ENGINE_LOADER, useValue: () => pendingEngine },
      ],
    }));
    window.history.replaceState(null, '', `/station/${first.slug}?autoplay=1`);

    let readyEventCount = 0;
    const onReady = () => {
      readyEventCount += 1;
    };
    window.addEventListener('x86:ready', onReady);
    try {
      TestBed.inject(AutomationService);
      const links = TestBed.inject(StationLinkService);
      const appRef = TestBed.inject(ApplicationRef);
      const readyPromise = window.x86.whenReady();
      command('open', ['about']);

      appRef.tick();
      await drainMicrotasks();

      expect(window.x86.getState().ready).toBe(false);
      expect(readyEventCount).toBe(0);
      expect(links.selectedStation()).toBeUndefined();
      expect(winamp.tuneStation).not.toHaveBeenCalled();

      resolveEngine(new LinkStoreEngine());
      const snapshot = await readyPromise;

      expect(snapshot.ready).toBe(true);
      expect(readyEventCount).toBe(1);
      expect(links.selectedStation()).toBe(first);
      expect(winamp.tuneStation).toHaveBeenCalledWith(first.slug);
      expect(window.x86.listWindows().map((w) => w.id)).toEqual(['about']);
    } finally {
      window.removeEventListener('x86:ready', onReady);
    }
  });

  it('selects and autoplays a ?station query without rewriting the initial URL to a path', async () => {
    const second = Stations.stations[1];
    window.history.replaceState(
      null,
      '',
      `/?station=${second.slug}&preset=split&autoplay=1`,
    );

    TestBed.inject(AutomationService);
    const links = TestBed.inject(StationLinkService);
    const appRef = TestBed.inject(ApplicationRef);
    appRef.tick();
    await drainMicrotasks();

    expect(links.selectedStation()).toBe(second);
    expect(window.location.pathname).toBe('/');
    expect(window.location.search).toBe(
      `?station=${second.slug}&preset=split&autoplay=1`,
    );
    expect(winamp.tuneStation).toHaveBeenCalledWith(second.slug);
    expect(window.x86.listWindows().map((window) => window.id)).toEqual([
      'announcements',
      'visualizer',
    ]);
  });

  it('keeps unknown ?station canonicalisation parameters and still applies ?preset without autoplaying', async () => {
    window.history.replaceState(
      null,
      '',
      '/station/nope?station=missing&preset=compact&autoplay=1',
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    TestBed.inject(AutomationService);
    const links = TestBed.inject(StationLinkService);
    const appRef = TestBed.inject(ApplicationRef);
    appRef.tick();
    await drainMicrotasks();

    expect(links.selectedStation()).toBeUndefined();
    expect(window.location.pathname).toBe('/');
    expect(window.location.search).toBe(
      '?station=missing&preset=compact&autoplay=1',
    );
    expect(window.x86.listWindows().map((window) => window.id)).toEqual([
      'about',
      'weather',
    ]);
    expect(warn).toHaveBeenCalled();
    expect(winamp.tuneStation).not.toHaveBeenCalled();
  });

  it('re-applies only the Station selection on popstate, never the query preset', async () => {
    TestBed.inject(AutomationService);
    const links = TestBed.inject(StationLinkService);
    const appRef = TestBed.inject(ApplicationRef);
    appRef.tick();
    await drainMicrotasks();
    expect(window.x86.listWindows()).toEqual([]);

    window.history.replaceState(null, '', '/?preset=split');
    window.dispatchEvent(new PopStateEvent('popstate'));
    appRef.tick();

    expect(links.selectedStation()).toBeUndefined();
    expect(window.x86.listWindows()).toEqual([]);
    expect(winamp.setWinampLayout).not.toHaveBeenCalled();
  });
});

class LinkStoreEngine {
  status = 'STOPPED';
  calls: string[] = [];
  private listeners = new Set<() => void>();
  private state = {
    playlist: {
      trackOrder: Stations.stations.map((_station, index) => index),
      currentTrack: null as number | null,
      lastSelectedIndex: null as number | null,
      selectedTracks: [] as number[],
    },
    tracks: Object.fromEntries(
      Stations.stations.map((station, index) => [
        String(index),
        { url: station.url },
      ]),
    ),
    display: { closed: false, playlistScrollPosition: 0 },
    windows: {
      genWindows: {
        playlist: { open: true, size: [0, 0] },
      },
    },
  };

  store = {
    getState: () => this.state,
    subscribe: (cb: () => void) => {
      this.listeners.add(cb);
      return () => this.listeners.delete(cb);
    },
    dispatch: (action: Record<string, unknown>) => this.dispatch(action),
  };

  getPlayerMediaStatus(): string {
    return this.status;
  }

  reopen(): void {
    this.calls.push('reopen');
    this.state.display.closed = false;
  }

  private dispatch(action: Record<string, unknown>): void {
    const playlist = this.state.playlist;
    switch (action['type']) {
      case 'CLICKED_TRACK': {
        const index = (action['index'] as number | undefined) ?? 0;
        const id = playlist.trackOrder[index];
        if (id !== undefined) {
          playlist.selectedTracks = [id];
          playlist.lastSelectedIndex = index;
        }
        break;
      }
      case 'SELECT_ZERO':
        playlist.selectedTracks = [];
        break;
      case 'SET_PLAYLIST_SCROLL_POSITION':
        this.state.display.playlistScrollPosition =
          (action['position'] as number | undefined) ?? 0;
        break;
      case 'TOGGLE_WINDOW': {
        const windowId = action['windowId'] as string | undefined;
        if (windowId === 'playlist') {
          this.state.windows.genWindows.playlist.open =
            !this.state.windows.genWindows.playlist.open;
        }
        break;
      }
    }
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}

describe('AutomationService applyPreset after a manual Window drag', () => {
  let desktop: HTMLDivElement;

  const rect = (left: number, top: number, width: number, height: number) =>
    ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
      toJSON: () => ({}),
    }) as DOMRect;

  beforeEach(() => {
    desktop = setupAutomationFixture({
      desktopRect: desktopRect(),
      spyConsoleError: true,
      provideMount: false,
      weather: null,
    }).desktop;
  });

  afterEach(() => cleanupAutomationFixture(desktop));

  it('restores preset bounds, order and Active Window after a manual drag', async () => {
    TestBed.inject(AutomationService);
    const appRef = TestBed.inject(ApplicationRef);
    appRef.tick();
    await drainMicrotasks();
    window.x86.applyPreset('compact');

    const frames = desktop.querySelectorAll('.window');
    expect(frames.length).toBe(2);
    const aboutFrame = frames[0] as HTMLElement;
    const ng = (
      globalThis as unknown as {
        ng?: { getComponent(element: Element): unknown };
      }
    ).ng;
    expect(ng).toBeDefined();
    const windowComponent = ng!.getComponent(aboutFrame.parentElement!) as {
      onDragEnded(event: { source: { reset(): void } }): void;
    };
    vi.spyOn(aboutFrame, 'getBoundingClientRect').mockReturnValue(
      rect(123, 234, 300, 200),
    );
    windowComponent.onDragEnded({ source: { reset: vi.fn() } });
    appRef.tick();

    expect(
      window.x86.listWindows().find((window) => window.id === 'about')?.bounds,
    ).toMatchObject({ x: 123, y: 234 });
    window.x86.raise('about');
    expect(
      window.x86.listWindows().find((window) => window.id === 'about')?.active,
    ).toBe(true);

    window.x86.applyPreset('compact');

    const aboutFrameAfterPreset = desktop.querySelector(
      '.window',
    ) as HTMLElement;
    expect(aboutFrameAfterPreset.style.width).toBe('300px');
    expect(aboutFrameAfterPreset.classList).toContain('explicit-width');

    expect(window.x86.listWindows()).toEqual([
      {
        id: 'about',
        active: false,
        visible: true,
        bounds: { x: 40, y: 270, w: 300, h: 200 },
      },
      {
        id: 'weather',
        active: true,
        visible: true,
        bounds: { x: 640, y: 40, w: 320, h: 260 },
      },
    ]);
  });

  it('hides an open Window by class without touching its mounted content, then shows it again', async () => {
    TestBed.inject(AutomationService);
    const appRef = TestBed.inject(ApplicationRef);
    appRef.tick();
    await drainMicrotasks();

    window.x86.open('about');
    const frame = desktop.querySelector('.window') as HTMLElement;
    const content = frame.querySelector('.window-pane')!.firstElementChild;

    window.x86.hide('about');

    expect(frame.classList).toContain('is-hidden');
    expect(frame.querySelector('.window-pane')!.firstElementChild).toBe(
      content,
    );
    expect(window.x86.listWindows()[0]).toMatchObject({
      id: 'about',
      active: false,
      visible: false,
    });

    window.x86.show('about');

    expect(frame.classList).not.toContain('is-hidden');
    expect(frame.querySelector('.window-pane')!.firstElementChild).toBe(
      content,
    );
    expect(window.x86.listWindows()[0]).toMatchObject({
      id: 'about',
      active: true,
      visible: true,
    });
  });
});

describe('AutomationService declarative layouts and capability APIs', () => {
  let desktop: HTMLDivElement;
  let onWindow: WindowListenerHelper;
  let mount: Mock;
  let winamp: ReturnType<typeof winampMock>;
  let ambience: AmbienceMock;

  beforeEach(() => {
    const fixture = setupAutomationFixture({
      desktopRect: desktopRect(),
      spyConsoleError: true,
    });
    ({ desktop, mount, winamp, onWindow } = fixture);
    ambience = fixture.ambience!;
    TestBed.inject(AutomationService);
  });

  afterEach(() => cleanupAutomationFixture(desktop));

  it('validates an entire applyLayout definition before mutating anything', async () => {
    await becomeReady();
    window.x86.open('about');
    const before = window.x86.listWindows();
    const mounts = mount.mock.calls.length;
    vi.clearAllMocks();

    const invalid: unknown[] = [
      null,
      { unknownField: true },
      { windows: 'not-an-array' },
      { windows: [{ id: 'nope' }] },
      { windows: [{ id: 'webamp' }] },
      { windows: [{ id: 'about', state: 'bogus' }] },
      { windows: [{ id: 'about', bounds: { x: 'bad' } }] },
      { windows: [{ id: 'about' }, { id: 'about' }] },
      { winamp: { windows: { bogus: true } } },
      { winamp: { windows: { main: 'yes' } } },
      { winamp: { layout: 'bogus' } },
      { winamp: { layout: 'top-left', positions: 'center' } },
      { weather: { app: 'nope' } },
      { weather: { location: 5 } },
      { surfer: { autoSurf: 'yes' } },
      { surfer: { intervalMinutes: 2 } },
      { surfer: { interval: 5, intervalMinutes: 10 } },
      { ambience: { playing: 'yes' } },
      { ambience: { muted: 1 } },
      { ambience: { volume: Number.NaN } },
    ];
    for (const definition of invalid) {
      expect(() => window.x86.applyLayout(definition as never)).toThrow();
    }

    expect(window.x86.listWindows()).toEqual(before);
    expect(mount).not.toHaveBeenCalled();
    expect(winamp.openWinampWindow).not.toHaveBeenCalled();
    expect(winamp.closeWinampWindow).not.toHaveBeenCalled();
    expect(winamp.setWinampLayout).not.toHaveBeenCalled();
    expect(ambience.setMuted).not.toHaveBeenCalled();
    expect(ambience.setVolume).not.toHaveBeenCalled();
    expect(mounts).toBe(1);
  });

  it('distinguishes hiding, closing, showing, and opening managed Windows', async () => {
    await becomeReady();
    window.x86.open('about');
    const mountsAfterAbout = mount.mock.calls.length;

    window.x86.applyLayout({
      windows: [
        { id: 'about', state: 'hide' },
        { id: 'weather', state: 'hidden' },
      ],
    });
    expect(window.x86.listWindows()).toEqual([
      {
        id: 'about',
        active: false,
        visible: false,
        bounds: { x: 0, y: 0, w: 0, h: 0 },
      },
    ]);
    expect(mount).toHaveBeenCalledTimes(mountsAfterAbout);

    window.x86.applyLayout({
      windows: [{ id: 'weather', state: 'show' }],
      unlistedWindows: 'keep',
    });
    expect(window.x86.listWindows().map((window) => window.id)).toEqual([
      'about',
    ]);
    expect(mount).toHaveBeenCalledTimes(mountsAfterAbout);

    window.x86.applyLayout({
      windows: [
        {
          id: 'weather',
          state: 'open',
          bounds: { x: 10, y: 20, w: 30, h: 40 },
        },
      ],
      unlistedWindows: 'keep',
    });
    expect(window.x86.listWindows()).toEqual([
      {
        id: 'about',
        active: false,
        visible: false,
        bounds: { x: 0, y: 0, w: 0, h: 0 },
      },
      {
        id: 'weather',
        active: true,
        visible: true,
        bounds: { x: 10, y: 20, w: 30, h: 40 },
      },
    ]);
    expect(mount).toHaveBeenCalledTimes(mountsAfterAbout + 1);

    window.x86.applyLayout({
      windows: [{ id: 'weather', state: 'close' }],
      unlistedWindows: 'keep',
    });
    expect(window.x86.listWindows().map((window) => window.id)).toEqual([
      'about',
    ]);

    window.x86.open('weather');
    window.x86.applyLayout({
      windows: [{ id: 'about', state: 'show' }],
      unlistedWindows: 'keep',
    });
    expect(window.x86.listWindows().map((window) => window.id)).toEqual([
      'weather',
      'about',
    ]);

    window.x86.applyLayout({
      windows: [{ id: 'about', state: 'close' }],
    });
    expect(window.x86.listWindows()).toEqual([]);
  });

  it('applies Winamp per-window open state and positions in one definition', async () => {
    await becomeReady();
    const positions = {
      main: { x: 1, y: 2 },
      playlist: { x: 3, y: 4 },
      equalizer: { x: 5, y: 6 },
      milkdrop: { x: 7, y: 8 },
    };

    window.x86.applyLayout({
      winamp: {
        windows: {
          main: true,
          playlist: true,
          equalizer: false,
          milkdrop: false,
        },
        layout: positions,
      },
    });

    expect(winamp.openWinampWindow.mock.calls).toEqual([
      ['main'],
      ['playlist'],
    ]);
    expect(winamp.closeWinampWindow.mock.calls).toEqual([
      ['equalizer'],
      ['milkdrop'],
    ]);
    expect(winamp.setWinampLayout).toHaveBeenLastCalledWith(positions);

    window.x86.applyLayout({ winamp: { positions: 'top-left' } });
    expect(winamp.setWinampLayout).toHaveBeenLastCalledWith('top-left');
  });

  it('queues applyLayout and the new absolute and toggle actions before ready', async () => {
    window.x86.applyLayout({
      windows: [
        { id: 'about', state: 'open', bounds: { x: 1, y: 2, w: 3, h: 4 } },
      ],
      winamp: { windows: { main: true }, layout: 'top-left' },
    });
    command('applyLayout', [
      {
        windows: [{ id: 'weather', state: 'open' }],
        unlistedWindows: 'keep',
      },
    ]);
    window.x86.togglePlayback();
    command('ambience.setMuted', [true]);
    command('ambience.setVolume', [0.25]);

    expect(window.x86.listWindows()).toEqual([]);
    expect(winamp.openWinampWindow).not.toHaveBeenCalled();
    expect(winamp.togglePlayback).not.toHaveBeenCalled();
    expect(ambience.setMuted).not.toHaveBeenCalled();
    expect(ambience.setVolume).not.toHaveBeenCalled();

    await becomeReady();

    expect(window.x86.listWindows().map((window) => window.id)).toEqual([
      'about',
      'weather',
    ]);
    expect(winamp.openWinampWindow).toHaveBeenCalledWith('main');
    expect(winamp.setWinampLayout).toHaveBeenCalledWith('top-left');
    expect(winamp.togglePlayback).toHaveBeenCalledOnce();
    expect(ambience.setMuted).toHaveBeenCalledWith(true);
    expect(ambience.setVolume).toHaveBeenCalledWith(0.25);
  });

  it('validates new actions through both direct calls and x86:command, including invoke', async () => {
    await becomeReady();
    const errors: { action: string; message: string }[] = [];
    onWindow('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });
    expect(() => window.x86.ambience.setMuted('yes' as never)).toThrow(
      /ambience\.setMuted: muted must be a boolean/,
    );
    expect(() => window.x86.ambience.setVolume('loud' as never)).toThrow(
      /ambience\.setVolume: volume must be a number/,
    );
    expect(() => command('ambience.setMuted', ['yes'])).not.toThrow();
    expect(() => command('ambience.setVolume', ['loud'])).not.toThrow();
    expect(() => window.x86.invoke('doesNotExist')).toThrow(
      /Unknown automation action "doesNotExist"/,
    );
    expect(() => window.x86.invoke('open', 'not-an-array' as never)).toThrow(
      /invoke: args must be an array/,
    );

    expect(errors).toEqual([
      {
        action: 'ambience.setMuted',
        message: 'ambience.setMuted: muted must be a boolean',
      },
      {
        action: 'ambience.setVolume',
        message: 'ambience.setVolume: volume must be a number',
      },
    ]);
  });

  it('rejects non-finite ambience.setVolume values before calling AmbienceService', async () => {
    await becomeReady();
    const errors: { action: string; message: string }[] = [];
    onWindow('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });

    for (const value of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      expect(() => window.x86.ambience.setVolume(value)).toThrow(
        /ambience\.setVolume: volume must be a finite number/,
      );
      expect(() => window.x86.invoke('ambience.setVolume', [value])).toThrow(
        /ambience\.setVolume: volume must be a finite number/,
      );
      expect(() => command('ambience.setVolume', [value])).not.toThrow();
    }

    expect(ambience.setVolume).not.toHaveBeenCalled();
    expect(errors).toEqual(
      Array.from({ length: 3 }, () => ({
        action: 'ambience.setVolume',
        message: 'ambience.setVolume: volume must be a finite number',
      })),
    );
  });

  it('supports the window action alias, rejects state plus action conflicts, and rejects invalid unlistedWindows', async () => {
    await becomeReady();

    expect(() =>
      window.x86.applyLayout({
        windows: [{ id: 'about', state: 'open', action: 'hide' }],
      }),
    ).toThrow(
      /applyLayout: window "about" must not supply both state and action/,
    );
    expect(() =>
      window.x86.applyLayout({ unlistedWindows: 'bogus' as never }),
    ).toThrow(/applyLayout: unlistedWindows must be "close" or "keep"/);

    window.x86.applyLayout({
      windows: [
        { id: 'about', action: 'open', bounds: { x: 5, y: 6, w: 100, h: 80 } },
      ],
    });
    expect(window.x86.listWindows()).toEqual([
      {
        id: 'about',
        active: true,
        visible: true,
        bounds: { x: 5, y: 6, w: 100, h: 80 },
      },
    ]);

    window.x86.applyLayout({
      windows: [{ id: 'about', action: 'hide' }],
    });
    expect(window.x86.listWindows()[0]).toMatchObject({
      id: 'about',
      active: false,
      visible: false,
    });

    window.x86.applyLayout({
      windows: [{ id: 'about', action: 'show' }],
    });
    expect(window.x86.listWindows()[0]).toMatchObject({
      id: 'about',
      active: true,
      visible: true,
    });

    window.x86.applyLayout({
      windows: [{ id: 'about', action: 'close' }],
    });
    expect(window.x86.listWindows()).toEqual([]);
  });

  it('supports bare winamp string and position-map shorthands, hiding with bounds, and stopping ambience', async () => {
    await becomeReady();
    window.x86.open('about');

    window.x86.applyLayout({
      windows: [
        {
          id: 'about',
          state: 'hide',
          bounds: { x: 15, y: 25, w: 200, h: 150 },
        },
      ],
      winamp: 'top-left',
      ambience: { playing: false },
    });

    expect(window.x86.listWindows()).toEqual([
      {
        id: 'about',
        active: false,
        visible: false,
        bounds: { x: 15, y: 25, w: 200, h: 150 },
      },
    ]);
    expect(winamp.setWinampLayout).toHaveBeenLastCalledWith('top-left');
    expect(ambience.stop).toHaveBeenCalledOnce();
    expect(ambience.play).not.toHaveBeenCalled();

    window.x86.applyLayout({ winamp: 'center' });
    expect(winamp.setWinampLayout).toHaveBeenLastCalledWith('center');

    const positions = { main: { x: 12, y: 34 } };
    window.x86.applyLayout({ winamp: positions });
    expect(winamp.setWinampLayout).toHaveBeenLastCalledWith(positions);
  });

  it('provides whenReady and a registry-backed invoke', async () => {
    const pending = window.x86.whenReady();
    window.x86.invoke('open', ['about']);
    expect(window.x86.listWindows()).toEqual([]);

    await becomeReady();
    const readyState = await pending;
    expect(readyState.ready).toBe(true);
    expect(window.x86.listWindows().map((window) => window.id)).toEqual([
      'about',
    ]);
    expect(await window.x86.whenReady()).toEqual(window.x86.getState());
    expect((window.x86.invoke('getState') as { ready: boolean }).ready).toBe(
      true,
    );
    window.x86.invoke('ambience.setVolume', [0.7]);
    expect(ambience.setVolume).toHaveBeenCalledWith(0.7);
    expect(
      JSON.parse(JSON.stringify(window.x86.invoke('ambience.state'))),
    ).toEqual(window.x86.ambience.state());
  });

  it('exposes a complete capability manifest matching the live API and checked-in artifact', async () => {
    await becomeReady();
    const manifest = window.x86.getCapabilities();
    const livePaths: string[] = [];
    const walk = (value: Record<string, unknown>, prefix: string): void => {
      for (const [key, member] of Object.entries(value)) {
        const path = prefix ? `${prefix}.${key}` : key;
        if (typeof member === 'function') {
          livePaths.push(path);
        } else if (member !== null && typeof member === 'object') {
          walk(member as Record<string, unknown>, path);
        }
      }
    };
    walk(window.x86 as unknown as Record<string, unknown>, '');

    expect(livePaths.sort()).toEqual(Object.keys(manifest.actions).sort());
    expect(manifest.schemaVersion).toEqual(expect.any(String));
    expect(manifest.apiVersion).toEqual(expect.any(String));
    expect(manifest.catalogs.managedWindowIds).toEqual([
      'about',
      'announcements',
      'visualizer',
      'weather',
    ]);
    expect(manifest.catalogs.featureIds).toEqual(
      expect.arrayContaining([
        'about',
        'announcements',
        'visualizer',
        'webamp',
        'playradio',
        'ambience',
        'weather',
      ]),
    );
    expect(manifest.catalogs.popUpIds).toEqual(['about', 'announcements']);
    expect(manifest.catalogs.winampWindowIds).toEqual([
      'main',
      'playlist',
      'equalizer',
      'milkdrop',
    ]);
    expect([...manifest.catalogs.presets].sort()).toEqual([
      'compact',
      'default',
      'split',
    ]);
    expect(manifest.catalogs.stations.map((station) => station.slug)).toEqual(
      Stations.stations.map((station) => station.slug),
    );
    expect(manifest.catalogs.stations[0]).toEqual({
      slug: Stations.stations[0].slug,
      artist: Stations.stations[0].metaData?.artist ?? null,
      title: Stations.stations[0].metaData?.title ?? null,
    });
    expect([...manifest.catalogs.weatherSourceIds].sort()).toEqual([
      'retro',
      'ws4kp',
    ]);
    expect(manifest.catalogs.weatherSources).toEqual([
      {
        id: 'ws4kp',
        displayName: 'WeatherStar 4000+',
        acceptsLocationParam: true,
      },
      {
        id: 'retro',
        displayName: 'RetroCast',
        acceptsLocationParam: false,
      },
    ]);
    expect(manifest.catalogs.surferIntervals).toEqual([1, 5, 10, 15, 30]);
    expect(manifest.layoutDefinitionSchema).toMatchObject({
      type: 'object',
      properties: expect.objectContaining({
        windows: expect.any(Object),
        winamp: expect.any(Object),
        weather: expect.any(Object),
        surfer: expect.any(Object),
        ambience: expect.any(Object),
      }),
    });
    for (const path of [
      'scrollPlaylist',
      'setPlaylistScroll',
      'togglePlayback',
      'applyLayout',
      'whenReady',
      'invoke',
      'getCapabilities',
      'ambience.setMuted',
      'ambience.setVolume',
    ]) {
      expect(manifest.actions[path]).toBeDefined();
      expect(manifest.actions[path].args).toMatchObject({
        type: 'array',
        prefixItems: expect.any(Array),
      });
    }

    const artifactPath = resolve(
      process.cwd(),
      'src/assets/automation-capabilities.json',
    );
    if (process.env['UPDATE_CAPABILITIES'] === '1') {
      writeFileSync(artifactPath, `${JSON.stringify(manifest, null, 2)}\n`);
    }
    expect(JSON.parse(readFileSync(artifactPath, 'utf8'))).toEqual(manifest);
  });
});

describe('AutomationService full layout reconciliation', () => {
  let desktop: HTMLDivElement;
  let winamp: ReturnType<typeof winampMock>;
  let ambience: AmbienceMock;
  let surfer: SurferMock;
  let weather: WeatherMock;
  let winampWindows: ReturnType<typeof defaultWinampWindows>;
  let ambienceState: {
    sound: { path: string; name: string; creator: string } | null;
    volume: number;
    muted: boolean;
    playing: boolean;
  };
  let surferState: { autoSurf: boolean; intervalMinutes: number };
  let weatherState: { app: string; location: string };

  beforeEach(() => {
    winamp = winampMock();
    ambience = ambienceMock();
    surfer = surferMock();
    weather = weatherMock();
    winampWindows = defaultWinampWindows();
    ambienceState = {
      sound: null,
      volume: 0.5,
      muted: false,
      playing: false,
    };
    surferState = { autoSurf: false, intervalMinutes: 5 };
    weatherState = { app: 'ws4kp', location: 'Richmond, VA, USA' };

    winamp.getState.mockImplementation(() => ({
      playbackState: 'none',
      currentStation: null,
      selectedStation: null,
      playlistScrollPosition: 0,
      winampWindows,
    }));
    winamp.openWinampWindow.mockImplementation((id) => {
      winampWindows[id as keyof typeof winampWindows].open = true;
    });
    winamp.closeWinampWindow.mockImplementation((id) => {
      winampWindows[id as keyof typeof winampWindows].open = false;
    });
    winamp.setWinampLayout.mockImplementation((layout) => {
      if (layout !== null && typeof layout === 'object') {
        for (const [id, rawPoint] of Object.entries(layout)) {
          const point = rawPoint as { x: number; y: number };
          winampWindows[id as keyof typeof winampWindows].position = {
            x: point.x,
            y: point.y,
          };
        }
      }
    });
    ambience.state.mockImplementation(() => ambienceState);
    ambience.play.mockImplementation(() => {
      ambienceState = {
        ...ambienceState,
        playing: true,
        sound: ambienceState.sound ?? {
          path: 'assets/sound.mp3',
          name: 'Sound',
          creator: 'Creator',
        },
      };
    });
    ambience.stop.mockImplementation(() => {
      ambienceState = { ...ambienceState, playing: false };
    });
    ambience.setMuted.mockImplementation((muted: boolean) => {
      ambienceState = { ...ambienceState, muted };
    });
    ambience.setVolume.mockImplementation((volume: number) => {
      const level = Math.min(1, Math.max(0.1, Math.round(volume * 100) / 100));
      ambienceState = { ...ambienceState, volume: level };
    });
    surfer.autoSurf.mockImplementation(() => surferState.autoSurf);
    surfer.intervalMinutes.mockImplementation(
      () => surferState.intervalMinutes,
    );
    surfer.setAutoSurf.mockImplementation((autoSurf: boolean) => {
      surferState = { ...surferState, autoSurf };
    });
    surfer.setInterval.mockImplementation((minutes: number) => {
      surferState = { ...surferState, intervalMinutes: minutes };
    });
    weather.activeAppId.mockImplementation(() => weatherState.app);
    weather.location.mockImplementation(() => weatherState.location);
    weather.setActiveApp.mockImplementation((app: string) => {
      weatherState = { ...weatherState, app };
    });
    weather.updateLocation.mockImplementation((location: string) => {
      if (weatherState.app === 'ws4kp') {
        weatherState = { ...weatherState, location };
      }
    });

    desktop = setupAutomationFixture({
      desktopRect: desktopRect(),
      spyConsoleError: true,
      winamp,
      ambience,
      surfer,
      weather,
    }).desktop;
    TestBed.inject(AutomationService);
  });

  afterEach(() => cleanupAutomationFixture(desktop));

  it('converges to the same state from differing starts and on repeated application', async () => {
    await becomeReady();
    const definition = {
      windows: [
        { id: 'about', state: 'hide' as const },
        {
          id: 'visualizer',
          state: 'open' as const,
          bounds: { x: 100, y: 50, w: 400, h: 300 },
        },
        {
          id: 'weather',
          state: 'open' as const,
          bounds: { x: 600, y: 20, w: 320, h: 260 },
        },
      ],
      winamp: {
        windows: {
          main: true,
          playlist: true,
          equalizer: false,
          milkdrop: false,
        },
        layout: {
          main: { x: 10, y: 20 },
          playlist: { x: 30, y: 40 },
          equalizer: { x: 50, y: 60 },
          milkdrop: { x: 70, y: 80 },
        },
      },
      weather: { app: 'ws4kp', location: 'Seattle, WA, USA' },
      surfer: { autoSurf: true, intervalMinutes: 15 },
      ambience: { playing: true, muted: false, volume: 0.25 },
    };

    window.x86.open('about');
    window.x86.open('announcements');
    window.x86.open('visualizer');
    window.x86.hide('visualizer');
    winamp.openWinampWindow('equalizer');
    winamp.openWinampWindow('milkdrop');
    weatherState = { app: 'retro', location: 'Old Place' };
    surferState = { autoSurf: false, intervalMinutes: 5 };
    ambienceState = {
      sound: { path: 'assets/held.mp3', name: 'Held', creator: 'C' },
      volume: 0.9,
      muted: true,
      playing: false,
    };

    window.x86.applyLayout(definition);
    const first = JSON.parse(JSON.stringify(window.x86.getState()));

    expect(first.windows).toEqual([
      {
        id: 'about',
        active: false,
        visible: false,
        bounds: { x: 0, y: 0, w: 0, h: 0 },
      },
      {
        id: 'visualizer',
        active: false,
        visible: true,
        bounds: { x: 100, y: 50, w: 400, h: 300 },
      },
      {
        id: 'weather',
        active: true,
        visible: true,
        bounds: { x: 600, y: 20, w: 320, h: 260 },
      },
    ]);
    expect(first.winampWindows.main).toMatchObject({
      open: true,
      position: { x: 10, y: 20 },
    });
    expect(first.winampWindows.playlist.open).toBe(true);
    expect(first.winampWindows.equalizer.open).toBe(false);
    expect(first.winampWindows.milkdrop.open).toBe(false);
    expect(first.weather).toEqual({
      app: 'ws4kp',
      location: 'Seattle, WA, USA',
    });
    expect(first.surfer).toMatchObject({
      autoSurf: true,
      intervalMinutes: 15,
    });
    expect(first.ambience).toMatchObject({
      playing: true,
      muted: false,
      volume: 0.25,
    });

    window.x86.close('about');
    window.x86.close('visualizer');
    window.x86.close('weather');
    window.x86.close('announcements');
    window.x86.open('weather');
    window.x86.open('about');
    window.x86.open('visualizer');
    window.x86.hide('weather');
    window.x86.openWinampWindow('main');
    window.x86.closeWinampWindow('playlist');
    window.x86.openWinampWindow('equalizer');
    window.x86.closeWinampWindow('milkdrop');
    window.x86.weather.setApp('retro');
    window.x86.surfer.setAutoSurf(false);
    window.x86.surfer.setInterval(30);
    window.x86.ambience.stop();
    window.x86.ambience.setMuted(true);
    window.x86.ambience.setVolume(0.9);

    window.x86.applyLayout(definition);
    const second = JSON.parse(JSON.stringify(window.x86.getState()));
    expect(second).toEqual(first);

    window.x86.applyLayout(definition);
    const third = JSON.parse(JSON.stringify(window.x86.getState()));
    expect(third).toEqual(first);
  });
});
