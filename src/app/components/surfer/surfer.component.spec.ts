import { TestBed, ComponentFixture } from '@angular/core/testing';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { type Observable, firstValueFrom } from 'rxjs';

import { SurferComponent, type VideoData } from './surfer.component';
import { flushOneVideo, SEARCH_URL } from '../../../testing/archive-http';
import { CHANNELS } from '../../services/archive/channels';
import { drainMicrotasks, withFakeTimers } from '../../../testing/flush';

describe('SurferComponent', () => {
  let component: SurferComponent;
  let fixture: ComponentFixture<SurferComponent>;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [SurferComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(SurferComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  const autoToggle = () =>
    fixture.nativeElement.querySelector(
      'button.auto-surf-toggle',
    ) as HTMLButtonElement | null;
  const autoInterval = () =>
    fixture.nativeElement.querySelector(
      'select.auto-surf-interval',
    ) as HTMLSelectElement | null;
  const surfButton = () =>
    fixture.nativeElement.querySelector(
      '#surf-button-container button',
    ) as HTMLButtonElement;

  it('keeps auto controls visible but disabled while loading, then enables them with defaults after a video loads', async () => {
    fixture.detectChanges();

    expect(autoToggle()).not.toBeNull();
    expect(autoInterval()).not.toBeNull();
    expect(surfButton().disabled).toBe(true);
    expect(autoToggle()!.disabled).toBe(true);
    expect(autoInterval()!.disabled).toBe(true);
    expect(autoToggle()!.getAttribute('aria-pressed')).toBe('false');
    expect(autoInterval()!.value).toBe('5');
    expect(
      [...autoInterval()!.options].map((o) => o.textContent?.trim()),
    ).toEqual(['1 min', '5 min', '10 min', '15 min', '30 min']);

    flushOneVideo(httpMock);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(surfButton().disabled).toBe(false);
    expect(autoToggle()!.disabled).toBe(false);
    expect(autoInterval()!.disabled).toBe(false);
  });

  it('turns auto surf on without an immediate surf and advances after the selected interval', async () => {
    fixture.detectChanges();
    flushOneVideo(httpMock);
    await fixture.whenStable();
    fixture.detectChanges();

    await withFakeTimers(async () => {
      autoToggle()!.click();
      fixture.detectChanges();
      expect(autoToggle()!.getAttribute('aria-pressed')).toBe('true');
      expect(component.currentChannel().name).toBe('Somewhat Commercial');

      vi.advanceTimersByTime(5 * 60_000 - 1);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      vi.advanceTimersByTime(1);
      fixture.detectChanges();
      await drainMicrotasks();
      flushOneVideo(httpMock);
      await drainMicrotasks();
      fixture.detectChanges();

      expect(component.currentChannel().name).toBe('VHS Vault');
      expect(autoToggle()!.getAttribute('aria-pressed')).toBe('true');
      expect(autoToggle()!.disabled).toBe(false);
      expect(autoInterval()!.disabled).toBe(false);
    });
  });

  it('restarts the countdown when the interval changes while auto surf is on', async () => {
    fixture.detectChanges();
    flushOneVideo(httpMock);
    await fixture.whenStable();
    fixture.detectChanges();

    await withFakeTimers(async () => {
      autoToggle()!.click();
      fixture.detectChanges();
      vi.advanceTimersByTime(4 * 60_000);

      const select = autoInterval()!;
      select.value = '15';
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();

      vi.advanceTimersByTime(10 * 60_000);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      vi.advanceTimersByTime(5 * 60_000);
      fixture.detectChanges();
      await drainMicrotasks();
      flushOneVideo(httpMock);
      await drainMicrotasks();
      fixture.detectChanges();

      expect(component.currentChannel().name).toBe('VHS Vault');
    });
  });

  it('resets the countdown on manual Surf! and stops auto surf when toggled off', async () => {
    fixture.detectChanges();
    flushOneVideo(httpMock);
    await fixture.whenStable();
    fixture.detectChanges();

    await withFakeTimers(async () => {
      autoToggle()!.click();
      fixture.detectChanges();
      vi.advanceTimersByTime(4 * 60_000);

      surfButton().click();
      fixture.detectChanges();
      await drainMicrotasks();
      flushOneVideo(httpMock);
      await drainMicrotasks();
      fixture.detectChanges();
      expect(component.currentChannel().name).toBe('VHS Vault');

      vi.advanceTimersByTime(4 * 60_000);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      vi.advanceTimersByTime(1 * 60_000);
      fixture.detectChanges();
      await drainMicrotasks();
      flushOneVideo(httpMock);
      await drainMicrotasks();
      fixture.detectChanges();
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
    fixture.detectChanges();
    flushOneVideo(httpMock);
    await fixture.whenStable();
    fixture.detectChanges();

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

  it('clears a pending auto surf when the Visualizer is destroyed', async () => {
    fixture.detectChanges();
    flushOneVideo(httpMock);
    await fixture.whenStable();
    fixture.detectChanges();

    await withFakeTimers(async () => {
      autoToggle()!.click();
      fixture.detectChanges();
      fixture.destroy();

      vi.advanceTimersByTime(30 * 60_000);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);
    });
  });

  it('uses an interval chosen before auto surf is turned on', async () => {
    fixture.detectChanges();
    flushOneVideo(httpMock);
    await fixture.whenStable();
    fixture.detectChanges();

    await withFakeTimers(async () => {
      const select = autoInterval()!;
      select.value = '1';
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();

      autoToggle()!.click();
      fixture.detectChanges();
      vi.advanceTimersByTime(60_000 - 1);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      vi.advanceTimersByTime(1);
      fixture.detectChanges();
      await drainMicrotasks();
      flushOneVideo(httpMock);
      await drainMicrotasks();
      fixture.detectChanges();
      expect(component.currentChannel().name).toBe('VHS Vault');
    });
  });

  it('walks the Surfer cycle in list order, wraps, and shows the held Channel name', async () => {
    // The template's async pipe sits inside the marquee's ng-template, which
    // jsdom never renders — subscribe to the stream the way the template does.
    const settle = (video$: Observable<VideoData> | null) =>
      video$ ? firstValueFrom(video$) : Promise.resolve(null);

    component.ngOnInit();
    const playing = settle(component.video$());
    flushOneVideo(httpMock);
    await playing;

    const names = [component.currentChannel().name];
    for (let step = 0; step < 5; step++) {
      component.changeChannel();
      const next = settle(component.video$());
      flushOneVideo(httpMock);
      await next;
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
    expect(component.getTooltip('T', 'U')).toBe(
      'Now Playing: T by U on the Somewhat Commercial channel.',
    );
  });

  it('renders its pane through the one shared CRT wrapper, around the video', async () => {
    fixture.detectChanges(); // ngOnInit issues the first fetch; the pane loads
    const loading = fixture.nativeElement.querySelector('[appcrt]');
    expect(loading).not.toBeNull();
    expect(loading.parentElement.id).toBe('video-container');
    expect(loading.querySelector('img')).not.toBeNull();

    flushOneVideo(httpMock);
    await fixture.whenStable();
    fixture.detectChanges();

    const wrapper = fixture.nativeElement.querySelector('[appcrt]');
    expect(wrapper).not.toBeNull();
    expect(wrapper.querySelector('video')).not.toBeNull();
  });
});
