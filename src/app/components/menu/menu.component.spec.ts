import type { Mock } from 'vitest';
import { DebugElement } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Subject } from 'rxjs';
import { DecodeHtmlString, MenuComponent } from './menu.component';
import { AmbienceService } from '../../services/ambience/ambience';
import { ambienceSounds } from '../../services/ambience/sounds';
import { PopUpService } from '../../services/pop-up/pop-up.service';
import { WinampService } from '../../services/winamp/winamp.service';
import { type PlaybackState } from '../../services/winamp/playback-state';
import { NowPlayingService } from '../../services/now-playing/now-playing.service';
import { FakeAudio } from '../../../testing/fake-audio';
import { FeatureId } from '../../services/feature/feature';

describe('MenuComponent on Ambience', () => {
  let fixture: ComponentFixture<MenuComponent>;
  let ambience: AmbienceService;
  let nowPlaying$: Subject<object | undefined>;
  let playback$: Subject<PlaybackState>;
  let winamp: {
    play: Mock;
    pause: Mock;
    prev: Mock;
    stop: Mock;
    next: Mock;
  };

  /** The bar's Now Playing readout, the marquee's one line. */
  const bar = (): string =>
    fixture.debugElement
      .query(By.css('#scroll-container .item'))
      .nativeElement.textContent.trim();

  /** The Now Playing row itself, whose dim carries the idle state. */
  const nowPlayingRow = (): DebugElement =>
    fixture.debugElement.query(By.css('#scroll-container'));

  /** The Ambience row itself, whose dim carries the stopped state. */
  const ambienceRow = (): DebugElement =>
    fixture.debugElement.query(By.css('#ambience-container'));

  /** The Ambience submenu container, the one place these items live. */
  const submenu = () =>
    fixture.debugElement.query(By.css('ul[data-submenu="ambience"]'))!;

  /** The items of that submenu, in the order the listener reads them. */
  const items = () => submenu().queryAll(By.css('li.sys-menuitem'));

  const reading = (text: string): DebugElement => {
    const found = items().find(
      (item) => item.nativeElement.textContent.trim() === text,
    );
    if (!found) {
      throw new Error(
        `the Ambience menu shows no item reading "${text}"; it shows: ` +
          items()
            .map((item) => item.nativeElement.textContent.trim())
            .join(', '),
      );
    }
    return found;
  };

  /** The level row, which the Menu prints rather than offering as a control. */
  const levelRow = (): DebugElement => {
    const found = items().find((item) =>
      item.nativeElement.textContent.trim().startsWith('Volume:'),
    );
    if (!found) throw new Error('the Ambience menu shows no level');
    return found;
  };

  const level = (): string => levelRow().nativeElement.textContent.trim();

  /** The name the marquee shows, which is the first of its four copies. */
  const name = (): string =>
    fixture.debugElement
      .query(By.css('om-marquee .item .name'))
      .nativeElement.textContent.trim();

  /** The credit beside the name, when a Sound is held. */
  const credit = (): string | null => {
    const shown = fixture.debugElement.query(By.css('om-marquee .credit'));
    return shown ? shown.nativeElement.textContent.trim() : null;
  };

  const press = (text: string) => {
    const control = reading(text).query(By.css('button')) ?? reading(text);
    control.triggerEventHandler('click', {});
    fixture.detectChanges();
  };

  beforeEach(() => {
    FakeAudio.install();
    playback$ = new Subject<PlaybackState>();
    nowPlaying$ = new Subject();
    winamp = {
      play: vi.fn(),
      pause: vi.fn(),
      prev: vi.fn(),
      stop: vi.fn(),
      next: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: PopUpService, useValue: { open: vi.fn() } },
        {
          provide: WinampService,
          useValue: {
            ...winamp,
            playbackState$: playback$,
          },
        },
        {
          provide: NowPlayingService,
          useValue: { nowPlaying$ },
        },
        AmbienceService,
      ],
    });

    fixture = TestBed.createComponent(MenuComponent);
    fixture.detectChanges();
    ambience = TestBed.inject(AmbienceService);
  });

  afterEach(() => {
    FakeAudio.restore();
  });

  it('builds the level from the same elements as the controls, so it is indented with them', () => {
    // system.css indents a row through ul[role=menu] > [role=menu-item] > a
    // (padding: 5px 20px), so a row without that anchor sits flush left.
    const row = levelRow();
    const control = reading('Play');

    expect(row.nativeElement.tagName).toBe(control.nativeElement.tagName);
    expect(row.children.length).toBe(control.children.length);
    expect(row.query(By.css('a'))).toBeTruthy();
  });

  /** The dropdown's own rows, in the order the listener reads them. */
  const menuRows = (): HTMLElement[] =>
    [...submenu().nativeElement.children] as HTMLElement[];

  it('leads with the level, breaks it with the dotted divider, and closes the name below the solid rule', () => {
    const rows = menuRows();
    const labels = rows.map((row) => row.textContent.trim() || row.tagName);
    const levelAt = labels.findIndex((text) => text.startsWith('Volume:'));
    const nameAt = rows.findIndex((row) => row.querySelector('om-marquee'));

    // The level opens the submenu, and its break is the library's dotted
    // divider row: the controls resume after it, so nothing suggests the level
    // is one of them.
    expect(levelAt).toBe(0);
    expect(rows[levelAt + 1].className).toContain('divider');
    expect(rows[levelAt + 1].getAttribute('role')).toBe('separator');
    expect(rows[levelAt + 1].querySelector('hr')).toBeFalsy();
    expect(labels[levelAt + 2]).toBe('Unmute');

    // The name closes the submenu, and the library's solid hr is what stands
    // between it and the controls.
    expect(rows[nameAt - 1].tagName).toBe('HR');
    expect(rows[nameAt - 1].getAttribute('role')).toBe('separator');
    expect(nameAt).toBe(rows.length - 1);

    // system.css has no disabled menu row, so the semantics say it instead.
    expect(
      levelRow().query(By.css('a')).nativeElement.getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('prints the level, and a press of Volume + or Volume − moves it one step while nothing plays', () => {
    expect(level()).toBe('Volume: 50%');
    expect(ambience.state().sound).toBeNull();

    press('Volume +');
    expect(level()).toBe('Volume: 60%');

    press('Volume -');
    expect(level()).toBe('Volume: 50%');
    expect(ambience.state().sound).toBeNull();
  });

  it('labels its mute item with the action pressing it performs, and that action is the audibility toggle', () => {
    expect(reading('Unmute')).toBeTruthy();

    press('Unmute');
    expect(reading('Mute')).toBeTruthy();
    expect(ambience.state()).toMatchObject({ playing: true, muted: false });
    const held = ambience.state().sound;

    press('Mute');
    expect(reading('Unmute')).toBeTruthy();
    expect(ambience.state().muted).toBe(true);

    press('Unmute');
    expect(ambience.state()).toMatchObject({
      playing: true,
      muted: false,
      sound: held,
    });
    // Two presses of the item, one Sound: the second resumed rather than drew.
    expect(FakeAudio.built).toHaveLength(1);
  });

  it('renders the three readings itself: a track as artist - title, the descriptor as the Station, and nothing tuned as the shared sentence', () => {
    // Nothing is tuned at startup, and there is no `Now Playing —` prefix:
    // the marquee is the whole readout.
    const rows = () =>
      fixture.debugElement
        .queryAll(By.css('[role="menuitem"]'))
        .map((item) => item.nativeElement.textContent.trim());
    expect(rows()).not.toContain('Now Playing —');
    expect(bar()).toBe('Nothing playing');

    nowPlaying$.next({ artist: 'soma fm', title: 'Groove Salad' });
    fixture.detectChanges();
    expect(bar()).toBe('soma fm - Groove Salad');

    // A tuned Station with no track yet reads as the Station itself.
    nowPlaying$.next({ artist: 'Isekoi Radio', title: 'live' });
    fixture.detectChanges();
    expect(bar()).toBe('Isekoi Radio - live');

    // Untuned again, the bar says the sentence, never a placeholder.
    nowPlaying$.next(undefined);
    fixture.detectChanges();
    expect(bar()).toBe('Nothing playing');
  });

  it('dims the row whenever the player is not playing, and marks a paused Station with the dim alone', () => {
    // Nothing tuned at startup: idle by default, and no Station to read.
    expect(nowPlayingRow().nativeElement.classList).toContain('idle');
    expect(bar()).toBe('Nothing playing');

    nowPlaying$.next({ artist: 'soma fm', title: 'Groove Salad' });
    playback$.next('paused');
    fixture.detectChanges();

    // The dim is the whole mark — the label keeps its text, its place and its
    // marquee, so pausing never freezes a half-scrolled title.
    expect(bar()).toBe('soma fm - Groove Salad');
    expect(nowPlayingRow().nativeElement.classList).toContain('idle');
    expect(
      fixture.debugElement.query(By.css('#scroll-container om-marquee')),
    ).toBeTruthy();

    playback$.next('playing');
    fixture.detectChanges();
    expect(bar()).toBe('soma fm - Groove Salad');
    expect(nowPlayingRow().nativeElement.classList).not.toContain('idle');

    // Stopped collapses into untuned: dimmed again, reading the sentence.
    playback$.next('none');
    nowPlaying$.next(undefined);
    fixture.detectChanges();
    expect(bar()).toBe('Nothing playing');
    expect(nowPlayingRow().nativeElement.classList).toContain('idle');
  });

  it("dims Ambience's own marquee while it is stopped, and clears the dim once it plays", () => {
    // Nothing held and nothing playing at startup: the row reads as stopped.
    expect(ambienceRow().nativeElement.classList).toContain('stopped');

    press('Play');
    expect(ambienceRow().nativeElement.classList).not.toContain('stopped');

    press('Stop');
    expect(ambienceRow().nativeElement.classList).toContain('stopped');
  });

  it("shows the Sound's own name and who recorded it, and the same nothing-held text the Applet shows", () => {
    expect(name()).toBe('Nothing playing');
    // Nothing held, nothing to credit.
    expect(credit()).toBeNull();

    press('Unmute');
    expect(name()).toBe(ambience.state().sound?.name);
    expect(name()).not.toBe('Nothing playing');
    expect(credit()).toBe(`- ${ambience.state().sound?.creator}`);
  });

  it('keeps the playback toggle, Shuffle and Volume working against the published state, the toggle holding the Sound and naming the action it performs', () => {
    press('Shuffle');
    const held = ambience.state().sound!;
    expect(held).not.toBeNull();
    FakeAudio.last.currentTime = 42;
    // Running, so the one control offers the action that stops it.
    expect(reading('Stop')).toBeTruthy();

    press('Stop');
    expect(ambience.state()).toMatchObject({ sound: held, playing: false });
    // Stopped, so the same row now offers the action that starts it.
    expect(reading('Play')).toBeTruthy();

    press('Play');
    expect(ambience.state()).toMatchObject({ sound: held, playing: true });
    expect(FakeAudio.last.currentTime).toBe(0);
    expect(reading('Stop')).toBeTruthy();

    // Point the draw at a different Sound, so the assertion below fails for the
    // right reason instead of once in thirty runs.
    const elsewhere = ambienceSounds.filter(
      (sound) => sound.path !== held.path,
    );
    vi.spyOn(Math, 'random').mockReturnValue(
      (ambienceSounds.indexOf(elsewhere[0]) + 0.5) / ambienceSounds.length,
    );

    press('Shuffle');
    expect(ambience.state().sound).toEqual(elsewhere[0]);
    expect(ambience.state().sound).not.toEqual(held);

    vi.restoreAllMocks();
  });

  it('forwards Edit submenu playback controls to WinampService', () => {
    const editSubmenu = fixture.debugElement.query(
      By.css('ul[data-submenu="edit"]'),
    )!;
    const editItems = editSubmenu.queryAll(By.css('button[role="menuitem"]'));

    const clickEdit = (label: string) => {
      const item = editItems.find(
        (candidate) => candidate.nativeElement.textContent.trim() === label,
      );
      if (!item) {
        throw new Error(`the Edit menu shows no item reading "${label}"`);
      }
      item.triggerEventHandler('click', {});
      fixture.detectChanges();
    };

    clickEdit('Play');
    expect(winamp.play).toHaveBeenCalledTimes(1);

    clickEdit('Pause');
    expect(winamp.pause).toHaveBeenCalledTimes(1);

    clickEdit('Previous');
    expect(winamp.prev).toHaveBeenCalledTimes(1);

    clickEdit('Stop');
    expect(winamp.stop).toHaveBeenCalledTimes(1);

    clickEdit('Next');
    expect(winamp.next).toHaveBeenCalledTimes(1);
  });

  it('decodes HTML entities in the Now Playing readout', () => {
    nowPlaying$.next({
      artist: 'Simon &amp; Garfunkel',
      title: 'Rock &apos;n&apos; Roll &mdash; Live',
    });
    fixture.detectChanges();

    expect(bar()).toBe("Simon & Garfunkel - Rock 'n' Roll — Live");
  });
});

describe('MenuComponent Pop-ups', () => {
  let fixture: ComponentFixture<MenuComponent>;
  let open: Mock;

  const click = (label: string) => {
    const item = fixture.debugElement
      .queryAll(By.css('button[role="menuitem"]'))
      .find(
        (candidate) => candidate.nativeElement.textContent.trim() === label,
      );
    if (!item) throw new Error(`the Menu shows no item reading "${label}"`);
    item.triggerEventHandler('click', {});
    fixture.detectChanges();
  };

  beforeEach(() => {
    FakeAudio.install();
    open = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        { provide: PopUpService, useValue: { open } },
        {
          provide: WinampService,
          useValue: {
            play: vi.fn(),
            pause: vi.fn(),
            prev: vi.fn(),
            stop: vi.fn(),
            next: vi.fn(),
            playbackState$: new Subject<PlaybackState>(),
          },
        },
        {
          provide: NowPlayingService,
          useValue: { nowPlaying$: new Subject() },
        },
        AmbienceService,
      ],
    });

    fixture = TestBed.createComponent(MenuComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    FakeAudio.restore();
  });

  it('opens each Pop-up by Feature alone, handing the host no display content', () => {
    click('About');
    click('Latest');

    expect(open.mock.calls).toEqual([
      [FeatureId.About],
      [FeatureId.Announcements],
    ]);
  });
});

describe('DecodeHtmlString', () => {
  const pipe = new DecodeHtmlString();

  it('decodes named and numeric HTML entities', () => {
    expect(
      pipe.transform(
        'Tom &amp; Jerry &lt;3&gt; &quot;Live&#39;s&quot; &#8212;',
      ),
    ).toBe('Tom & Jerry <3> "Live\'s" —');
  });

  it('returns plain text unchanged', () => {
    expect(pipe.transform('soma fm - Groove Salad')).toBe(
      'soma fm - Groove Salad',
    );
  });

  it('returns an empty string for an empty input', () => {
    expect(pipe.transform('')).toBe('');
  });
});

describe('MenuComponent ARIA roles and keyboard navigation', () => {
  let fixture: ComponentFixture<MenuComponent>;
  let popUpOpen: Mock;
  let winamp: {
    play: Mock;
    pause: Mock;
    prev: Mock;
    stop: Mock;
    next: Mock;
    playbackState$: Subject<PlaybackState>;
  };
  let ambience: AmbienceService;

  const host = (): HTMLElement => fixture.nativeElement as HTMLElement;

  const topTriggers = (): HTMLButtonElement[] =>
    Array.from(
      host().querySelectorAll<HTMLButtonElement>('[data-top-trigger]'),
    );

  const pressKey = (el: HTMLElement, key: string) => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    fixture.detectChanges();
  };

  beforeEach(() => {
    FakeAudio.install();
    popUpOpen = vi.fn();
    winamp = {
      play: vi.fn(),
      pause: vi.fn(),
      prev: vi.fn(),
      stop: vi.fn(),
      next: vi.fn(),
      playbackState$: new Subject<PlaybackState>(),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: PopUpService, useValue: { open: popUpOpen } },
        { provide: WinampService, useValue: winamp },
        {
          provide: NowPlayingService,
          useValue: { nowPlaying$: new Subject() },
        },
        AmbienceService,
      ],
    });

    fixture = TestBed.createComponent(MenuComponent);
    fixture.detectChanges();
    ambience = TestBed.inject(AmbienceService);
  });

  afterEach(() => {
    FakeAudio.restore();
  });

  it('uses valid WAI-ARIA menubar, menu, menuitem, none, and separator roles with zero legacy hyphenated roles', () => {
    expect(host().querySelectorAll('[role="menu-bar"]')).toHaveLength(0);
    expect(host().querySelectorAll('[role="menu-item"]')).toHaveLength(0);

    const menubar = host().querySelector('ul[role="menubar"]');
    expect(menubar).toBeTruthy();
    expect(menubar?.getAttribute('aria-label')).toBeTruthy();

    const submenus = host().querySelectorAll('ul[role="menu"]');
    expect(submenus).toHaveLength(4);

    // Every submenu trigger exposes aria-haspopup="menu" and aria-expanded="false" initially
    const triggers = topTriggers();
    expect(triggers.map((t) => t.textContent?.trim())).toEqual([
      'About',
      'Latest',
      'Edit',
      'View',
      'Contact',
      'Ambience',
    ]);
    for (const trigger of triggers.slice(2)) {
      expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
    }

    // Dividers use role="separator"
    const separators = host().querySelectorAll('[role="separator"]');
    expect(separators.length).toBeGreaterThanOrEqual(3);

    // #scroll-container is a non-focusable status readout outside the menubar
    const scrollContainer = host().querySelector('#scroll-container');
    expect(scrollContainer).toBeTruthy();
    expect(scrollContainer?.hasAttribute('tabindex')).toBe(false);
    expect(scrollContainer?.getAttribute('role')).not.toBe('menu-item');
    expect(menubar?.contains(scrollContainer)).toBe(false);
  });

  it('renders all 5 Edit actions and all 5 Ambience actions as native buttons, and View/Contact links as anchors', () => {
    const editButtons = Array.from(
      host().querySelectorAll<HTMLButtonElement>(
        '[data-submenu="edit"] button[type="button"][role="menuitem"]',
      ),
    );
    expect(editButtons.map((b) => b.textContent?.trim())).toEqual([
      'Play',
      'Pause',
      'Previous',
      'Stop',
      'Next',
    ]);

    const ambienceButtons = Array.from(
      host().querySelectorAll<HTMLButtonElement>(
        '[data-submenu="ambience"] button[type="button"][role="menuitem"]',
      ),
    );
    expect(ambienceButtons.map((b) => b.textContent?.trim())).toEqual([
      'Unmute',
      'Play',
      'Shuffle',
      'Volume +',
      'Volume -',
    ]);

    const viewLinks = Array.from(
      host().querySelectorAll<HTMLAnchorElement>(
        '[data-submenu="view"] a[href][role="menuitem"]',
      ),
    );
    expect(viewLinks).toHaveLength(4);

    const contactLinks = Array.from(
      host().querySelectorAll<HTMLAnchorElement>(
        '[data-submenu="contact"] a[href][role="menuitem"]',
      ),
    );
    expect(contactLinks).toHaveLength(2);
  });

  it('opens About and Latest pop-ups with Enter and Space', () => {
    const [about, latest] = topTriggers();

    pressKey(about, 'Enter');
    pressKey(latest, ' ');

    expect(popUpOpen.mock.calls).toEqual([
      [FeatureId.About],
      [FeatureId.Announcements],
    ]);
  });

  it('supports roving tabindex, ArrowLeft/ArrowRight, and Home/End across top-level triggers', () => {
    const triggers = topTriggers();
    expect(triggers[0].getAttribute('tabindex')).toBe('0');
    expect(
      triggers.slice(1).every((t) => t.getAttribute('tabindex') === '-1'),
    ).toBe(true);

    triggers[0].focus();
    pressKey(triggers[0], 'ArrowRight');
    expect(document.activeElement).toBe(triggers[1]);
    expect(triggers[1].getAttribute('tabindex')).toBe('0');
    expect(triggers[0].getAttribute('tabindex')).toBe('-1');

    pressKey(triggers[1], 'End');
    expect(document.activeElement).toBe(triggers[5]);
    expect(triggers[5].getAttribute('tabindex')).toBe('0');

    pressKey(triggers[5], 'ArrowRight');
    expect(document.activeElement).toBe(triggers[0]);

    pressKey(triggers[0], 'ArrowLeft');
    expect(document.activeElement).toBe(triggers[5]);

    pressKey(triggers[5], 'Home');
    expect(document.activeElement).toBe(triggers[0]);
  });

  it('opens submenus with Enter, Space, and ArrowDown, navigates with ArrowUp/ArrowDown, and dismisses with Escape returning focus', () => {
    const triggers = topTriggers();
    const editTrigger = triggers[2];
    const editMenu = host().querySelector<HTMLElement>(
      '[data-submenu="edit"]',
    )!;
    const editItems = Array.from(
      editMenu.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'),
    );

    editTrigger.focus();
    pressKey(editTrigger, 'ArrowDown');
    expect(editTrigger.getAttribute('aria-expanded')).toBe('true');
    expect(editMenu.classList).toContain('open');
    expect(document.activeElement).toBe(editItems[0]);

    // Navigate down and wrap around
    pressKey(editItems[0], 'ArrowDown');
    expect(document.activeElement).toBe(editItems[1]);

    pressKey(editItems[1], 'End');
    expect(document.activeElement).toBe(editItems[4]);

    pressKey(editItems[4], 'ArrowDown');
    expect(document.activeElement).toBe(editItems[0]);

    pressKey(editItems[0], 'ArrowUp');
    expect(document.activeElement).toBe(editItems[4]);

    // Escape closes submenu and restores focus to Edit trigger
    pressKey(editItems[4], 'Escape');
    expect(editTrigger.getAttribute('aria-expanded')).toBe('false');
    expect(editMenu.classList).not.toContain('open');
    expect(document.activeElement).toBe(editTrigger);

    // Space also opens submenu
    pressKey(editTrigger, ' ');
    expect(editTrigger.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(editItems[0]);

    // Enter on Edit trigger re-opens after Escape
    pressKey(editItems[0], 'Escape');
    pressKey(editTrigger, 'Enter');
    expect(editTrigger.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(editItems[0]);
  });

  it('triggers all 5 Edit actions and all 5 Ambience actions via Enter and Space', () => {
    const editButtons = Array.from(
      host().querySelectorAll<HTMLButtonElement>(
        '[data-submenu="edit"] button[role="menuitem"]',
      ),
    );
    pressKey(editButtons[0], 'Enter');
    pressKey(editButtons[1], ' ');
    pressKey(editButtons[2], 'Enter');
    pressKey(editButtons[3], ' ');
    pressKey(editButtons[4], 'Enter');

    expect(winamp.play).toHaveBeenCalledTimes(1);
    expect(winamp.pause).toHaveBeenCalledTimes(1);
    expect(winamp.prev).toHaveBeenCalledTimes(1);
    expect(winamp.stop).toHaveBeenCalledTimes(1);
    expect(winamp.next).toHaveBeenCalledTimes(1);

    const ambienceTrigger = topTriggers()[5];
    pressKey(ambienceTrigger, 'Enter');
    const ambienceButtons = Array.from(
      host().querySelectorAll<HTMLButtonElement>(
        '[data-submenu="ambience"] button[role="menuitem"]',
      ),
    );
    // First focusable item skips the aria-disabled Volume readout
    expect(document.activeElement).toBe(ambienceButtons[0]);

    // Volume + (Enter) and Volume - (Space)
    expect(ambience.state().volume).toBe(0.5);
    pressKey(ambienceButtons[3], 'Enter');
    expect(ambience.state().volume).toBeCloseTo(0.6);
    pressKey(ambienceButtons[4], ' ');
    expect(ambience.state().volume).toBeCloseTo(0.5);

    // Unmute (Enter), Stop/Play (Space), Shuffle (Enter)
    pressKey(ambienceButtons[0], 'Enter');
    expect(ambience.state().muted).toBe(false);
    expect(ambience.state().playing).toBe(true);

    pressKey(ambienceButtons[1], ' ');
    expect(ambience.state().playing).toBe(false);

    pressKey(ambienceButtons[2], 'Enter');
    expect(ambience.state().playing).toBe(true);
  });
});
