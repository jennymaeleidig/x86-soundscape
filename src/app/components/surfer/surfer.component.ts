import {
  Component,
  ChangeDetectionStrategy,
  OnInit,
  computed,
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
export class SurferComponent implements OnInit {
  readonly currentChannel = computed(() => this.surfer.state().channel);

  readonly video = computed(() => this.surfer.state().video);

  readonly autoSurfIntervals = AUTO_SURF_INTERVALS;

  readonly autoSurf = computed(() => this.surfer.state().autoSurf);

  readonly autoIntervalMinutes = computed(
    () => this.surfer.state().intervalMinutes,
  );

  constructor(private readonly surfer: SurferService) {}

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
