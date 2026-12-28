import {
  Component,
  inject,
  ChangeDetectionStrategy,
  OnInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { NgxMarqueeComponent } from '@omnedia/ngx-marquee';
import {
  AUTO_SURF_INTERVALS,
  SurferService,
} from '../../services/surfer/surfer.service';
import { CrtComponent } from '../crt/crt.component';

export type { VideoData } from '../../services/surfer/surfer.service';

@Component({
  selector: 'app-surfer',
  imports: [CommonModule, NgxMarqueeComponent, CrtComponent],
  templateUrl: './surfer.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './surfer.component.css',
})
export class SurferComponent implements OnInit {
  private readonly surfer = inject(SurferService);

  readonly currentChannel = this.surfer.currentChannel;

  readonly video = this.surfer.video;

  readonly autoSurfIntervals = AUTO_SURF_INTERVALS;

  readonly autoSurf = this.surfer.autoSurf;

  readonly autoIntervalMinutes = this.surfer.intervalMinutes;

  ngOnInit() {
    this.surfer.init();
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

  getTooltip(title: string, uploader: string): string {
    return `Now Playing: ${title} by ${uploader} on the ${this.currentChannel().name} channel.`;
  }
}
