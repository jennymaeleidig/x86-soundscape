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

    service.open(options);
    appRef.tick();

    vi.spyOn(desktop, 'getBoundingClientRect').mockReturnValue(
      rect(10, 20, 1000, 800),
    );
    vi.spyOn(frame(), 'getBoundingClientRect').mockReturnValue(
      rect(60, 70, 300, 200),
    );
    callback?.([], {} as ResizeObserver);

    expect(service.listWindows()).toEqual([
      {
        id: 'about',
        active: true,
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
