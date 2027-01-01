import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  Pipe,
  PipeTransform,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { PopUpService } from '../../services/pop-up/pop-up.service';
import { FeatureId } from '../../services/feature/feature';
import { WinampService } from '../../services/winamp/winamp.service';
import { type PlaybackState } from '../../services/winamp/playback-state';
import { NowPlayingService } from '../../services/now-playing/now-playing.service';

import { NgxMarqueeComponent } from '@omnedia/ngx-marquee';
import { AmbienceService } from '../../services/ambience/ambience';
import {
  levelLabel,
  muteActionLabel,
  nowPlayingLine,
  playbackActionLabel,
  soundCredit,
  soundName,
} from '../../services/wording/wording';

export type SubmenuId = 'edit' | 'view' | 'contact' | 'ambience';

const TOP_LEVEL_MENUS: readonly (SubmenuId | null)[] = [
  null,
  null,
  'edit',
  'view',
  'contact',
  'ambience',
];

@Pipe({ name: 'decodeHtmlString', standalone: true })
export class DecodeHtmlString implements PipeTransform {
  transform(value: string) {
    const parsed = new DOMParser().parseFromString(value, 'text/html');
    return parsed.body.textContent;
  }
}

@Component({
  selector: 'app-menu',
  standalone: true,
  imports: [DecodeHtmlString, NgxMarqueeComponent],
  templateUrl: './menu.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './menu.component.css',
})
export class MenuComponent {
  constructor(
    private popUpService: PopUpService,
    private winampService: WinampService,
    private ambienceService: AmbienceService,
    private elementRef: ElementRef<HTMLElement>,
    private cdr: ChangeDetectorRef,
  ) {}

  private readonly nowPlayingService = inject(NowPlayingService);

  /** Currently expanded top-level submenu, or `null` when all are closed. */
  private readonly _openMenu = signal<SubmenuId | null>(null);
  readonly openMenu = this._openMenu.asReadonly();

  /** Roving tabindex index for the six top-level menubar triggers. */
  private readonly _activeTopIndex = signal(0);
  readonly activeTopIndex = this._activeTopIndex.asReadonly();

  /** The published Now Playing reading; `undefined` means nothing is tuned. */
  private readonly nowPlaying = toSignal(this.nowPlayingService.nowPlaying$, {
    initialValue: undefined,
  });

  /** The player's published playback state, the row's mark's only input. */
  private readonly playbackState = toSignal(this.winampService.playbackState$, {
    initialValue: 'none' as PlaybackState,
  });

  /**
   * Whether the Now Playing row is dimmed: any state but playing — paused,
   * stopped and untuned alike — so a running player is the only one that reads
   * bright, rather than a row that is merely quiet.
   */
  readonly idle = computed(() => this.playbackState() !== 'playing');

  /** The published Ambience state; the template reads it rather than a mirror of it. */
  readonly ambienceState = this.ambienceService.state;

  /**
   * Whether Ambience's own marquee reads as stopped. It mirrors the radio's
   * idle dim: the dim says the machine is not running without a second readout,
   * and the label keeps marqueeing for the same reason the radio's does.
   */
  readonly ambienceStopped = computed(() => !this.ambienceState().playing);

  /**
   * What the Menu says about Ambience, all derived from that one state: the
   * Sound's own name and who recorded it, the level the Volume items move, the
   * mute item labelled with the action pressing it performs, and the playback
   * item, likewise labelled with what pressing it does.
   */
  readonly ambienceName = computed(() => soundName(this.ambienceState()));
  readonly ambienceCredit = computed(() => soundCredit(this.ambienceState()));
  readonly ambienceLevel = computed(() => levelLabel(this.ambienceState()));
  readonly muteAction = computed(() => muteActionLabel(this.ambienceState()));
  readonly playbackAction = computed(() =>
    playbackActionLabel(this.ambienceState()),
  );

  /**
   * The bar's whole readout, with no prefix: the shared Now Playing line, so
   * the Menu and the Ambience readout cannot disagree about what is playing.
   */
  readonly reading = computed(() => nowPlayingLine(this.nowPlaying()));

  openAbout() {
    this._openMenu.set(null);
    this.popUpService.open(FeatureId.About);
  }

  openAnnouncements() {
    this._openMenu.set(null);
    this.popUpService.open(FeatureId.Announcements);
  }

  setActiveTopIndex(index: number) {
    this._activeTopIndex.set(index);
  }

  toggleSubmenu(menu: SubmenuId, index: number) {
    this._activeTopIndex.set(index);
    this._openMenu.update((current) => (current === menu ? null : menu));
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    const target = event.target;
    if (
      target instanceof Node &&
      !this.elementRef.nativeElement.contains(target)
    ) {
      this._openMenu.set(null);
    }
  }

  onMenubarFocusOut(event: FocusEvent) {
    const related = event.relatedTarget;
    const menubar = this.elementRef.nativeElement.querySelector(
      '[role="menubar"]',
    );
    if (
      menubar &&
      (!(related instanceof Node) || !menubar.contains(related))
    ) {
      this._openMenu.set(null);
    }
  }

  onTopLevelKeydown(
    event: KeyboardEvent,
    index: number,
    menu: SubmenuId | null,
  ) {
    const wasOpen = this._openMenu() !== null;

    switch (event.key) {
      case 'ArrowRight': {
        event.preventDefault();
        const nextIndex = (index + 1) % TOP_LEVEL_MENUS.length;
        this.moveTopLevel(nextIndex, wasOpen);
        break;
      }
      case 'ArrowLeft': {
        event.preventDefault();
        const prevIndex =
          (index - 1 + TOP_LEVEL_MENUS.length) % TOP_LEVEL_MENUS.length;
        this.moveTopLevel(prevIndex, wasOpen);
        break;
      }
      case 'Home': {
        event.preventDefault();
        this.moveTopLevel(0, wasOpen);
        break;
      }
      case 'End': {
        event.preventDefault();
        this.moveTopLevel(TOP_LEVEL_MENUS.length - 1, wasOpen);
        break;
      }
      case 'ArrowDown': {
        if (menu) {
          event.preventDefault();
          this.openAndFocusSubmenu(menu, index, 'first');
        }
        break;
      }
      case 'ArrowUp': {
        if (menu) {
          event.preventDefault();
          this.openAndFocusSubmenu(menu, index, 'last');
        }
        break;
      }
      case 'Enter':
      case ' ': {
        event.preventDefault();
        if (menu) {
          this.openAndFocusSubmenu(menu, index, 'first');
        } else if (index === 0) {
          this.openAbout();
        } else if (index === 1) {
          this.openAnnouncements();
        }
        break;
      }
      case 'Escape': {
        if (wasOpen) {
          event.preventDefault();
          this._openMenu.set(null);
          this.focusTopTrigger(index);
        }
        break;
      }
    }
  }

  onSubmenuItemKeydown(
    event: KeyboardEvent,
    parentIndex: number,
    menu: SubmenuId,
  ) {
    const items = this.getSubmenuItems(menu);
    const currentIndex = items.findIndex((item) => item === event.currentTarget);

    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        if (items.length > 0) {
          const next = (currentIndex + 1) % items.length;
          items[next].focus();
        }
        break;
      }
      case 'ArrowUp': {
        event.preventDefault();
        if (items.length > 0) {
          const prev = (currentIndex - 1 + items.length) % items.length;
          items[prev].focus();
        }
        break;
      }
      case 'Home': {
        event.preventDefault();
        items[0]?.focus();
        break;
      }
      case 'End': {
        event.preventDefault();
        items[items.length - 1]?.focus();
        break;
      }
      case 'ArrowRight': {
        event.preventDefault();
        const nextTop = (parentIndex + 1) % TOP_LEVEL_MENUS.length;
        this.moveTopLevel(nextTop, true);
        break;
      }
      case 'ArrowLeft': {
        event.preventDefault();
        const prevTop =
          (parentIndex - 1 + TOP_LEVEL_MENUS.length) % TOP_LEVEL_MENUS.length;
        this.moveTopLevel(prevTop, true);
        break;
      }
      case 'Escape': {
        event.preventDefault();
        this._openMenu.set(null);
        this.cdr.detectChanges();
        this.focusTopTrigger(parentIndex);
        break;
      }
      case 'Tab': {
        this._openMenu.set(null);
        break;
      }
      case 'Enter': {
        if (event.currentTarget instanceof HTMLButtonElement) {
          event.preventDefault();
          event.currentTarget.click();
        }
        break;
      }
      case ' ': {
        if (
          event.currentTarget instanceof HTMLButtonElement ||
          event.currentTarget instanceof HTMLAnchorElement
        ) {
          event.preventDefault();
          event.currentTarget.click();
        }
        break;
      }
    }
  }

  private moveTopLevel(targetIndex: number, openIfSubmenu: boolean) {
    this._activeTopIndex.set(targetIndex);
    const nextMenu = TOP_LEVEL_MENUS[targetIndex];
    if (openIfSubmenu && nextMenu) {
      this.openAndFocusSubmenu(nextMenu, targetIndex, 'first');
    } else {
      this._openMenu.set(null);
      this.focusTopTrigger(targetIndex);
    }
  }

  private openAndFocusSubmenu(
    menu: SubmenuId,
    topIndex: number,
    position: 'first' | 'last',
  ) {
    this._activeTopIndex.set(topIndex);
    this._openMenu.set(menu);
    this.cdr.detectChanges();
    const items = this.getSubmenuItems(menu);
    const target = position === 'first' ? items[0] : items[items.length - 1];
    target?.focus();
  }

  private focusTopTrigger(index: number) {
    const triggers = this.elementRef.nativeElement.querySelectorAll<HTMLElement>(
      '[data-top-trigger]',
    );
    triggers[index]?.focus();
  }

  private getSubmenuItems(menu: SubmenuId): HTMLElement[] {
    const list = this.elementRef.nativeElement.querySelector<HTMLElement>(
      `[data-submenu="${menu}"]`,
    );
    if (!list) return [];
    return Array.from(
      list.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([aria-disabled="true"])',
      ),
    );
  }

  play() {
    this.winampService.play();
  }

  pause() {
    this.winampService.pause();
  }

  prev() {
    this.winampService.prev();
  }

  stop() {
    this.winampService.stop();
  }

  next() {
    this.winampService.next();
  }

  togglePlaybackAmbience() {
    this.ambienceService.togglePlayback();
  }

  shuffleAmbience() {
    this.ambienceService.shuffle();
  }

  volumeUpAmbience() {
    this.ambienceService.volumeUp();
  }

  volumeDownAmbience() {
    this.ambienceService.volumeDown();
  }

  toggleAmbience() {
    this.ambienceService.toggle();
  }
}
