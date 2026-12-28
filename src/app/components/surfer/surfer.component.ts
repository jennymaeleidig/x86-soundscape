import {
  Component,
  inject,
  ChangeDetectionStrategy,
  OnInit,
  OnDestroy,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { type Observable, retry } from 'rxjs';
import { NgxMarqueeComponent } from '@omnedia/ngx-marquee';
import {
  ArchiveService,
  type Video,
} from '../../services/archive/archive.service';
import { CHANNELS, type Channel } from '../../services/archive/channels';
import { CrtComponent } from '../crt/crt.component';

// Re-export the service's Video shape so the template binds unchanged.
export type VideoData = Video;

/** Preset auto-surf cadences, in minutes. */
const AUTO_SURF_INTERVALS = [1, 5, 10, 15, 30] as const;

type AutoSurfInterval = (typeof AUTO_SURF_INTERVALS)[number];

const DEFAULT_AUTO_SURF_INTERVAL: AutoSurfInterval = 5;

const isAutoSurfInterval = (value: number): value is AutoSurfInterval =>
  AUTO_SURF_INTERVALS.some((preset) => preset === value);

@Component({
  selector: 'app-surfer',
  imports: [CommonModule, NgxMarqueeComponent, CrtComponent],
  templateUrl: './surfer.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './surfer.component.css',
})
export class SurferComponent implements OnInit, OnDestroy {
  private readonly currentChannelState = signal<Channel>(CHANNELS[0]);

  // The Surfer holds the Channel itself — no index beside it — so the label
  // it prints is the Channel it is showing and cannot go stale.
  readonly currentChannel = this.currentChannelState.asReadonly();

  private readonly videoState = signal<Observable<VideoData> | null>(null);

  // The current video source; replacing it starts the next archive fetch.
  readonly video = this.videoState.asReadonly();

  readonly autoSurfIntervals = AUTO_SURF_INTERVALS;

  private readonly autoSurfState = signal(false);

  readonly autoSurf = this.autoSurfState.asReadonly();

  private readonly autoIntervalMinutesState = signal<AutoSurfInterval>(
    DEFAULT_AUTO_SURF_INTERVAL,
  );

  readonly autoIntervalMinutes = this.autoIntervalMinutesState.asReadonly();

  private readonly archive = inject(ArchiveService);

  private autoSurfTimer: ReturnType<typeof setTimeout> | undefined;

  ngOnInit() {
    this.videoState.set(this.fetchVideo());
  }

  ngOnDestroy() {
    this.clearAutoSurfTimer();
  }

  changeChannel() {
    const next = CHANNELS.indexOf(this.currentChannelState()) + 1;
    this.currentChannelState.set(CHANNELS[next % CHANNELS.length]);
    this.videoState.set(this.fetchVideo());
    this.syncAutoSurfTimer();
  }

  toggleAutoSurf() {
    this.autoSurfState.update((enabled) => !enabled);
    this.syncAutoSurfTimer();
  }

  setAutoSurfInterval(event: Event) {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) return;

    const minutes = Number(target.value);
    if (!isAutoSurfInterval(minutes)) return;

    this.autoIntervalMinutesState.set(minutes);
    this.syncAutoSurfTimer();
  }

  getTooltip(title: string, uploader: string): string {
    return `Now Playing: ${title} by ${uploader} on the ${this.currentChannelState().name} channel.`;
  }

  private fetchVideo(): Observable<VideoData> {
    // Fetch a random video directly from archive.org via ArchiveService.
    // retry(5) handles transient network failures; degenerate-page retries
    // are absorbed inside the service (up to 3 page attempts).
    return this.archive.randomVideo(this.currentChannelState()).pipe(retry(5));
  }

  private syncAutoSurfTimer() {
    if (!this.autoSurfState()) {
      this.clearAutoSurfTimer();
      return;
    }
    this.scheduleAutoSurf();
  }

  private scheduleAutoSurf() {
    this.clearAutoSurfTimer();
    this.autoSurfTimer = setTimeout(() => {
      this.autoSurfTimer = undefined;
      if (!this.autoSurfState()) return;
      this.changeChannel();
    }, this.autoIntervalMinutesState() * 60_000);
  }

  private clearAutoSurfTimer() {
    if (this.autoSurfTimer === undefined) return;
    clearTimeout(this.autoSurfTimer);
    this.autoSurfTimer = undefined;
  }
}
