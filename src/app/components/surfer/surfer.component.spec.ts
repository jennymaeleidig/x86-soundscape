import { TestBed, ComponentFixture } from '@angular/core/testing';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';

import { SurferComponent } from './surfer.component';
import { flushOneVideo, SEARCH_URL } from '../../../testing/archive-http';
import { CHANNELS } from '../../services/archive/channels';
import { FeatureId } from '../../services/feature/feature';
import { MountService } from '../../services/mount/mount';
import { SurferService } from '../../services/surfer/surfer.service';
import { DesktopBounds } from '../../services/window/desktop-bounds';
import { WindowService } from '../../services/window/window.service';
import { drainMicrotasks, withFakeTimers } from '../../../testing/flush';

describe('SurferComponent', () => {
  let component: SurferComponent;
  let fixture: ComponentFixture<SurferComponent>;
  let httpMock: HttpTestingController;
  let surfer: SurferService;
  let windows: WindowService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [SurferComponent],
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        {
          provide: MountService,
          useValue: { mount: vi.fn(() => ({ destroy: vi.fn() })) },
        },
        {
          provide: DesktopBounds,
          useValue: { element: document.createElement('div') },
        },
      ],
    });
    fixture = TestBed.createComponent(SurferComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
    surfer = TestBed.inject(SurferService);
    windows = TestBed.inject(WindowService);
  });

  afterEach(() => {
    httpMock.verify();
  });

  const autoToggle = () =>
    fixture.nativeElement.querySelector(
      'button.auto-surf-toggle',
    ) as HTMLButtonElement | null;
  const intervalSelect = () =>
    fixture.nativeElement.querySelector(
      'select.auto-surf-interval',
    ) as HTMLSelectElement | null;
  const surfButton = () =>
    fixture.nativeElement.querySelector(
      '#surf-button-container button',
    ) as HTMLButtonElement;

  const loadInitialVideo = async () => {
    fixture.detectChanges();
    flushOneVideo(httpMock);
    await drainMicrotasks();
    fixture.detectChanges();
  };

  const chooseInterval = (minutes: string) => {
    const select = intervalSelect()!;
    select.value = minutes;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };

  const flushScheduledVideo = async () => {
    fixture.detectChanges();
    await drainMicrotasks();
    flushOneVideo(httpMock);
    await drainMicrotasks();
    fixture.detectChanges();
  };

  it('keeps auto controls visible but disabled while loading, then enables them with defaults after a video loads', async () => {
    fixture.detectChanges();

    expect(autoToggle()).not.toBeNull();
    expect(intervalSelect()).not.toBeNull();
    expect(surfButton().disabled).toBe(true);
    expect(autoToggle()!.disabled).toBe(true);
    expect(intervalSelect()!.disabled).toBe(true);
    expect(autoToggle()!.getAttribute('aria-pressed')).toBe('false');
    expect(intervalSelect()!.value).toBe('5');
    expect(
      [...intervalSelect()!.options].map((o) => o.textContent?.trim()),
    ).toEqual(['1 min', '5 min', '10 min', '15 min', '30 min']);

    flushOneVideo(httpMock);
    await drainMicrotasks();
    fixture.detectChanges();

    expect(surfButton().disabled).toBe(false);
    expect(autoToggle()!.disabled).toBe(false);
    expect(intervalSelect()!.disabled).toBe(false);
  });

  it('turns auto surf on without an immediate surf and advances after the selected interval', async () => {
    await loadInitialVideo();

    await withFakeTimers(async () => {
      autoToggle()!.click();
      fixture.detectChanges();
      expect(autoToggle()!.getAttribute('aria-pressed')).toBe('true');
      expect(component.currentChannel().name).toBe('Somewhat Commercial');

      vi.advanceTimersByTime(5 * 60_000 - 1);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      vi.advanceTimersByTime(1);
      await flushScheduledVideo();

      expect(component.currentChannel().name).toBe('VHS Vault');
      expect(autoToggle()!.getAttribute('aria-pressed')).toBe('true');
      expect(autoToggle()!.disabled).toBe(false);
      expect(intervalSelect()!.disabled).toBe(false);
    });
  });

  it('restarts the countdown when the interval changes while auto surf is on', async () => {
    await loadInitialVideo();

    await withFakeTimers(async () => {
      autoToggle()!.click();
      fixture.detectChanges();
      vi.advanceTimersByTime(4 * 60_000);

      chooseInterval('15');

      vi.advanceTimersByTime(10 * 60_000);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      vi.advanceTimersByTime(5 * 60_000);
      await flushScheduledVideo();

      expect(component.currentChannel().name).toBe('VHS Vault');
    });
  });

  it('resets the countdown on manual Surf! and stops auto surf when toggled off', async () => {
    await loadInitialVideo();

    await withFakeTimers(async () => {
      autoToggle()!.click();
      fixture.detectChanges();
      vi.advanceTimersByTime(4 * 60_000);

      surfButton().click();
      await flushScheduledVideo();
      expect(component.currentChannel().name).toBe('VHS Vault');

      vi.advanceTimersByTime(4 * 60_000);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      vi.advanceTimersByTime(1 * 60_000);
      await flushScheduledVideo();
      expect(component.currentChannel().name).toBe('Anime All Access');

      autoToggle()!.click();
      fixture.detectChanges();
      expect(autoToggle()!.getAttribute('aria-pressed')).toBe('false');

      vi.advanceTimersByTime(30 * 60_000);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);
    });
  });

  it('still advances on the next tick when a video fetch is pending', async () => {
    await loadInitialVideo();

    await withFakeTimers(async () => {
      autoToggle()!.click();
      fixture.detectChanges();

      vi.advanceTimersByTime(5 * 60_000);
      fixture.detectChanges();
      await drainMicrotasks();
      expect(component.currentChannel().name).toBe('VHS Vault');
      expect(autoToggle()!.disabled).toBe(true);

      vi.advanceTimersByTime(5 * 60_000);
      fixture.detectChanges();
      await drainMicrotasks();
      expect(component.currentChannel().name).toBe('Anime All Access');

      const activeCount = httpMock
        .match((r) => r.url === SEARCH_URL && r.params.get('rows') === '0')
        .filter((r) => !r.cancelled);
      expect(activeCount).toHaveLength(1);
      expect(
        CHANNELS[2].collections.some((collection) =>
          activeCount[0].request.params
            .get('q')
            ?.includes(`collection:${collection}`),
        ),
      ).toBe(true);
      fixture.destroy();
    });
  });

  it('suspends auto surf while the Visualizer is closed and preserves auto-surf state for reopen', async () => {
    await loadInitialVideo();

    await withFakeTimers(async () => {
      autoToggle()!.click();
      fixture.detectChanges();
      fixture.destroy();

      vi.advanceTimersByTime(15 * 60_000);
      await drainMicrotasks();
      expect(surfer.currentChannel().name).toBe('Somewhat Commercial');
      expect(surfer.autoSurf()).toBe(true);
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      const reopened = TestBed.createComponent(SurferComponent);
      reopened.detectChanges();
      vi.advanceTimersByTime(5 * 60_000);
      await drainMicrotasks();
      expect(reopened.componentInstance.currentChannel().name).toBe(
        'VHS Vault',
      );
      flushOneVideo(httpMock);
      await drainMicrotasks();
      reopened.destroy();
    });
  });

  it('pauses and resumes video playback and auto-surf across WindowService hide and show', async () => {
    windows.open({
      id: FeatureId.Visualizer,
      title: 'Visualizer',
      window: { shape: 'embed', content: SurferComponent },
    });
    await loadInitialVideo();

    const videoEl = fixture.nativeElement.querySelector(
      'video',
    ) as HTMLVideoElement;
    const pauseSpy = vi
      .spyOn(videoEl, 'pause')
      .mockImplementation(() => undefined);
    const playSpy = vi
      .spyOn(videoEl, 'play')
      .mockImplementation(() => Promise.reject(new Error('autoplay blocked')));

    await withFakeTimers(async () => {
      autoToggle()!.click();
      fixture.detectChanges();

      windows.hide(FeatureId.Visualizer);
      fixture.detectChanges();

      expect(pauseSpy).toHaveBeenCalledTimes(1);
      expect(playSpy).not.toHaveBeenCalled();

      vi.advanceTimersByTime(15 * 60_000);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      windows.show(FeatureId.Visualizer);
      fixture.detectChanges();
      await drainMicrotasks();

      expect(playSpy).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(5 * 60_000);
      await flushScheduledVideo();
      expect(component.currentChannel().name).toBe('VHS Vault');
    });
  });

  it('cancels an in-flight fetch on close and restarts fetching when reopened', async () => {
    fixture.detectChanges();
    const pending = httpMock.expectOne(
      (r) => r.url === SEARCH_URL && r.params.get('rows') === '0',
    );
    expect(surfer.loading()).toBe(true);

    fixture.destroy();

    expect(pending.cancelled).toBe(true);
    expect(surfer.loading()).toBe(false);
    expect(surfer.video()).toBeNull();

    const reopened = TestBed.createComponent(SurferComponent);
    reopened.detectChanges();
    expect(surfer.loading()).toBe(true);

    flushOneVideo(httpMock);
    await drainMicrotasks();
    reopened.detectChanges();

    expect(surfer.loading()).toBe(false);
    expect(reopened.componentInstance.video()).not.toBeNull();
    expect(reopened.nativeElement.querySelector('video')).not.toBeNull();
    reopened.destroy();
  });

  it('uses an interval chosen before auto surf is turned on', async () => {
    await loadInitialVideo();

    await withFakeTimers(async () => {
      chooseInterval('1');

      autoToggle()!.click();
      fixture.detectChanges();
      vi.advanceTimersByTime(60_000 - 1);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      vi.advanceTimersByTime(1);
      await flushScheduledVideo();
      expect(component.currentChannel().name).toBe('VHS Vault');
    });
  });

  it('keeps only one timer across repeated toggles', async () => {
    await loadInitialVideo();

    await withFakeTimers(async () => {
      autoToggle()!.click();
      fixture.detectChanges();
      autoToggle()!.click();
      fixture.detectChanges();
      autoToggle()!.click();
      fixture.detectChanges();

      vi.advanceTimersByTime(5 * 60_000);
      await flushScheduledVideo();
      expect(component.currentChannel().name).toBe('VHS Vault');
    });
  });

  it('preserves Channel, video, auto-surf flag, and interval across Window close and reopen', async () => {
    await loadInitialVideo();

    await withFakeTimers(async () => {
      chooseInterval('15');
      autoToggle()!.click();
      fixture.detectChanges();
      expect(autoToggle()!.getAttribute('aria-pressed')).toBe('true');
      const heldChannel = component.currentChannel();
      const heldVideo = component.video();
      expect(heldVideo).not.toBeNull();

      fixture.destroy();

      const reopened = TestBed.createComponent(SurferComponent);
      const reopenedComponent = reopened.componentInstance;
      reopened.detectChanges();
      await drainMicrotasks();

      httpMock.expectNone((r) => r.url === SEARCH_URL);
      expect(reopenedComponent.currentChannel()).toEqual(heldChannel);
      expect(reopenedComponent.video()).toBe(heldVideo);
      expect(reopenedComponent.autoSurf()).toBe(true);
      expect(reopenedComponent.autoIntervalMinutes()).toBe(15);

      const reopenedToggle = reopened.nativeElement.querySelector(
        'button.auto-surf-toggle',
      ) as HTMLButtonElement;
      const reopenedSelect = reopened.nativeElement.querySelector(
        'select.auto-surf-interval',
      ) as HTMLSelectElement;
      expect(reopenedToggle.getAttribute('aria-pressed')).toBe('true');
      expect(reopenedSelect.value).toBe('15');

      reopened.destroy();
    });
  });

  it('walks the Surfer cycle in list order, wraps, and shows the held Channel name', async () => {
    component.ngOnInit();
    flushOneVideo(httpMock);
    await drainMicrotasks();

    const names = [component.currentChannel().name];
    for (let step = 0; step < 5; step++) {
      component.changeChannel();
      flushOneVideo(httpMock);
      await drainMicrotasks();
      names.push(component.currentChannel().name);
    }

    // One step past Kids Korner wraps back to the head of the list.
    expect(names).toEqual([
      'Somewhat Commercial',
      'VHS Vault',
      'Anime All Access',
      'Gamer Nation',
      'Kids Korner',
      'Somewhat Commercial',
    ]);

    // The tooltip prints the held Channel's name — the literal wording, so a
    // stale label fails this test rather than passing tautologically.
    expect(component.tooltip()).toBe(
      'Now Playing: No title available by Unknown uploader on the Somewhat Commercial channel.',
    );
  });

  it('renders its pane through the one shared CRT wrapper, around the video', async () => {
    fixture.detectChanges(); // ngOnInit issues the first fetch; the pane loads
    const loading = fixture.nativeElement.querySelector('[appcrt]');
    expect(loading).not.toBeNull();
    expect(loading.parentElement.id).toBe('video-container');
    expect(loading.querySelector('img')).not.toBeNull();

    flushOneVideo(httpMock);
    await drainMicrotasks();
    fixture.detectChanges();

    const wrapper = fixture.nativeElement.querySelector('[appcrt]');
    expect(wrapper).not.toBeNull();
    expect(wrapper.querySelector('video')).not.toBeNull();
  });

  it('shows Loading... in #surf-info-container before load, then Now Playing text and title after load', async () => {
    fixture.detectChanges();

    const infoContainer = fixture.nativeElement.querySelector(
      '#surf-info-container',
    ) as HTMLElement;
    expect(infoContainer).not.toBeNull();

    const loadingItems = infoContainer.querySelectorAll('.item');
    expect(loadingItems.length).toBeGreaterThan(0);
    for (const item of loadingItems) {
      expect(item.textContent?.trim()).toBe('Loading...');
      expect(item.getAttribute('title')).toBeNull();
    }

    flushOneVideo(httpMock);
    await drainMicrotasks();
    fixture.detectChanges();

    const expectedTooltip =
      'Now Playing: No title available by Unknown uploader on the Somewhat Commercial channel.';
    const loadedItems = infoContainer.querySelectorAll('.item');
    expect(loadedItems.length).toBeGreaterThan(0);
    for (const item of loadedItems) {
      expect(item.textContent?.replace(/\s+/g, ' ').trim()).toBe(
        expectedTooltip,
      );
      expect(item.getAttribute('title')).toBe(expectedTooltip);
    }

    // Surfing to the next channel returns to Loading... and then updates to the new channel.
    surfButton().click();
    fixture.detectChanges();

    const surfingItems = infoContainer.querySelectorAll('.item');
    expect(surfingItems.length).toBeGreaterThan(0);
    for (const item of surfingItems) {
      expect(item.textContent?.trim()).toBe('Loading...');
      expect(item.getAttribute('title')).toBeNull();
    }

    flushOneVideo(httpMock);
    await drainMicrotasks();
    fixture.detectChanges();

    const nextExpectedTooltip =
      'Now Playing: No title available by Unknown uploader on the VHS Vault channel.';
    const nextLoadedItems = infoContainer.querySelectorAll('.item');
    expect(nextLoadedItems.length).toBeGreaterThan(0);
    for (const item of nextLoadedItems) {
      expect(item.textContent?.replace(/\s+/g, ' ').trim()).toBe(
        nextExpectedTooltip,
      );
      expect(item.getAttribute('title')).toBe(nextExpectedTooltip);
    }
  });
});
