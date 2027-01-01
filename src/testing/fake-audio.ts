/**
 * Stands in for the audio element AmbienceService builds: jsdom has no media
 * playback, and the module is a property — not a promise — because it derives
 * the element from its state rather than reading it back.
 */
import { vi } from 'vitest';

export class FakeAudio {
  static built: FakeAudio[] = [];
  static refusePlay = false;

  private static real: unknown;
  private static installed = false;

  /** Puts the fake behind the Audio the module reaches for. */
  static install(): void {
    FakeAudio.built = [];
    FakeAudio.refusePlay = false;
    // SAFETY: AmbienceService instantiates globalThis.Audio. Save and swap it at runtime.
    const audio = globalThis as unknown as { Audio: unknown };
    if (!FakeAudio.installed) {
      FakeAudio.real = audio.Audio;
      FakeAudio.installed = true;
    }
    audio.Audio = FakeAudio;
  }

  static restore(): void {
    if (!FakeAudio.installed) {
      return;
    }
    // SAFETY: install recorded the real constructor before replacing it.
    (globalThis as unknown as { Audio: unknown }).Audio = FakeAudio.real;
    FakeAudio.real = undefined;
    FakeAudio.installed = false;
  }

  /** The element the module built last. */
  static get last(): FakeAudio {
    const last = FakeAudio.built.at(-1);
    if (!last) {
      throw new Error('No FakeAudio has been built');
    }
    return last;
  }

  readonly src: string;
  loop = false;
  private _volume = 1;
  currentTime = 0;
  paused = true;
  playCount = 0;
  onerror: (() => void) | null = null;
  readonly pause = vi.fn(() => {
    this.paused = true;
  });

  get volume(): number {
    return this._volume;
  }

  set volume(value: number) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new RangeError(
        `The provided double value (${value}) is outside the [0, 1] range.`,
      );
    }
    this._volume = value;
  }

  constructor(src: string) {
    this.src = src;
    FakeAudio.built.push(this);
  }

  play(): Promise<void> {
    this.playCount += 1;
    if (FakeAudio.refusePlay) {
      return Promise.reject(new Error('playback refused'));
    }
    this.paused = false;
    return Promise.resolve();
  }
}
