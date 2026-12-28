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
export const AUTO_SURF_INTERVALS = [1, 5, 10, 15, 30] as const;

export type AutoSurfInterval = (typeof AUTO_SURF_INTERVALS)[number];

export const DEFAULT_AUTO_SURF_INTERVAL: AutoSurfInterval = 5;

@Component({
  selector: 'app-surfer',
  imports: [CommonModule, NgxMarqueeComponent, CrtComponent],
  templateUrl: './surfer.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './surfer.component.css',
})
export class SurferComponent implements OnInit, OnDestroy {
  // The Surfer holds the Channel itself — no index beside it — so the label
  // it prints is the Channel it is showing and cannot go stale.
  readonly currentChannel = signal<Channel>(CHANNELS[0]);

  // Define an Observable property for the video data
  readonly video$ = signal<Observable<VideoData> | null>(null);

  readonly autoSurfIntervals = AUTO_SURF_INTERVALS;

  readonly autoSurf = signal(false);

  readonly autoInterval = signal<AutoSurfInterval>(DEFAULT_AUTO_SURF_INTERVAL);

  private readonly archive = inject(ArchiveService);

  private autoSurfTimer: ReturnType<typeof setTimeout> | undefined;

  ngOnInit() {
    this.video$.set(this.fetchVideo());
  }

  ngOnDestroy() {
    this.clearAutoSurfTimer();
  }

  changeChannel() {
    const next = CHANNELS.indexOf(this.currentChannel()) + 1;
    this.currentChannel.set(CHANNELS[next % CHANNELS.length]);
    this.video$.set(this.fetchVideo());
    if (this.autoSurf()) this.scheduleAutoSurf();
  }

  toggleAutoSurf() {
    const next = !this.autoSurf();
    this.autoSurf.set(next);
    if (next) this.scheduleAutoSurf();
    else this.clearAutoSurfTimer();
  }

  setAutoSurfInterval(event: Event) {
    const minutes = Number((event.target as HTMLSelectElement).value);
    if (!AUTO_SURF_INTERVALS.includes(minutes as AutoSurfInterval)) return;
    this.autoInterval.set(minutes as AutoSurfInterval);
    if (this.autoSurf()) this.scheduleAutoSurf();
  }

  getTooltip(title: string, uploader: string): string {
    return `Now Playing: ${title} by ${uploader} on the ${this.currentChannel().name} channel.`;
  }

  private fetchVideo(): Observable<VideoData> {
    // Fetch a random video directly from archive.org via ArchiveService.
    // retry(5) handles transient network failures; degenerate-page retries
    // are absorbed inside the service (up to 3 page attempts).
    return this.archive.randomVideo(this.currentChannel()).pipe(retry(5));
  }

  private scheduleAutoSurf() {
    this.clearAutoSurfTimer();
    this.autoSurfTimer = setTimeout(() => {
      this.autoSurfTimer = undefined;
      if (!this.autoSurf()) return;
      this.changeChannel();
    }, this.autoInterval() * 60_000);
  }

  private clearAutoSurfTimer() {
    if (this.autoSurfTimer === undefined) return;
    clearTimeout(this.autoSurfTimer);
    this.autoSurfTimer = undefined;
  }
}
