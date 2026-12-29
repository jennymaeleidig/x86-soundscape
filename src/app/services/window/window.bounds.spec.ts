import {
  Component,
  ChangeDetectionStrategy,
  ApplicationRef,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { WindowService } from './window.service';
import { DesktopBounds } from './desktop-bounds';
import { type Options } from './window.options';
import { FeatureId } from '../feature/feature';

@Component({
  selector: 'app-window-bounds-stub',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: 'stub content',
})
class WindowStubContent {}

describe('Window bounds through the mounted Window', () => {
  let desktop: HTMLDivElement;
  let service: WindowService;
  let appRef: ApplicationRef;

  const options: Options = {
    id: FeatureId.About,
    title: 'About',
    window: { shape: 'text', height: '50%', content: WindowStubContent },
  };

  const rect = (left: number, top: number, width: number, height: number) =>
    ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
      toJSON: () => ({}),
    }) as DOMRect;

  const frame = () => desktop.querySelector('.window') as HTMLElement;

  const stubResizeObserver = () => {
    let callback: ResizeObserverCallback | undefined;
    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        callback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    return () => callback?.([], {} as ResizeObserver);
  };

  beforeEach(() => {
    desktop = document.createElement('div');
    desktop.className = 'desktop-bounds';
    document.body.append(desktop);
    TestBed.configureTestingModule({});
    TestBed.inject(DesktopBounds).element = desktop;
    service = TestBed.inject(WindowService);
    appRef = TestBed.inject(ApplicationRef);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    desktop.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('applies explicit bounds on open and updates them when setBounds changes the bound signal', () => {
    service.open(options, { x: 12, w: 320 });
    appRef.tick();

    expect(frame().style.left).toBe('12px');
    expect(frame().style.width).toBe('320px');
    expect(frame().style.top).toBe('');
    expect(frame().style.height).toBe('50%');

    service.setBounds(FeatureId.About, { x: 40, y: 50 });
    appRef.tick();

    expect(frame().style.left).toBe('40px');
    expect(frame().style.top).toBe('50px');
    expect(frame().style.width).toBe('320px');
  });

  it('feeds measured live geometry into listWindows', () => {
    const observe = stubResizeObserver();

    service.open(options);
    appRef.tick();

    vi.spyOn(desktop, 'getBoundingClientRect').mockReturnValue(
      rect(10, 20, 1000, 800),
    );
    vi.spyOn(frame(), 'getBoundingClientRect').mockReturnValue(
      rect(60, 70, 300, 200),
    );
    observe();

    expect(service.listWindows()).toEqual([
      {
        id: 'about',
        active: true,
        visible: true,
        bounds: { x: 50, y: 50, w: 300, h: 200 },
      },
    ]);

    service.setBounds(FeatureId.About, { w: 420 });
    expect(service.listWindows()[0].bounds).toEqual({
      x: 50,
      y: 50,
      w: 420,
      h: 200,
    });
  });

  it('keeps fractional explicit bounds authoritative when measurement rounds them', () => {
    const observe = stubResizeObserver();

    service.open(options, { x: 12.5, y: 20.25, w: 320.5, h: 240.25 });
    appRef.tick();

    expect(frame().style.left).toBe('12.5px');
    expect(frame().style.top).toBe('20.25px');
    expect(frame().style.width).toBe('320.5px');
    expect(frame().style.height).toBe('240.25px');

    vi.spyOn(desktop, 'getBoundingClientRect').mockReturnValue(
      rect(10, 20, 1000, 800),
    );
    vi.spyOn(frame(), 'getBoundingClientRect').mockReturnValue(
      rect(22.5, 40.25, 321, 240),
    );
    observe();

    expect(service.listWindows()[0].bounds).toEqual({
      x: 12.5,
      y: 20.25,
      w: 320.5,
      h: 240.25,
    });
  });

  it('renders an explicit width below system.css min-width and keeps listWindows authoritative', () => {
    const observe = stubResizeObserver();

    service.open(options, { w: 300, h: 200 });
    appRef.tick();

    expect(frame().style.width).toBe('300px');
    expect(frame().classList).toContain('explicit-width');

    vi.spyOn(desktop, 'getBoundingClientRect').mockReturnValue(
      rect(0, 0, 1000, 500),
    );
    vi.spyOn(frame(), 'getBoundingClientRect').mockReturnValue(
      rect(0, 0, 300, 200),
    );
    observe();

    expect(service.listWindows()[0].bounds).toEqual({
      x: 0,
      y: 0,
      w: 300,
      h: 200,
    });
  });

  it('commits a manual resize beyond the rounding tolerance and keeps it through later change detection', () => {
    const observe = stubResizeObserver();

    service.open(options, { x: 10, y: 20, w: 320, h: 200 });
    appRef.tick();

    vi.spyOn(desktop, 'getBoundingClientRect').mockReturnValue(
      rect(0, 0, 1000, 800),
    );
    vi.spyOn(frame(), 'getBoundingClientRect').mockReturnValue(
      rect(10, 20, 420, 310),
    );
    observe();
    appRef.tick();

    expect(service.listWindows()[0].bounds).toEqual({
      x: 10,
      y: 20,
      w: 420,
      h: 310,
    });
    expect(frame().style.width).toBe('420px');
    expect(frame().style.height).toBe('310px');

    service.setBounds(FeatureId.About, { x: 30 });
    appRef.tick();

    expect(service.listWindows()[0].bounds).toEqual({
      x: 30,
      y: 20,
      w: 420,
      h: 310,
    });
  });

  it('does not seed explicit width or height from the initial automatic measurement', () => {
    const observe = stubResizeObserver();

    service.open(options);
    const frameElement = frame();
    vi.spyOn(desktop, 'getBoundingClientRect').mockReturnValue(
      rect(0, 0, 1000, 800),
    );
    vi.spyOn(frameElement, 'getBoundingClientRect').mockReturnValue(
      rect(50, 60, 300, 200),
    );
    appRef.tick();
    observe();

    expect(frameElement.style.width).toBe('');
    expect(frameElement.style.height).toBe('50%');

    service.setBounds(FeatureId.About, { x: 30 });
    appRef.tick();

    expect(frameElement.style.width).toBe('');
    expect(frameElement.style.height).toBe('50%');
    expect(service.listWindows()[0].bounds).toEqual({
      x: 30,
      y: 60,
      w: 300,
      h: 200,
    });
  });

  it('commits a manual resize of a Window opened without explicit bounds and keeps it through setBounds and drag', () => {
    const observe = stubResizeObserver();

    service.open(options);
    appRef.tick();
    const frameElement = frame();

    vi.spyOn(desktop, 'getBoundingClientRect').mockReturnValue(
      rect(0, 0, 1000, 800),
    );
    const frameRect = vi
      .spyOn(frameElement, 'getBoundingClientRect')
      .mockReturnValue(rect(50, 60, 420, 310));
    observe();
    appRef.tick();

    expect(frameElement.style.width).toBe('420px');
    expect(frameElement.style.height).toBe('310px');

    service.setBounds(FeatureId.About, { x: 30 });
    appRef.tick();

    expect(frameElement.style.left).toBe('30px');
    expect(frameElement.style.width).toBe('420px');
    expect(frameElement.style.height).toBe('310px');
    expect(service.listWindows()[0].bounds).toEqual({
      x: 30,
      y: 60,
      w: 420,
      h: 310,
    });

    const ng = (
      globalThis as unknown as {
        ng?: { getComponent(element: Element): unknown };
      }
    ).ng;
    expect(ng).toBeDefined();
    const component = ng!.getComponent(frameElement.parentElement!) as {
      onDragEnded(event: { source: { reset(): void } }): void;
    };
    frameRect.mockReturnValue(rect(70, 100, 420, 310));
    component.onDragEnded({ source: { reset: vi.fn() } });
    appRef.tick();

    expect(frameElement.style.left).toBe('70px');
    expect(frameElement.style.top).toBe('100px');
    expect(frameElement.style.width).toBe('420px');
    expect(frameElement.style.height).toBe('310px');
    expect(service.listWindows()[0].bounds).toEqual({
      x: 70,
      y: 100,
      w: 420,
      h: 310,
    });
  });

  it('commits a manual drag end into explicit bounds and clears the drag transform', () => {
    service.open(options);
    appRef.tick();

    const frameElement = frame();
    const ng = (
      globalThis as unknown as {
        ng?: { getComponent(element: Element): unknown };
      }
    ).ng;
    expect(ng).toBeDefined();
    const component = ng!.getComponent(frameElement.parentElement!) as {
      onDragEnded(event: { source: { reset(): void } }): void;
    };

    vi.spyOn(desktop, 'getBoundingClientRect').mockReturnValue(
      rect(10, 20, 1000, 800),
    );
    vi.spyOn(frameElement, 'getBoundingClientRect').mockReturnValue(
      rect(70, 100, 300, 200),
    );
    frameElement.style.transform = 'translate3d(20px, 30px, 0)';
    const reset = vi.fn(() => {
      frameElement.style.transform = '';
    });

    component.onDragEnded({ source: { reset } });
    appRef.tick();

    expect(reset).toHaveBeenCalledTimes(1);
    expect(frameElement.style.transform).toBe('');
    expect(frameElement.style.left).toBe('60px');
    expect(frameElement.style.top).toBe('80px');
    expect(service.listWindows()[0].bounds).toMatchObject({ x: 60, y: 80 });
  });
});
