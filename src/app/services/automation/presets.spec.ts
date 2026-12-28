import { LAYOUT_PRESETS, resolvePreset } from './presets';

describe('layout presets', () => {
  const desktop = { width: 1000, height: 500 };

  it('defines default, split and compact in the agreed order and Winamp layouts', () => {
    expect(LAYOUT_PRESETS['default']).toMatchObject({
      windows: [],
      winamp: 'center',
    });
    expect(LAYOUT_PRESETS['split'].windows.map((w) => w.id)).toEqual([
      'announcements',
      'visualizer',
    ]);
    expect(LAYOUT_PRESETS['split'].winamp).toBe('center');
    expect(LAYOUT_PRESETS['compact'].windows.map((w) => w.id)).toEqual([
      'about',
      'weather',
    ]);
    expect(LAYOUT_PRESETS['compact'].winamp).toBe('top-left');
  });

  it('resolves fractional bounds against the current desktop size, rounded to integer pixels', () => {
    const split = resolvePreset('split', desktop);
    expect(split).toEqual({
      winamp: 'center',
      windows: [
        {
          id: 'announcements',
          bounds: { x: 40, y: 40, w: 420, h: 420 },
        },
        {
          id: 'visualizer',
          bounds: { x: 540, y: 40, w: 420, h: 420 },
        },
      ],
    });

    const compact = resolvePreset('compact', desktop);
    expect(compact).toEqual({
      winamp: 'top-left',
      windows: [
        {
          id: 'about',
          bounds: { x: 40, y: 270, w: 300, h: 200 },
        },
        {
          id: 'weather',
          bounds: { x: 640, y: 40, w: 320, h: 260 },
        },
      ],
    });
  });

  it('recomputes bounds from the desktop size at apply time', () => {
    expect(resolvePreset('split', { width: 800, height: 600 }).windows).toEqual(
      [
        {
          id: 'announcements',
          bounds: { x: 32, y: 48, w: 336, h: 504 },
        },
        {
          id: 'visualizer',
          bounds: { x: 432, y: 48, w: 336, h: 504 },
        },
      ],
    );
  });

  it('resolves the default preset to no managed Windows', () => {
    expect(resolvePreset('default', desktop)).toEqual({
      winamp: 'center',
      windows: [],
    });
  });

  it('rejects an unknown preset descriptively', () => {
    expect(() => resolvePreset('nope', desktop)).toThrow(
      /Unknown layout preset "nope"/,
    );
  });
});
