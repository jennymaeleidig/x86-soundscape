import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal, type WritableSignal } from '@angular/core';

import { FeatureRegistry } from './feature-registry';
import { FeatureId } from './feature';
import { WindowService } from '../window/window.service';
import { WinampService } from '../winamp/winamp.service';
import { AmbienceService, type AmbienceState } from '../ambience/ambience';

describe('FeatureRegistry', () => {
  let open: Mock;
  let reopenWinamp: Mock;
  let playRadio: Mock;
  let togglePlaybackAmbience: Mock;
  let ambienceState: WritableSignal<AmbienceState>;

  const IDLE: AmbienceState = {
    sound: null,
    volume: 0.5,
    muted: false,
    playing: false,
  };

  const registry = () => TestBed.inject(FeatureRegistry);
  const row = (id: FeatureId) => registry().features.find((f) => f.id === id)!;
  const ambienceAppearance = () => row(FeatureId.Ambience).appearance();

  beforeEach(() => {
    open = vi.fn();
    reopenWinamp = vi.fn();
    playRadio = vi.fn();
    togglePlaybackAmbience = vi.fn();
    ambienceState = signal(IDLE);

    TestBed.configureTestingModule({
      providers: [
        { provide: WindowService, useValue: { open } },
        { provide: WinampService, useValue: { reopenWinamp, playRadio } },
        {
          provide: AmbienceService,
          useValue: {
            togglePlayback: togglePlaybackAmbience,
            state: ambienceState,
          },
        },
      ],
    });
  });

  it('builds seven rows, each with an identity of its own', () => {
    const ids = registry().features.map((feature) => feature.id);

    expect(ids.length).toBe(7);
    expect(new Set(ids).size).toBe(7);
  });

  it('gives every row a title and a readable appearance', () => {
    for (const feature of registry().features) {
      expect(feature.title).toBeTruthy();
      expect(feature.appearance().icon).toBeTruthy();
    }
  });

  it('names a shape and a content for every row that has a Window, so a Feature the Window cannot render is unrepresentable', () => {
    const withWindow = registry().features.filter((feature) => feature.window);

    expect(withWindow.length).toBe(4);
    for (const feature of withWindow) {
      expect(['text', 'embed']).toContain(feature.window!.shape);
      expect(feature.window!.content).toBeTruthy();
    }
  });

  it('leaves the three Actions with no Window at all', () => {
    const actions = registry()
      .features.filter((feature) => !feature.window)
      .map((feature) => feature.id);

    expect(actions).toEqual([
      FeatureId.Webamp,
      FeatureId.PlayRadio,
      FeatureId.Ambience,
    ]);
  });

  it('opens each Window row through the host, with the title and Window description the row carries', () => {
    const windowRows = registry().features.filter((feature) => feature.window);

    for (const feature of windowRows) {
      feature.activate();
    }

    expect(open.mock.calls.map(([options]) => options)).toEqual(
      windowRows.map((feature) => ({
        id: feature.id,
        title: feature.title,
        window: feature.window,
      })),
    );
  });

  it('turns the three Actions into the calls they name, never into an open', () => {
    row(FeatureId.Webamp).activate();
    row(FeatureId.PlayRadio).activate();
    row(FeatureId.Ambience).activate();

    expect(reopenWinamp).toHaveBeenCalledTimes(1);
    expect(playRadio).toHaveBeenCalledTimes(1);
    expect(togglePlaybackAmbience).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
  });

  it('leaves every activate callable without throwing', () => {
    for (const feature of registry().features) {
      expect(() => feature.activate()).not.toThrow();
    }
  });

  it("computes the Ambience row's appearance over the published state: playing shows the on icon, stopped the off, whatever the mute", () => {
    const appearance = ambienceAppearance;

    ambienceState.set({ ...IDLE, playing: true });
    expect(appearance().icon).toBe('assets/images/ambience_on.png');

    // Mute is the Menu's business: the Applet tracks running, the thing its
    // own activation toggles, so a muted-but-running machine still reads on.
    ambienceState.set({ ...IDLE, playing: true, muted: true });
    expect(appearance().icon).toBe('assets/images/ambience_on.png');

    ambienceState.set(IDLE);
    expect(appearance().icon).toBe('assets/images/ambience_off.png');
  });

  it("names the held Sound in the Ambience row's tooltip, with the mute when a Sound is latched quiet", () => {
    const appearance = ambienceAppearance;

    const rain: AmbienceState['sound'] = {
      name: 'Rain',
      creator: 'someone',
      path: 'x',
    };

    ambienceState.set(IDLE);
    expect(appearance().tooltip).toBe('Nothing playing');

    ambienceState.set({ ...IDLE, playing: true, sound: rain });
    expect(appearance().tooltip).toBe('Rain - someone');

    ambienceState.set({ ...IDLE, muted: true, playing: true, sound: rain });
    expect(appearance().tooltip).toBe('Muted — Rain - someone');
  });

  it('exposes pressed state only on the Ambience toggle and omits it on non-toggle features', () => {
    expect(ambienceAppearance().pressed).toBe(false);

    ambienceState.set({ ...IDLE, playing: true });
    expect(ambienceAppearance().pressed).toBe(true);

    ambienceState.set({ ...IDLE, playing: true, muted: true });
    expect(ambienceAppearance().pressed).toBe(true);

    ambienceState.set(IDLE);
    expect(ambienceAppearance().pressed).toBe(false);

    const nonToggle = registry().features.filter(
      (feature) => feature.id !== FeatureId.Ambience,
    );
    expect(nonToggle.length).toBe(6);
    for (const feature of nonToggle) {
      expect(feature.appearance().pressed).toBeUndefined();
    }
  });
});
