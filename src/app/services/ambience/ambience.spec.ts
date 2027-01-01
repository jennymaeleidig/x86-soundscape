import { TestBed } from '@angular/core/testing';

import { AmbienceService, levelPercent } from './ambience';
import { FakeAudio } from '../../../testing/fake-audio';
import { drainMicrotasks } from '../../../testing/flush';

describe('AmbienceService', () => {
  let service: AmbienceService;

  beforeEach(() => {
    FakeAudio.install();

    TestBed.configureTestingModule({ providers: [AmbienceService] });
    service = TestBed.inject(AmbienceService);
  });

  afterEach(() => {
    FakeAudio.restore();
    vi.restoreAllMocks();
  });

  it('1. starts at { null, 0.50, false, false }', () => {
    expect(service.state()).toEqual({
      sound: null,
      volume: 0.5,
      muted: false,
      playing: false,
    });
  });

  it('2. five presses of Volume − leave 0.10, a further press changes nothing, and Volume + clamps at 1.00', () => {
    for (let press = 0; press < 5; press++) {
      service.volumeDown();
    }
    expect(service.state().volume).toBe(0.1);
    // The floor is the floor, not a mute: silence stays the flag's business.
    expect(service.state().muted).toBe(false);

    service.volumeDown();
    expect(service.state().volume).toBe(0.1);

    for (let press = 0; press < 20; press++) {
      service.volumeUp();
    }
    expect(service.state().volume).toBe(1.0);
  });

  it('3. mute sits beside the remembered level, and survives shuffle, stop, play and a refused load', async () => {
    service.shuffle();
    expect(FakeAudio.last.volume).toBe(0.5);

    service.toggle(); // audible → muted
    expect(service.state()).toMatchObject({
      muted: true,
      volume: 0.5,
      playing: true,
    });
    expect(FakeAudio.last.volume).toBe(0);

    service.shuffle();
    expect(service.state().muted).toBe(true);
    expect(FakeAudio.last.volume).toBe(0);

    service.stop();
    expect(service.state()).toMatchObject({ muted: true, playing: false });
    service.play();
    expect(service.state()).toMatchObject({ muted: true, playing: true });
    expect(FakeAudio.last.volume).toBe(0);

    FakeAudio.refusePlay = true;
    service.shuffle();
    await drainMicrotasks();
    expect(service.state()).toMatchObject({
      muted: true,
      volume: 0.5,
      playing: false,
    });
    expect(FakeAudio.last.volume).toBe(0);
  });

  it('4. Volume + clears the mute and raises one step (0.50 → 0.60); Volume − while muted lowers and stays silent', () => {
    service.shuffle();
    service.toggle(); // muted at 0.50

    service.volumeUp();
    expect(service.state()).toMatchObject({ muted: false, volume: 0.6 });
    expect(FakeAudio.last.volume).toBe(0.6);

    service.toggle(); // muted at 0.60
    service.volumeDown();
    expect(service.state()).toMatchObject({ muted: true, volume: 0.5 });
    expect(FakeAudio.last.volume).toBe(0);
  });

  it('5. the level is settable while nothing is held, and the next Sound adopts it', () => {
    service.volumeDown();
    service.volumeDown();
    expect(service.state()).toMatchObject({ sound: null, volume: 0.3 });

    service.play(); // nothing held → a random Sound
    expect(service.state().volume).toBe(0.3);
    expect(FakeAudio.last.volume).toBe(0.3);
  });

  it('6. toggle is the audibility toggle, and resumes the held Sound instead of drawing a new one', () => {
    service.shuffle();
    const held = service.state().sound;
    expect(held).not.toBeNull();

    service.toggle();
    expect(service.state()).toMatchObject({
      muted: true,
      playing: true,
      sound: held,
    });

    service.stop(); // silent from here, and still holding
    service.toggle();
    expect(service.state()).toMatchObject({
      muted: false,
      playing: true,
      sound: held,
    });
    expect(FakeAudio.last.src).toBe(held?.path);
    expect(FakeAudio.last.playCount).toBe(1);
  });

  it('7. stop keeps the Sound, play resumes it from the beginning, and shuffle is the only thing that replaces it', () => {
    vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.999);

    service.shuffle();
    const held = service.state().sound;
    expect(held).not.toBeNull();
    const first = FakeAudio.last;
    first.currentTime = 42;

    service.stop();
    expect(first.pause).toHaveBeenCalledTimes(1);
    expect(first.currentTime).toBe(0);
    expect(service.state()).toMatchObject({ sound: held, playing: false });

    service.play();
    expect(service.state()).toMatchObject({ sound: held, playing: true });
    const resumed = FakeAudio.last;
    expect(resumed).not.toBe(first);
    expect(resumed.src).toBe(held?.path);
    expect(resumed.currentTime).toBe(0);

    service.shuffle();
    expect(service.state().sound).not.toBe(held);
  });

  it('8. a refused play is an ordinary state on both play paths, and no rejection escapes', async () => {
    // An escaping rejection fails this suite; the assertions below are the
    // state it would leave behind.
    FakeAudio.refusePlay = true;

    service.play(); // nothing held → a random Sound
    await drainMicrotasks();
    const held = service.state().sound;
    expect(held).not.toBeNull();
    expect(service.state()).toMatchObject({ playing: false });

    service.play(); // the held Sound
    await drainMicrotasks();
    expect(service.state()).toMatchObject({ sound: held, playing: false });
  });

  it('9. togglePlayback is stop while running and play while stopped, holding the Sound across the pair', () => {
    service.shuffle();
    const held = service.state().sound;
    expect(service.state()).toMatchObject({ playing: true, sound: held });

    service.togglePlayback();
    expect(service.state()).toMatchObject({ playing: false, sound: held });

    service.togglePlayback();
    expect(service.state()).toMatchObject({ playing: true, sound: held });
    expect(FakeAudio.last.src).toBe(held?.path);
  });

  it('10. setMuted sets only the mute flag and setVolume clamps and rounds absolutely', () => {
    service.shuffle();
    expect(service.state().playing).toBe(true);

    service.setMuted(true);
    expect(service.state()).toMatchObject({ muted: true, playing: true });
    expect(FakeAudio.last.volume).toBe(0);
    service.setMuted(true);
    expect(service.state().muted).toBe(true);
    service.setMuted(false);
    expect(service.state()).toMatchObject({ muted: false, playing: true });
    expect(FakeAudio.last.volume).toBe(0.5);

    service.setVolume(0.876);
    expect(service.state().volume).toBe(0.88);
    expect(FakeAudio.last.volume).toBe(0.88);
    service.setVolume(0);
    expect(service.state().volume).toBe(0.1);
    service.setVolume(5);
    expect(service.state().volume).toBe(1);

    service.setMuted(true);
    service.setVolume(0.4);
    expect(service.state()).toMatchObject({ muted: true, volume: 0.4 });
    expect(FakeAudio.last.volume).toBe(0);
  });

  it('11. setMuted does not start playback and rejects invalid absolute input', () => {
    service.setMuted(true);
    expect(service.state()).toMatchObject({
      sound: null,
      muted: true,
      playing: false,
    });
    expect(() => service.setMuted('yes' as never)).toThrow(/boolean/);
    expect(() => service.setVolume(Number.NaN)).toThrow(/finite number/);
  });

  it('12. enables looping on audio elements created by play() and shuffle()', () => {
    service.play();
    expect(FakeAudio.last.loop).toBe(true);

    service.shuffle();
    expect(FakeAudio.last.loop).toBe(true);
  });

  it('13. element.onerror releases the active element and stops playback while holding the Sound', () => {
    service.shuffle();
    const held = service.state().sound;
    const active = FakeAudio.last;
    active.currentTime = 17;

    active.onerror?.();

    expect(active.pause).toHaveBeenCalledTimes(1);
    expect(active.currentTime).toBe(0);
    expect(service.state()).toMatchObject({ sound: held, playing: false });

    // A subsequent stop() is a no-op because the element was already released.
    service.stop();
    expect(active.pause).toHaveBeenCalledTimes(1);
  });

  it('14. element.onerror on a stale element is ignored after a newer element starts', () => {
    service.shuffle();
    const stale = FakeAudio.last;

    service.shuffle();
    const active = FakeAudio.last;
    const held = service.state().sound;

    stale.onerror?.();

    expect(service.state()).toMatchObject({ sound: held, playing: true });
    expect(active.pause).not.toHaveBeenCalled();
  });

  it('15. a stale play() rejection does not stop playback after a newer element starts', async () => {
    FakeAudio.refusePlay = true;
    service.shuffle();

    FakeAudio.refusePlay = false;
    service.shuffle();
    const active = FakeAudio.last;
    const held = service.state().sound;

    await drainMicrotasks();

    expect(service.state()).toMatchObject({ sound: held, playing: true });
    expect(FakeAudio.last).toBe(active);
  });

  it('16. toggle() starts a random Sound from idle and unmutes without rebuilding FakeAudio when muted-playing', () => {
    expect(service.state()).toMatchObject({
      sound: null,
      muted: false,
      playing: false,
    });

    // From idle (sound: null)
    service.toggle();
    const first = FakeAudio.last;
    const held = service.state().sound;
    expect(held).not.toBeNull();
    expect(service.state()).toMatchObject({
      sound: held,
      muted: false,
      playing: true,
    });
    expect(FakeAudio.built).toHaveLength(1);

    // Mute while playing, then toggle back to audible without constructing a new element
    service.toggle();
    expect(service.state()).toMatchObject({
      sound: held,
      muted: true,
      playing: true,
    });
    expect(first.volume).toBe(0);

    const builtBeforeUnmute = FakeAudio.built.length;
    service.toggle();
    expect(service.state()).toMatchObject({
      sound: held,
      muted: false,
      playing: true,
    });
    expect(FakeAudio.built).toHaveLength(builtBeforeUnmute);
    expect(FakeAudio.last).toBe(first);
    expect(first.volume).toBe(0.5);
  });
});

describe('levelPercent', () => {
  it('converts floor, midpoint, ceiling, and fractional levels to rounded percentages', () => {
    expect(levelPercent(0)).toBe(0);
    expect(levelPercent(0.1)).toBe(10);
    expect(levelPercent(0.5)).toBe(50);
    expect(levelPercent(1.0)).toBe(100);
    expect(levelPercent(0.29)).toBe(29);
    expect(levelPercent(0.554)).toBe(55);
    expect(levelPercent(0.555)).toBe(56);
  });
});
