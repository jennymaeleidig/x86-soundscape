import type { Mock } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { drainMicrotasks } from '../../../testing/flush';

import { AutomationService } from './automation.service';
import { DesktopBounds } from '../window/desktop-bounds';
import { MountService } from '../mount/mount';
import {
  WinampService,
  type WinampStateSnapshot,
} from '../winamp/winamp.service';
import { AmbienceService } from '../ambience/ambience';
import { defaultWinampWindows } from '../winamp/layout';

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
          provide: WinampService,
          useValue: winampMock(),
        },
        {
          provide: AmbienceService,
          useValue: { togglePlayback: vi.fn() },
        },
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
          provide: WinampService,
          useValue: winampMock(),
        },
        {
          provide: AmbienceService,
          useValue: { togglePlayback: vi.fn() },
        },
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
          provide: WinampService,
          useValue: winampMock(),
        },
        {
          provide: AmbienceService,
          useValue: { togglePlayback: vi.fn() },
        },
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
          provide: WinampService,
          useValue: winampMock(),
        },
        {
          provide: AmbienceService,
          useValue: { togglePlayback: vi.fn() },
        },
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
        { provide: WinampService, useValue: winamp },
        {
          provide: AmbienceService,
          useValue: { togglePlayback: vi.fn() },
        },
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
