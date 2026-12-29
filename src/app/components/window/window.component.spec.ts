import { Component, ChangeDetectionStrategy } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { WindowComponent } from './window.component';
import { type WindowBounds } from '../../services/window/window.bounds';

@Component({
  selector: 'app-window-stub',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: 'stub content',
})
class WindowStubContent {}

describe('WindowComponent', () => {
  let fixture: ComponentFixture<WindowComponent>;
  let desktop: HTMLElement | null = null;

  /** Renders the Window with everything handed in, the way a host hands it in. */
  const show = (
    title: string,
    shape: 'text' | 'embed',
    height?: string,
    isActive = false,
    bounds?: WindowBounds,
  ) => {
    fixture.componentRef.setInput('title', title);
    fixture.componentRef.setInput('shape', shape);
    fixture.componentRef.setInput('height', height);
    fixture.componentRef.setInput('content', WindowStubContent);
    fixture.componentRef.setInput('isActive', isActive);
    fixture.componentRef.setInput('bounds', bounds);
    fixture.detectChanges();
  };

  const frame = () => fixture.debugElement.query(By.css('.window'));
  const pane = () => fixture.debugElement.query(By.css('.window-pane'));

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

  /** Puts the Window inside a Desktop bounds box so measurement is desktop-relative. */
  const inDesktop = () => {
    desktop = document.createElement('div');
    desktop.className = 'desktop-bounds';
    document.body.append(desktop);
    desktop.append(fixture.nativeElement);
    vi.spyOn(desktop, 'getBoundingClientRect').mockReturnValue(
      rect(10, 20, 1000, 800),
    );
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [WindowComponent] });
    fixture = TestBed.createComponent(WindowComponent);
  });

  afterEach(() => {
    desktop?.remove();
    desktop = null;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('prints exactly the title it was given, and renders the component it was handed once', () => {
    show('Weather', 'embed');

    expect(
      fixture.debugElement.query(By.css('.title')).nativeElement.textContent,
    ).toBe('Weather');
    expect(pane().nativeElement.textContent).toContain('stub content');
  });

  it('builds the text frame as a fractional-height, resizable pane with padding', () => {
    show('About', 'text', '50%');

    expect(frame().nativeElement.classList).toContain('w-[min(25%,90vw)]');
    expect(frame().nativeElement.classList).toContain('resize');
    expect(frame().nativeElement.style.height).toBe('50%');
    expect(pane().nativeElement.classList).not.toContain('!p-px');
  });

  it('builds the embed frame as auto-sized, capped at the viewport width, bleeding to the edge', () => {
    show('Weather', 'embed');

    expect(frame().nativeElement.classList).toContain('max-w-[90vw]');
    expect(frame().nativeElement.classList).not.toContain('resize');
    expect(frame().nativeElement.style.height).toBe('');
    expect(pane().nativeElement.classList).toContain('!p-px');
  });

  it('applies only the explicit bounds as inline pixels, leaving defaults for the rest', () => {
    show('About', 'text', '50%', false, { x: 12, w: 320 });

    const styles = frame().nativeElement.style;
    expect(styles.left).toBe('12px');
    expect(styles.width).toBe('320px');
    expect(styles.top).toBe('');
    expect(styles.height).toBe('50%');

    show('About', 'text', '50%', false, { y: 34, h: 240 });
    expect(styles.left).toBe('');
    expect(styles.top).toBe('34px');
    expect(styles.width).toBe('');
    expect(styles.height).toBe('240px');
  });

  it('releases the library min-width only for explicit widths and keeps fractional pixels', () => {
    show('About', 'text', '50%', false, { w: 300 });
    const styles = frame().nativeElement.style;
    expect(styles.width).toBe('300px');
    expect(frame().nativeElement.classList).toContain('explicit-width');

    show('About', 'text', '50%', false, { w: 300.5 });
    expect(styles.width).toBe('300.5px');
    expect(frame().nativeElement.classList).toContain('explicit-width');

    show('About', 'text', '50%', false, { h: 200 });
    expect(styles.width).toBe('');
    expect(frame().nativeElement.classList).not.toContain('explicit-width');
  });

  it('keeps a manually resized size through later change detection', () => {
    show('About', 'text', '50%');
    const styles = frame().nativeElement.style;
    styles.width = '420px';
    styles.height = '310px';

    show('About', 'text', '50%', true);

    expect(styles.width).toBe('420px');
    expect(styles.height).toBe('310px');
  });

  it('reports measured geometry from the ResizeObserver and disconnects on destroy', () => {
    const observed: Element[] = [];
    let callback: ResizeObserverCallback | undefined;
    let disconnected = false;
    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        callback = cb;
      }
      observe(element: Element) {
        observed.push(element);
      }
      unobserve() {}
      disconnect() {
        disconnected = true;
      }
    }
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);

    show('About', 'text', '50%');
    const measured: WindowBounds[] = [];
    fixture.componentInstance.onBoundsMeasured.subscribe((bounds) =>
      measured.push(bounds),
    );

    const frameElement = frame().nativeElement as HTMLElement;
    inDesktop();
    vi.spyOn(frameElement, 'getBoundingClientRect').mockReturnValue(
      rect(60, 70, 300, 200),
    );
    callback?.([], {} as ResizeObserver);

    expect(observed).toContain(frameElement);
    expect(measured.at(-1)).toEqual({ x: 50, y: 50, w: 300, h: 200 });

    fixture.destroy();
    expect(disconnected).toBe(true);
  });

  it('emits the desktop-relative drag-end position and resets the free-drag transform', () => {
    show('About', 'text', '50%');
    inDesktop();
    const frameElement = frame().nativeElement as HTMLElement;
    vi.spyOn(frameElement, 'getBoundingClientRect').mockReturnValue(
      rect(70, 100, 300, 200),
    );
    const positions: { x: number; y: number }[] = [];
    fixture.componentInstance.onDragEnd.subscribe((position) =>
      positions.push(position),
    );
    const reset = vi.fn();

    frame().triggerEventHandler('cdkDragEnded', { source: { reset } });

    expect(positions).toEqual([{ x: 60, y: 80 }]);
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('raises onClose from the close button and onActivate from the title bar', () => {
    show('About', 'text', '50%');
    const closed = vi.fn();
    const activated = vi.fn();
    fixture.componentInstance.onClose.subscribe(closed);
    fixture.componentInstance.onActivate.subscribe(activated);

    fixture.debugElement
      .query(By.css('.close'))
      .triggerEventHandler('click', {});
    fixture.debugElement
      .query(By.css('.title-bar, .inactive-title-bar'))
      .triggerEventHandler('mousedown', {});

    expect(closed).toHaveBeenCalledTimes(1);
    expect(activated).toHaveBeenCalledTimes(1);
  });

  it('hides without unmounting its content and shows the same DOM again', () => {
    show('Visualizer', 'embed');
    const content = pane().nativeElement.firstElementChild;
    expect(frame().nativeElement.classList).not.toContain('is-hidden');

    fixture.componentRef.setInput('visible', false);
    fixture.detectChanges();
    expect(frame().nativeElement.classList).toContain('is-hidden');
    expect(pane().nativeElement.firstElementChild).toBe(content);

    fixture.componentRef.setInput('visible', true);
    fixture.detectChanges();
    expect(frame().nativeElement.classList).not.toContain('is-hidden');
    expect(pane().nativeElement.firstElementChild).toBe(content);
  });

  it('follows isActive in the active class pair', () => {
    show('About', 'text', '50%', false);
    expect(frame().nativeElement.classList).toContain('z-0');
    expect(
      fixture.debugElement.query(By.css('.inactive-title-bar')),
    ).toBeTruthy();

    show('About', 'text', '50%', true);
    expect(frame().nativeElement.classList).toContain('z-5');
    expect(fixture.debugElement.query(By.css('.title-bar'))).toBeTruthy();
  });
});
