import type { Mock } from 'vitest';
import { ApplicationRef } from '@angular/core';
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
import { WEBAMP_ENGINE } from '../winamp/engine';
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

function ambienceMock() {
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
    volumeUp: vi.fn(),
    volumeDown: vi.fn(),
  };
}

function surferMock() {
  return {
    currentChannel: vi.fn(() => CHANNELS[0]),
    videoUrl: vi.fn(() => null),
    autoSurf: vi.fn(() => false),
    intervalMinutes: vi.fn(() => 5),
    next: vi.fn(),
    toggleAutoSurf: vi.fn(),
    setInterval: vi.fn(),
  };
}

function weatherMock() {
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
    reopenWinamp: vi.fn(),
    playRadio: vi.fn(),
    tuneStation: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    next: vi.fn(),
    prev: vi.fn(),
    setWinampLayout: vi.fn(),
    getState: vi.fn((): WinampStateSnapshot => ({
      playbackState: 'none',
      currentStation: null,
      selectedStation: null,
      winampWindows: defaultWinampWindows(),
    })),
  };
}

describe('AutomationService', () => {
  let mount: Mock;
  let desktop: HTMLDivElement;

  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    desktop = document.createElement('div');
    desktop.className = 'desktop-bounds';
    document.body.append(desktop);
    mount = vi.fn(() => ({ destroy: vi.fn() }));

    TestBed.configureTestingModule({
      providers: [
        { provide: MountService, useValue: { mount } },
        { provide: DesktopBounds, useValue: { element: desktop } },
        {
          provide: StationLinkService,
          useValue: { selectedStation: () => undefined },
        },
        {
          provide: WinampService,
          useValue: winampMock(),
        },
        { provide: AmbienceService, useValue: ambienceMock() },
        { provide: SurferService, useValue: surferMock() },
        { provide: WeatherStarService, useValue: weatherMock() },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    Reflect.deleteProperty(window, 'x86');
    desktop.remove();
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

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
  let mount: Mock;
  let desktop: HTMLDivElement;

  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    desktop = document.createElement('div');
    desktop.className = 'desktop-bounds';
    document.body.append(desktop);
    mount = vi.fn(() => ({ destroy: vi.fn() }));

    TestBed.configureTestingModule({
      providers: [
        { provide: MountService, useValue: { mount } },
        { provide: DesktopBounds, useValue: { element: desktop } },
        {
          provide: StationLinkService,
          useValue: { selectedStation: () => undefined },
        },
        {
          provide: WinampService,
          useValue: winampMock(),
        },
        { provide: AmbienceService, useValue: ambienceMock() },
        { provide: SurferService, useValue: surferMock() },
        { provide: WeatherStarService, useValue: weatherMock() },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    Reflect.deleteProperty(window, 'x86');
    desktop.remove();
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

  it('queues mutations before ready, then flushes them in arrival order, ticks, and emits ready once', async () => {
    const ready = vi.fn();
    const tick = vi.fn();
    window.addEventListener('x86:ready', ready);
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
    window.removeEventListener('x86:ready', ready);
  });

  it('runs a queued failing mutation through x86:error without throwing out of the listener', async () => {
    const error = vi.fn();
    window.addEventListener('x86:error', error);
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
    window.removeEventListener('x86:error', error);
  });
});

describe('AutomationService Pop-up commands', () => {
  let mount: Mock;
  let desktop: HTMLDivElement;
  let appRef: ApplicationRef;

  const becomeReady = async () => {
    appRef.tick();
    await drainMicrotasks();
  };

  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    desktop = document.createElement('div');
    desktop.className = 'desktop-bounds';
    document.body.append(desktop);
    mount = vi.fn(() => ({ destroy: vi.fn() }));

    TestBed.configureTestingModule({
      providers: [
        { provide: MountService, useValue: { mount } },
        { provide: DesktopBounds, useValue: { element: desktop } },
        {
          provide: StationLinkService,
          useValue: { selectedStation: () => undefined },
        },
        {
          provide: WinampService,
          useValue: winampMock(),
        },
        { provide: AmbienceService, useValue: ambienceMock() },
        { provide: SurferService, useValue: surferMock() },
        { provide: WeatherStarService, useValue: weatherMock() },
      ],
    });
    TestBed.inject(AutomationService);
    appRef = TestBed.inject(ApplicationRef);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    Reflect.deleteProperty(window, 'x86');
    desktop.remove();
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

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
  let mount: Mock;
  let desktop: HTMLDivElement;
  let appRef: ApplicationRef;

  const becomeReady = async () => {
    appRef.tick();
    await drainMicrotasks();
  };

  const command = (action: unknown, args: unknown = []) =>
    window.dispatchEvent(
      new CustomEvent('x86:command', { detail: { action, args } }),
    );

  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    desktop = document.createElement('div');
    desktop.className = 'desktop-bounds';
    document.body.append(desktop);
    mount = vi.fn(() => ({ destroy: vi.fn() }));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    TestBed.configureTestingModule({
      providers: [
        { provide: MountService, useValue: { mount } },
        { provide: DesktopBounds, useValue: { element: desktop } },
        {
          provide: StationLinkService,
          useValue: { selectedStation: () => undefined },
        },
        {
          provide: WinampService,
          useValue: winampMock(),
        },
        { provide: AmbienceService, useValue: ambienceMock() },
        { provide: SurferService, useValue: surferMock() },
        { provide: WeatherStarService, useValue: weatherMock() },
      ],
    });
    TestBed.inject(AutomationService);
    appRef = TestBed.inject(ApplicationRef);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    Reflect.deleteProperty(window, 'x86');
    desktop.remove();
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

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
        bounds: { x: 40, y: 0, w: 0, h: 0 },
      },
      {
        id: 'about',
        active: true,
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

    for (const action of ['close', 'raise'] as const) {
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
    window.addEventListener('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });

    expect(() => command('setBounds', ['about', { x: 'bad' }])).not.toThrow();
    expect(() => command('playRadio', [5])).not.toThrow();
    expect(() => command('surfer.setInterval', ['5'])).not.toThrow();
    expect(() => command('weather.setApp', [5])).not.toThrow();
    expect(() => command('setWinampLayout', ['bogus'])).not.toThrow();

    expect(errors).toEqual([
      {
        action: 'setBounds',
        message: 'setBounds: bounds.x must be a finite number',
      },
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
    window.x86.openPopUp('about');
    window.x86.closePopUp();
    window.x86.close('about');

    expect(tick).toHaveBeenCalledTimes(6);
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
        bounds: { x: 12, y: 34, w: 200, h: 0 },
      },
    ]);
    expect(window.x86.getState().popUp).toBe('announcements');
  });

  it('reports unknown actions and command failures via x86:error without throwing', async () => {
    await becomeReady();
    const errors: { action: string; message: string }[] = [];
    window.addEventListener('x86:error', (event) => {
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

  it('supports x86:command read actions without throwing', async () => {
    await becomeReady();
    const errors = vi.fn();
    window.addEventListener('x86:error', errors);

    expect(() => command('listWindows', [])).not.toThrow();
    expect(() => command('getState', [])).not.toThrow();
    expect(errors).not.toHaveBeenCalled();
  });

  it('runs queued failures through x86:error and continues with later queued commands', async () => {
    const errors: { action: string; message: string }[] = [];
    window.addEventListener('x86:error', (event) => {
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
  let mount: Mock;
  let desktop: HTMLDivElement;
  let appRef: ApplicationRef;
  let winamp: ReturnType<typeof winampMock>;

  const becomeReady = async () => {
    appRef.tick();
    await drainMicrotasks();
  };

  const command = (action: string, args: unknown[] = []) =>
    window.dispatchEvent(
      new CustomEvent('x86:command', { detail: { action, args } }),
    );

  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    desktop = document.createElement('div');
    desktop.className = 'desktop-bounds';
    document.body.append(desktop);
    mount = vi.fn(() => ({ destroy: vi.fn() }));
    winamp = winampMock();

    TestBed.configureTestingModule({
      providers: [
        { provide: MountService, useValue: { mount } },
        { provide: DesktopBounds, useValue: { element: desktop } },
        {
          provide: StationLinkService,
          useValue: { selectedStation: () => undefined },
        },
        { provide: WinampService, useValue: winamp },
        { provide: AmbienceService, useValue: ambienceMock() },
        { provide: SurferService, useValue: surferMock() },
        { provide: WeatherStarService, useValue: weatherMock() },
      ],
    });
    TestBed.inject(AutomationService);
    appRef = TestBed.inject(ApplicationRef);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    Reflect.deleteProperty(window, 'x86');
    desktop.remove();
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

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
    window.x86.reopenWinamp();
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
    expect(winamp.reopenWinamp).toHaveBeenCalledOnce();
    expect(winamp.setWinampLayout).toHaveBeenNthCalledWith(1, 'center');
    expect(winamp.setWinampLayout).toHaveBeenNthCalledWith(2, {
      main: { x: 5, y: 6 },
    });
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
    window.x86.reopenWinamp();
    window.x86.setWinampLayout('top-left');

    expect(tick).toHaveBeenCalledTimes(9);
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
    command('reopenWinamp');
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
    expect(winamp.reopenWinamp).toHaveBeenCalledOnce();
    expect(winamp.setWinampLayout).toHaveBeenNthCalledWith(1, 'center');
    expect(winamp.setWinampLayout).toHaveBeenNthCalledWith(2, {
      main: { x: 7, y: 8 },
    });
  });

  it('queues radio and Webamp mutations before ready and runs them in order', async () => {
    const order: string[] = [];
    winamp.tuneStation.mockImplementation(() => order.push('tune'));
    winamp.setWinampLayout.mockImplementation(() => order.push('layout'));

    window.x86.tuneStation('locafm-ambient');
    window.x86.setWinampLayout('top-left');
    window.x86.open('about');

    expect(winamp.tuneStation).not.toHaveBeenCalled();
    expect(winamp.setWinampLayout).not.toHaveBeenCalled();
    expect(window.x86.getState().ready).toBe(false);

    await becomeReady();

    expect(order).toEqual(['tune', 'layout']);
    expect(window.x86.listWindows().map((w) => w.id)).toEqual(['about']);
  });

  it('reports queued radio and layout failures through x86:error and continues', async () => {
    const errors: { action: string; message: string }[] = [];
    window.addEventListener('x86:error', (event) => {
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
    window.addEventListener('x86:error', (event) => {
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
      winampWindows,
    });

    expect(winamp.getState).not.toHaveBeenCalled();
    expect(window.x86.getState().radio).toEqual({
      playbackState: 'none',
      currentStation: null,
      selectedStation: null,
    });

    await becomeReady();

    const state = window.x86.getState();
    expect(winamp.getState).toHaveBeenCalled();
    expect(state.radio).toEqual({
      playbackState: 'paused',
      currentStation: current,
      selectedStation: selected,
    });
    expect(state.winampWindows).toEqual(winampWindows);
  });
});

describe('AutomationService Ambience, Surfer, and Weather commands', () => {
  let mount: Mock;
  let desktop: HTMLDivElement;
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

  const becomeReady = async () => {
    appRef.tick();
    await drainMicrotasks();
  };

  const command = (action: string, args: unknown[] = []) =>
    window.dispatchEvent(
      new CustomEvent('x86:command', { detail: { action, args } }),
    );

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
    window.history.replaceState(null, '', '/');
    desktop = document.createElement('div');
    desktop.className = 'desktop-bounds';
    document.body.append(desktop);
    mount = vi.fn(() => ({ destroy: vi.fn() }));
    ambience = {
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
      volumeUp: vi.fn(),
      volumeDown: vi.fn(),
    };
    surfer = {
      currentChannel: vi.fn(() => surferChannel),
      videoUrl: vi.fn(() => null),
      autoSurf: vi.fn(() => false),
      intervalMinutes: vi.fn(() => 5),
      next: vi.fn(),
      toggleAutoSurf: vi.fn(),
      setInterval: vi.fn(),
    };
    weather = {
      activeAppId: vi.fn(() => 'ws4kp'),
      location: vi.fn(() => 'Richmond, VA, USA'),
      toggle: vi.fn(),
      setActiveApp: vi.fn(),
      updateLocation: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: MountService, useValue: { mount } },
        { provide: DesktopBounds, useValue: { element: desktop } },
        { provide: WinampService, useValue: winampMock() },
        { provide: AmbienceService, useValue: ambience },
        { provide: SurferService, useValue: surfer },
        { provide: WeatherStarService, useValue: weather },
      ],
    });
    TestBed.inject(AutomationService);
    appRef = TestBed.inject(ApplicationRef);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    Reflect.deleteProperty(window, 'x86');
    desktop.remove();
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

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
    window.x86.surfer.toggleAutoSurf();
    window.x86.surfer.setInterval(10);
    window.x86.weather.toggle();
    window.x86.weather.setApp('retro');
    window.x86.weather.setLocation('Seattle, WA, USA');

    expect(surfer.next).toHaveBeenCalledOnce();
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
    window.x86.surfer.toggleAutoSurf();
    window.x86.surfer.setInterval(5);
    window.x86.weather.toggle();
    window.x86.weather.setApp('retro');
    window.x86.weather.setLocation('Seattle, WA, USA');

    expect(tick).toHaveBeenCalledTimes(13);
  });

  it('mirrors namespace paths on x86:command and supports namespace state reads', async () => {
    await becomeReady();
    const errors = vi.fn();
    window.addEventListener('x86:error', errors);
    ambience.state.mockReturnValue(ambienceState);

    command('ambience.play');
    command('ambience.mute');
    command('surfer.next');
    command('surfer.setInterval', [15]);
    command('weather.setApp', ['retro']);
    command('weather.setLocation', ['Seattle, WA, USA']);
    command('ambience.state');
    command('surfer.state');

    expect(ambience.play).toHaveBeenCalledOnce();
    expect(ambience.toggle).toHaveBeenCalledOnce();
    expect(surfer.next).toHaveBeenCalledOnce();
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
    window.addEventListener('x86:error', (event) => {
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
    window.addEventListener('x86:error', (event) => {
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
    expect(() => window.x86.weather.setApp('nope')).toThrow(
      /Unknown Weather source "nope"/,
    );
    expect(() => command('surfer.setInterval', [2])).not.toThrow();
    expect(() => command('weather.setApp', ['nope'])).not.toThrow();

    expect(errors).toEqual([
      {
        action: 'surfer.setInterval',
        message: 'Unsupported auto-surf interval 2.',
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
  let mount: Mock;
  let desktop: HTMLDivElement;
  let appRef: ApplicationRef;
  let httpMock: HttpTestingController;

  const becomeReady = async () => {
    appRef.tick();
    await drainMicrotasks();
  };

  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    desktop = document.createElement('div');
    desktop.className = 'desktop-bounds';
    document.body.append(desktop);
    mount = vi.fn(() => ({ destroy: vi.fn() }));
  });

  afterEach(() => {
    httpMock?.verify();
    TestBed.resetTestingModule();
    Reflect.deleteProperty(window, 'x86');
    desktop.remove();
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

  it('loads no Surfer video before ready and drives next/auto-surf/interval with no Window open', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: MountService, useValue: { mount } },
        { provide: DesktopBounds, useValue: { element: desktop } },
        { provide: WinampService, useValue: winampMock() },
      ],
    });
    TestBed.inject(AutomationService);
    appRef = TestBed.inject(ApplicationRef);
    httpMock = TestBed.inject(HttpTestingController);

    expect(window.x86.surfer.state().videoUrl).toBeNull();
    httpMock.expectNone((r) => r.url === SEARCH_URL);

    await becomeReady();
    httpMock.expectNone((r) => r.url === SEARCH_URL);

    await withFakeTimers(async () => {
      window.x86.surfer.toggleAutoSurf();
      window.x86.surfer.setInterval(10);
      expect(window.x86.getState().surfer.autoSurf).toBe(true);
      expect(window.x86.getState().surfer.intervalMinutes).toBe(10);
      expect(window.x86.listWindows()).toEqual([]);

      vi.advanceTimersByTime(10 * 60_000);
      expect(window.x86.surfer.state().channel).toEqual(CHANNELS[1]);
      expect(window.x86.surfer.state().videoUrl).toBeNull();

      // The auto-surf timer started a real archive fetch without any Window.
      expect(
        httpMock.match((r) => r.url === SEARCH_URL).length,
      ).toBeGreaterThan(0);

      expect(() => window.x86.surfer.setInterval(2)).toThrow(
        /Unsupported auto-surf interval 2/,
      );
    });
  });
});

describe('AutomationService layout presets', () => {
  let mount: Mock;
  let desktop: HTMLDivElement;
  let appRef: ApplicationRef;
  let winamp: ReturnType<typeof winampMock>;

  const becomeReady = async () => {
    appRef.tick();
    await drainMicrotasks();
  };

  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    desktop = document.createElement('div');
    desktop.className = 'desktop-bounds';
    desktop.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 1000,
        height: 500,
        right: 1000,
        bottom: 500,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.append(desktop);
    mount = vi.fn(() => ({ destroy: vi.fn() }));
    winamp = winampMock();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    TestBed.configureTestingModule({
      providers: [
        { provide: MountService, useValue: { mount } },
        { provide: DesktopBounds, useValue: { element: desktop } },
        {
          provide: StationLinkService,
          useValue: { selectedStation: () => undefined },
        },
        { provide: WinampService, useValue: winamp },
        { provide: AmbienceService, useValue: ambienceMock() },
        { provide: SurferService, useValue: surferMock() },
        { provide: WeatherStarService, useValue: weatherMock() },
      ],
    });
    TestBed.inject(AutomationService);
    appRef = TestBed.inject(ApplicationRef);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    Reflect.deleteProperty(window, 'x86');
    desktop.remove();
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

  it('applies split: closes unlisted managed Windows, opens listed Windows in order with resolved bounds, and centres Winamp', async () => {
    await becomeReady();
    window.x86.open('about');

    window.x86.applyPreset('split');

    expect(window.x86.listWindows()).toEqual([
      {
        id: 'announcements',
        active: false,
        bounds: { x: 40, y: 40, w: 420, h: 420 },
      },
      {
        id: 'visualizer',
        active: true,
        bounds: { x: 540, y: 40, w: 420, h: 420 },
      },
    ]);
    expect(winamp.setWinampLayout).toHaveBeenCalledWith('center');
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
        bounds: { x: 40, y: 270, w: 300, h: 200 },
      },
      {
        id: 'weather',
        active: true,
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
    window.addEventListener('x86:error', (event) => {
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
});

describe('AutomationService URL bootstrap', () => {
  let mount: Mock;
  let desktop: HTMLDivElement;
  let appRef: ApplicationRef;
  let winamp: ReturnType<typeof winampMock>;
  let selected: Station | undefined;

  const becomeReady = async () => {
    appRef = TestBed.inject(ApplicationRef);
    appRef.tick();
    await drainMicrotasks();
  };

  const rect = (width = 1000, height = 500) =>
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

  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    selected = undefined;
    desktop = document.createElement('div');
    desktop.className = 'desktop-bounds';
    desktop.getBoundingClientRect = () => rect();
    document.body.append(desktop);
    mount = vi.fn(() => ({ destroy: vi.fn() }));
    winamp = winampMock();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    TestBed.configureTestingModule({
      providers: [
        { provide: MountService, useValue: { mount } },
        { provide: DesktopBounds, useValue: { element: desktop } },
        {
          provide: StationLinkService,
          useValue: { selectedStation: () => selected },
        },
        { provide: WinampService, useValue: winamp },
        { provide: AmbienceService, useValue: ambienceMock() },
        { provide: SurferService, useValue: surferMock() },
        { provide: WeatherStarService, useValue: weatherMock() },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    Reflect.deleteProperty(window, 'x86');
    desktop.remove();
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

  it('applies ?preset before queued commands and emits x86:ready last', async () => {
    window.history.replaceState(null, '', '/?preset=split');
    const order: string[] = [];
    winamp.setWinampLayout.mockImplementation((layout) => {
      order.push(`layout:${String(layout)}`);
    });
    window.addEventListener('x86:ready', () => order.push('ready'));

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
    window.addEventListener('x86:error', (event) => {
      errors.push((event as CustomEvent).detail);
    });
    window.addEventListener('x86:ready', ready);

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
    window.addEventListener('x86:ready', () => order.push('ready'));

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
    window.addEventListener('x86:error', errors);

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
  let engine: LinkStoreEngine;
  let winamp: ReturnType<typeof winampMock>;

  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    desktop = document.createElement('div');
    desktop.className = 'desktop-bounds';
    desktop.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 1000,
        height: 500,
        right: 1000,
        bottom: 500,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.append(desktop);
    engine = new LinkStoreEngine();
    winamp = winampMock();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    TestBed.configureTestingModule({
      providers: [
        {
          provide: MountService,
          useValue: { mount: vi.fn(() => ({ destroy: vi.fn() })) },
        },
        { provide: DesktopBounds, useValue: { element: desktop } },
        { provide: WEBAMP_ENGINE, useValue: engine },
        { provide: WinampService, useValue: winamp },
        { provide: AmbienceService, useValue: ambienceMock() },
        { provide: SurferService, useValue: surferMock() },
        { provide: WeatherStarService, useValue: weatherMock() },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    Reflect.deleteProperty(window, 'x86');
    desktop.remove();
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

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
  let winamp: ReturnType<typeof winampMock>;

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
    window.history.replaceState(null, '', '/');
    desktop = document.createElement('div');
    desktop.className = 'desktop-bounds';
    desktop.getBoundingClientRect = () => rect(0, 0, 1000, 500);
    document.body.append(desktop);
    winamp = winampMock();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    TestBed.configureTestingModule({
      providers: [
        { provide: DesktopBounds, useValue: { element: desktop } },
        {
          provide: StationLinkService,
          useValue: { selectedStation: () => undefined },
        },
        { provide: WinampService, useValue: winamp },
        { provide: AmbienceService, useValue: ambienceMock() },
        { provide: SurferService, useValue: surferMock() },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    Reflect.deleteProperty(window, 'x86');
    desktop.remove();
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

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
    expect(aboutFrameAfterPreset.style.minWidth).toBe('0px');

    expect(window.x86.listWindows()).toEqual([
      {
        id: 'about',
        active: false,
        bounds: { x: 40, y: 270, w: 300, h: 200 },
      },
      {
        id: 'weather',
        active: true,
        bounds: { x: 640, y: 40, w: 320, h: 260 },
      },
    ]);
  });
});
