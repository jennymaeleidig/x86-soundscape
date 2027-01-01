import {
  Injectable,
  OnDestroy,
  computed,
  effect,
  signal,
  untracked,
} from '@angular/core';
import { type Subscription, retry } from 'rxjs';
import { ArchiveService, type Video } from '../archive/archive.service';
import { CHANNELS, type Channel } from '../archive/channels';
import { FeatureId, externalFeatureId } from '../feature/feature';
import { WindowService } from '../window/window.service';

// Re-export the archive service's Video shape under the Surfer's domain name.
export type VideoData = Video;

/** Preset auto-surf cadences, in minutes. */
export const AUTO_SURF_INTERVALS = [1, 5, 10, 15, 30] as const;

export type AutoSurfInterval = (typeof AUTO_SURF_INTERVALS)[number];

const DEFAULT_AUTO_SURF_INTERVAL: AutoSurfInterval = 5;

export const isAutoSurfInterval = (value: unknown): value is AutoSurfInterval =>
  AUTO_SURF_INTERVALS.some((preset) => preset === value);

export function autoSurfIntervalErrorMessage(value: unknown): string {
  return (
    `Unsupported auto-surf interval ${String(value)}. ` +
    `Expected one of ${AUTO_SURF_INTERVALS.join(', ')} minutes.`
  );
}

/** Rejects anything outside the supported cadences with the domain error. */
export function assertAutoSurfInterval(
  minutes: unknown,
): asserts minutes is AutoSurfInterval {
  if (!isAutoSurfInterval(minutes)) {
    throw new RangeError(autoSurfIntervalErrorMessage(minutes));
  }
}
export interface SurferState {
  channel: Channel;
  video: VideoData | null;
  loading: boolean;
  autoSurf: boolean;
  intervalMinutes: AutoSurfInterval;
}

export const INITIAL_SURFER_STATE: Readonly<SurferState> = {
  channel: CHANNELS[0],
  video: null,
  loading: false,
  autoSurf: false,
  intervalMinutes: DEFAULT_AUTO_SURF_INTERVAL,
};

@Injectable({
  providedIn: 'root',
})
export class SurferService implements OnDestroy {
  private readonly stateSignal = signal<SurferState>({
    ...INITIAL_SURFER_STATE,
  });

  /** The Surfer's one published state: every slice below derives from it. */
  readonly state = this.stateSignal.asReadonly();

  // The Surfer holds the Channel itself — no index beside it — so the label
  // it prints is the Channel it is showing and cannot go stale.
  readonly currentChannel = computed(() => this.state().channel);

  readonly video = computed(() => this.state().video);

  readonly videoUrl = computed(() => this.video()?.url ?? null);

  readonly loading = computed(() => this.state().loading);

  readonly autoSurf = computed(() => this.state().autoSurf);

  readonly intervalMinutes = computed(() => this.state().intervalMinutes);

  private readonly viewerMounted = signal(false);

  /**
   * Whether a Surfer viewer is mounted and visible. When no `visualizer` entry
   * exists in WindowService (e.g. standalone component or service unit tests),
   * a mounted viewer is treated as active.
   */
  readonly isActive = computed(() => {
    if (!this.viewerMounted()) return false;
    const visualizer = this.windows
      .state()
      .find((window) => window.id === externalFeatureId(FeatureId.Visualizer));
    return visualizer ? visualizer.visible : true;
  });

  private fetchSubscription: Subscription | undefined;

  private autoSurfTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly archive: ArchiveService,
    private readonly windows: WindowService,
  ) {
    let wasActive = false;
    effect(() => {
      const active = this.isActive();
      if (active === wasActive) return;
      wasActive = active;
      untracked(() => {
        if (active) {
          this.resumeActivity();
        } else {
          this.stopActivity();
        }
      });
    });
  }

  /**
   * The Surfer Window's init hook: marks the viewer mounted, starts the lazy
   * archive fetch if no video is loaded yet, and resumes auto-surf if enabled.
   */
  init() {
    if (this.viewerMounted()) return;
    this.viewerMounted.set(true);
    if (this.isActive()) {
      this.resumeActivity();
    }
  }

  /**
   * Suspends background polling and cancels any in-flight archive fetch when
   * the Surfer viewer unmounts, while preserving user preferences and video.
   */
  suspend() {
    this.viewerMounted.set(false);
    this.stopActivity();
  }

  /** Advances the Channel and starts a fresh fetch, resetting auto-surf's countdown. */
  next() {
    const index = CHANNELS.indexOf(this.currentChannel());
    const channel = CHANNELS[(index + 1) % CHANNELS.length];
    this.stateSignal.update((state) => ({ ...state, channel }));
    this.startFetch();
    this.syncAutoSurfTimer();
  }

  setAutoSurf(autoSurf: boolean) {
    if (this.stateSignal().autoSurf === autoSurf) return;
    this.stateSignal.update((state) => ({ ...state, autoSurf }));
    this.syncAutoSurfTimer();
  }

  toggleAutoSurf() {
    this.setAutoSurf(!this.stateSignal().autoSurf);
  }

  setInterval(minutes: number) {
    assertAutoSurfInterval(minutes);
    if (this.stateSignal().intervalMinutes === minutes) return;
    this.stateSignal.update((state) => ({
      ...state,
      intervalMinutes: minutes,
    }));
    this.syncAutoSurfTimer();
  }

  ngOnDestroy() {
    this.viewerMounted.set(false);
    this.stopActivity();
  }

  private resumeActivity() {
    if (this.stateSignal().autoSurf && this.autoSurfTimer === undefined) {
      this.scheduleAutoSurf();
    }
    if (this.stateSignal().video === null && !this.stateSignal().loading) {
      this.startFetch();
    }
  }

  private stopActivity() {
    this.cancelFetch();
    this.clearAutoSurfTimer();
  }

  private cancelFetch() {
    this.fetchSubscription?.unsubscribe();
    this.fetchSubscription = undefined;
    if (this.stateSignal().loading) {
      this.stateSignal.update((state) => ({ ...state, loading: false }));
    }
  }

  private startFetch() {
    this.fetchSubscription?.unsubscribe();
    const channel = this.currentChannel();
    this.stateSignal.update((state) => ({
      ...state,
      video: null,
      loading: true,
    }));
    // Fetch a random video directly from archive.org via ArchiveService.
    // retry(5) handles transient network failures; degenerate-page retries
    // are absorbed inside the service (up to 3 page attempts).
    this.fetchSubscription = this.archive
      .randomVideo(channel)
      .pipe(retry(5))
      .subscribe({
        next: (video) => {
          this.stateSignal.update((state) => ({
            ...state,
            video,
            loading: false,
          }));
        },
        error: () => {
          this.stateSignal.update((state) => ({
            ...state,
            video: null,
            loading: false,
          }));
        },
      });
  }

  private syncAutoSurfTimer() {
    if (!this.stateSignal().autoSurf || !this.isActive()) {
      this.clearAutoSurfTimer();
      return;
    }
    this.scheduleAutoSurf();
  }

  private scheduleAutoSurf() {
    this.clearAutoSurfTimer();
    this.autoSurfTimer = setTimeout(() => {
      this.autoSurfTimer = undefined;
      if (!this.stateSignal().autoSurf || !this.isActive()) return;
      this.next();
    }, this.intervalMinutes() * 60_000);
  }

  private clearAutoSurfTimer() {
    if (this.autoSurfTimer === undefined) return;
    clearTimeout(this.autoSurfTimer);
    this.autoSurfTimer = undefined;
  }
}
