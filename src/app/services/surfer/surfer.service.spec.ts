import { TestBed } from '@angular/core/testing';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';

import { SurferService } from './surfer.service';
import { CHANNELS } from '../archive/channels';
import { FeatureId } from '../feature/feature';
import { MountService } from '../mount/mount';
import { DesktopBounds } from '../window/desktop-bounds';
import { WindowService } from '../window/window.service';
import {
  SEARCH_URL,
  flushCount,
  flushMetadata,
  flushOneVideo,
  flushPage,
} from '../../../testing/archive-http';
import { drainMicrotasks, withFakeTimers } from '../../../testing/flush';

const countRequest = (httpMock: HttpTestingController) =>
  httpMock.expectOne(
    (r) => r.url === SEARCH_URL && r.params.get('rows') === '0',
  );

describe('SurferService', () => {
  let service: SurferService;
  let windows: WindowService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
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
    service = TestBed.inject(SurferService);
    windows = TestBed.inject(WindowService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('starts with synchronous defaults and reading state does not fetch', () => {
    expect(service.currentChannel()).toEqual(CHANNELS[0]);
    expect(service.video()).toBeNull();
    expect(service.videoUrl()).toBeNull();
    expect(service.loading()).toBe(false);
    expect(service.autoSurf()).toBe(false);
    expect(service.intervalMinutes()).toBe(5);
    expect(service.state()).toEqual({
      channel: CHANNELS[0],
      video: null,
      loading: false,
      autoSurf: false,
      intervalMinutes: 5,
    });
    httpMock.expectNone(() => true);
  });

  it('loads lazily on init, exposing loading and then the resolved video and url', async () => {
    service.init();

    expect(service.loading()).toBe(true);
    expect(service.video()).toBeNull();
    expect(service.videoUrl()).toBeNull();

    flushOneVideo(httpMock);
    await drainMicrotasks();

    expect(service.loading()).toBe(false);
    expect(service.video()).toMatchObject({ title: 'No title available' });
    expect(service.videoUrl()).toBe(
      'https://archive.org/download/item-1/a.mp4',
    );
    expect(service.state().video).toBe(service.video());
    expect(service.state().loading).toBe(false);
  });

  it('does not reload when init is called again after the first load', async () => {
    service.init();
    flushOneVideo(httpMock);
    await drainMicrotasks();
    const loaded = service.video();

    service.init();

    httpMock.expectNone((r) => r.url === SEARCH_URL);
    expect(service.video()).toBe(loaded);
  });

  it('retries a transient failure while loading, then exposes the eventual video', async () => {
    service.init();

    countRequest(httpMock).flush(null, {
      status: 500,
      statusText: 'Server Error',
    });
    await drainMicrotasks();
    expect(service.loading()).toBe(true);
    expect(service.video()).toBeNull();

    flushOneVideo(httpMock);
    await drainMicrotasks();

    expect(service.loading()).toBe(false);
    expect(service.videoUrl()).toBe(
      'https://archive.org/download/item-1/a.mp4',
    );
  });

  it('settles back to non-loading with no video after retries are exhausted', async () => {
    service.init();

    for (let attempt = 0; attempt < 6; attempt++) {
      countRequest(httpMock).flush(null, {
        status: 500,
        statusText: 'Server Error',
      });
      await drainMicrotasks();
    }

    expect(service.loading()).toBe(false);
    expect(service.video()).toBeNull();
    expect(service.videoUrl()).toBeNull();
  });

  it('next advances the Channel and replaces the video with a fresh fetch', async () => {
    service.init();
    flushOneVideo(httpMock);
    await drainMicrotasks();

    service.next();

    expect(service.currentChannel()).toEqual(CHANNELS[1]);
    expect(service.loading()).toBe(true);
    expect(service.video()).toBeNull();
    expect(service.videoUrl()).toBeNull();

    flushCount(httpMock, 1);
    flushPage(httpMock, [{ identifier: 'item-2', format: ['h.264'] }]);
    flushMetadata(httpMock, 'item-2', {
      metadata: { title: 'Second Video', uploader: 'Second Uploader' },
      files: [{ name: 'b.mp4', format: 'h.264' }],
    });
    await drainMicrotasks();

    expect(service.loading()).toBe(false);
    expect(service.video()).toMatchObject({
      title: 'Second Video',
      uploader: 'Second Uploader',
    });
    expect(service.videoUrl()).toBe(
      'https://archive.org/download/item-2/b.mp4',
    );
  });

  it('next lazily loads on its first call when init was never called', async () => {
    service.next();

    expect(service.currentChannel()).toEqual(CHANNELS[1]);
    expect(service.loading()).toBe(true);

    flushOneVideo(httpMock);
    await drainMicrotasks();

    expect(service.loading()).toBe(false);
    expect(service.video()).not.toBeNull();
  });

  it('cancels a pending fetch when next starts the next one', async () => {
    service.init();
    const first = countRequest(httpMock);

    service.next();

    expect(first.cancelled).toBe(true);
    flushOneVideo(httpMock);
    await drainMicrotasks();
    expect(service.video()).not.toBeNull();
  });

  it('records auto-surf without polling when no viewer is active, then starts when init activates', async () => {
    await withFakeTimers(async () => {
      service.toggleAutoSurf();
      expect(service.state().autoSurf).toBe(true);
      expect(service.autoSurf()).toBe(true);
      expect(service.currentChannel()).toEqual(CHANNELS[0]);

      vi.advanceTimersByTime(10 * 60_000);
      await drainMicrotasks();
      expect(service.currentChannel()).toEqual(CHANNELS[0]);
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      service.init();
      flushOneVideo(httpMock);
      await drainMicrotasks();

      vi.advanceTimersByTime(5 * 60_000 - 1);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      vi.advanceTimersByTime(1);
      expect(service.currentChannel()).toEqual(CHANNELS[1]);
      expect(service.loading()).toBe(true);

      flushOneVideo(httpMock);
      await drainMicrotasks();
      expect(service.video()).not.toBeNull();
    });
  });

  it('stops the auto-surf timer when toggled off', async () => {
    await withFakeTimers(async () => {
      service.init();
      flushOneVideo(httpMock);
      await drainMicrotasks();

      service.toggleAutoSurf();
      service.toggleAutoSurf();

      expect(service.autoSurf()).toBe(false);
      vi.advanceTimersByTime(30 * 60_000);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);
    });
  });

  it('sets auto-surf explicitly on and off without resetting an already-on countdown', async () => {
    await withFakeTimers(async () => {
      service.init();
      flushOneVideo(httpMock);
      await drainMicrotasks();

      service.setAutoSurf(true);
      expect(service.autoSurf()).toBe(true);

      vi.advanceTimersByTime(4 * 60_000);
      service.setAutoSurf(true);
      vi.advanceTimersByTime(1 * 60_000);
      expect(service.currentChannel()).toEqual(CHANNELS[1]);
      flushOneVideo(httpMock);
      await drainMicrotasks();

      service.setAutoSurf(false);
      expect(service.autoSurf()).toBe(false);
      vi.advanceTimersByTime(30 * 60_000);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);
    });
  });

  it('resets the countdown when next is called manually while auto surf is on', async () => {
    await withFakeTimers(async () => {
      service.init();
      flushOneVideo(httpMock);
      await drainMicrotasks();

      service.toggleAutoSurf();
      vi.advanceTimersByTime(4 * 60_000);

      service.next();
      flushOneVideo(httpMock);
      await drainMicrotasks();
      expect(service.currentChannel()).toEqual(CHANNELS[1]);

      vi.advanceTimersByTime(4 * 60_000);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      vi.advanceTimersByTime(1 * 60_000);
      expect(service.currentChannel()).toEqual(CHANNELS[2]);

      flushOneVideo(httpMock);
      await drainMicrotasks();
    });
  });

  it('rejects unsupported intervals with a descriptive RangeError', () => {
    for (const invalid of [0, 2, 7, 60, Number.NaN]) {
      expect(() => service.setInterval(invalid)).toThrow(RangeError);
      expect(() => service.setInterval(invalid)).toThrow(
        `Unsupported auto-surf interval ${String(invalid)}`,
      );
    }
    expect(service.intervalMinutes()).toBe(5);
  });

  it('accepts the supported minute presets and reschedules a running timer', async () => {
    await withFakeTimers(async () => {
      service.init();
      flushOneVideo(httpMock);
      await drainMicrotasks();

      service.setInterval(15);
      expect(service.intervalMinutes()).toBe(15);

      service.toggleAutoSurf();
      vi.advanceTimersByTime(4 * 60_000);
      service.setInterval(1);

      vi.advanceTimersByTime(59_999);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      vi.advanceTimersByTime(1);
      expect(service.currentChannel()).toEqual(CHANNELS[1]);
      flushOneVideo(httpMock);
      await drainMicrotasks();
    });
  });

  it('suspends polling and cancels an in-flight fetch on suspend, then resumes on re-init', async () => {
    await withFakeTimers(async () => {
      service.init();
      service.setInterval(10);
      service.setAutoSurf(true);
      const pending = countRequest(httpMock);

      service.suspend();

      expect(pending.cancelled).toBe(true);
      expect(service.loading()).toBe(false);
      expect(service.video()).toBeNull();
      expect(service.autoSurf()).toBe(true);
      expect(service.intervalMinutes()).toBe(10);

      vi.advanceTimersByTime(30 * 60_000);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      service.init();
      expect(service.loading()).toBe(true);
      flushOneVideo(httpMock);
      await drainMicrotasks();
      expect(service.video()).not.toBeNull();

      vi.advanceTimersByTime(10 * 60_000);
      expect(service.currentChannel()).toEqual(CHANNELS[1]);
      flushOneVideo(httpMock);
      await drainMicrotasks();
    });
  });

  it('suspends and resumes polling and fetches across WindowService hide and show', async () => {
    await withFakeTimers(async () => {
      windows.open({
        id: FeatureId.Visualizer,
        title: 'Visualizer',
        window: { shape: 'embed', content: class {} },
      });
      service.init();
      TestBed.tick();
      service.setAutoSurf(true);
      const initial = countRequest(httpMock);

      windows.hide(FeatureId.Visualizer);
      TestBed.tick();

      expect(service.isActive()).toBe(false);
      expect(initial.cancelled).toBe(true);
      expect(service.loading()).toBe(false);
      expect(service.autoSurf()).toBe(true);

      vi.advanceTimersByTime(30 * 60_000);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);

      windows.show(FeatureId.Visualizer);
      TestBed.tick();

      expect(service.isActive()).toBe(true);
      expect(service.loading()).toBe(true);
      flushOneVideo(httpMock);
      await drainMicrotasks();
      expect(service.video()).not.toBeNull();

      vi.advanceTimersByTime(5 * 60_000);
      expect(service.currentChannel()).toEqual(CHANNELS[1]);
      flushOneVideo(httpMock);
      await drainMicrotasks();
    });
  });

  it('clears its timer and pending fetch when the service is destroyed', async () => {
    await withFakeTimers(async () => {
      service.init();
      expect(service.loading()).toBe(true);
      const request = countRequest(httpMock);
      service.toggleAutoSurf();

      service.ngOnDestroy();

      expect(request.cancelled).toBe(true);
      vi.advanceTimersByTime(30 * 60_000);
      await drainMicrotasks();
      httpMock.expectNone((r) => r.url === SEARCH_URL);
    });
  });
});
