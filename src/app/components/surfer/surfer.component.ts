import {
  Component,
  ChangeDetectionStrategy,
  ElementRef,
  OnDestroy,
  OnInit,
  computed,
  effect,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { NgxMarqueeComponent } from '@omnedia/ngx-marquee';
import {
  AUTO_SURF_INTERVALS,
  SurferService,
} from '../../services/surfer/surfer.service';
import { CrtComponent } from '../crt/crt.component';

@Component({
  selector: 'app-surfer',
  imports: [CommonModule, NgxMarqueeComponent, CrtComponent],
  templateUrl: './surfer.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './surfer.component.css',
})
export class SurferComponent implements OnInit, OnDestroy {
  private readonly videoPlayer =
    viewChild<ElementRef<HTMLVideoElement>>('videoPlayer');

  readonly currentChannel = computed(() => this.surfer.state().channel);

  readonly video = computed(() => this.surfer.state().video);

  readonly autoSurfIntervals = AUTO_SURF_INTERVALS;

  readonly autoSurf = computed(() => this.surfer.state().autoSurf);

  readonly autoIntervalMinutes = computed(
    () => this.surfer.state().intervalMinutes,
  );

  readonly tooltip = computed(() => {
    const video = this.video();
    if (!video) return '';
    return `Now Playing: ${video.title} by ${video.uploader} on the ${this.currentChannel().name} channel.`;
  });

  constructor(private readonly surfer: SurferService) {
    let wasInactive = false;
    effect(() => {
      const video = this.videoPlayer()?.nativeElement;
      const active = this.surfer.isActive();
      if (!video) return;
      if (!active) {
        wasInactive = true;
        video.pause();
      } else if (wasInactive) {
        wasInactive = false;
        video.play()?.catch(() => undefined);
      }
    });
  }

  ngOnInit() {
    this.surfer.init();
  }

  ngOnDestroy() {
    this.surfer.suspend();
  }

  changeChannel() {
    this.surfer.next();
  }

  toggleAutoSurf() {
    this.surfer.toggleAutoSurf();
  }

  setAutoSurfInterval(event: Event) {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) return;

    this.surfer.setInterval(Number(target.value));
  }
}
