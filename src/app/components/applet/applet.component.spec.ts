import type { Mock } from 'vitest';
import { signal, type WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { AppletComponent } from './applet.component';
import { AppletDrag } from './applet-drag';
import {
  FeatureId,
  type Feature,
  type FeatureAppearance,
} from '../../services/feature/feature';

const ICON = 'assets/images/ambience_off.png';
const TOOLTIP = 'Nothing playing';

class FakeAppletDrag implements AppletDrag {
  dragging = false;
  setMoving = vi.fn<(moving: boolean) => void>();

  isDragGesture() {
    return this.dragging;
  }

  beginGesture() {
    this.dragging = false;
  }
}

describe('AppletComponent', () => {
  let fixture: ComponentFixture<AppletComponent>;
  let activate: Mock;
  let drag: FakeAppletDrag;
  let appearance: WritableSignal<FeatureAppearance>;

  const feature = (): Feature => ({
    id: FeatureId.Ambience,
    title: 'Ambience',
    appearance,
    activate,
  });

  const button = () => fixture.debugElement.query(By.css('button'));
  const iconEl = () =>
    button().query(By.css('img')).nativeElement as HTMLImageElement;
  const icon = () => iconEl().src;

  /** The host's own mousedown, which a press inside the applet bubbles into. */
  const press = () => fixture.debugElement.triggerEventHandler('mousedown', {});

  beforeEach(() => {
    activate = vi.fn();
    drag = new FakeAppletDrag();
    appearance = signal<FeatureAppearance>({ icon: ICON, tooltip: TOOLTIP });

    TestBed.configureTestingModule({
      providers: [{ provide: AppletDrag, useValue: drag }],
    });

    fixture = TestBed.createComponent(AppletComponent);
    fixture.componentInstance.feature = feature();
    fixture.detectChanges();
  });

  it('is one button showing the row it was handed, and nothing about the Feature is special-cased', () => {
    expect(fixture.debugElement.queryAll(By.css('button')).length).toBe(1);
    expect(icon()).toContain(ICON);
    expect(button().nativeElement.title).toBe(TOOLTIP);
    expect(fixture.nativeElement.textContent).toContain('Ambience');
  });

  it('exposes an accessible button name, type="button", decorative image alt="", and hides the duplicate visual label', () => {
    const buttonEl = button().nativeElement as HTMLButtonElement;
    const labelEl = fixture.debugElement.query(
      By.css('div.font-geneva-9'),
    ).nativeElement;

    expect(buttonEl.type).toBe('button');
    expect(buttonEl.getAttribute('aria-label')).toBe('Ambience');
    expect(iconEl().getAttribute('alt')).toBe('');
    expect(labelEl.getAttribute('aria-hidden')).toBe('true');
  });

  it('exposes aria-pressed only when appearance specifies pressed and reflects toggle updates', () => {
    const buttonEl = button().nativeElement as HTMLButtonElement;

    expect(buttonEl.getAttribute('aria-pressed')).toBeNull();

    appearance.set({ icon: ICON, tooltip: TOOLTIP, pressed: false });
    fixture.detectChanges();
    expect(buttonEl.getAttribute('aria-pressed')).toBe('false');

    appearance.set({ icon: ICON, tooltip: TOOLTIP, pressed: true });
    fixture.detectChanges();
    expect(buttonEl.getAttribute('aria-pressed')).toBe('true');
  });

  it('activates the Feature exactly once on a double click', () => {
    button().triggerEventHandler('dblclick', {});

    expect(activate).toHaveBeenCalledTimes(1);
  });

  it('activates on Enter and Space even after a prior drag gesture and prevents default on Space', () => {
    drag.dragging = true;
    const enterEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      cancelable: true,
    });
    button().triggerEventHandler('keydown.enter', enterEvent);

    expect(enterEvent.defaultPrevented).toBe(true);
    expect(drag.isDragGesture()).toBe(false);
    expect(activate).toHaveBeenCalledTimes(1);

    drag.dragging = true;
    const spaceEvent = new KeyboardEvent('keydown', {
      key: ' ',
      cancelable: true,
    });
    button().triggerEventHandler('keydown.space', spaceEvent);

    expect(spaceEvent.defaultPrevented).toBe(true);
    expect(drag.isDragGesture()).toBe(false);
    expect(activate).toHaveBeenCalledTimes(2);
  });

  it('ignores held-key repeats on Enter and Space while still preventing default', () => {
    const repeatedEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      repeat: true,
      cancelable: true,
    });
    const repeatedSpace = new KeyboardEvent('keydown', {
      key: ' ',
      repeat: true,
      cancelable: true,
    });

    button().triggerEventHandler('keydown.enter', repeatedEnter);
    button().triggerEventHandler('keydown.space', repeatedSpace);

    expect(repeatedEnter.defaultPrevented).toBe(true);
    expect(repeatedSpace.defaultPrevented).toBe(true);
    expect(activate).not.toHaveBeenCalled();
  });

  it('does not activate on a drag across the Desktop', () => {
    press(); // the gesture starts
    drag.dragging = true; // and the Desktop marks it a drag

    button().triggerEventHandler('dblclick', {});

    expect(activate).not.toHaveBeenCalled();
  });

  it('clears the drag state the moment a new gesture starts, so the next click works', () => {
    press();
    drag.dragging = true;
    button().triggerEventHandler('dblclick', {});

    press();
    button().triggerEventHandler('dblclick', {});

    expect(activate).toHaveBeenCalledTimes(1);
  });

  it('tells the Desktop the applet is moving on press and release', () => {
    button().triggerEventHandler('mousedown', {});
    button().triggerEventHandler('mouseup', {});

    expect(drag.setMoving).toHaveBeenNthCalledWith(1, true);
    expect(drag.setMoving).toHaveBeenNthCalledWith(2, false);
  });

  it('activates the Feature once on touchend when not dragging', () => {
    button().triggerEventHandler('touchend', {});

    expect(activate).toHaveBeenCalledTimes(1);
  });

  it('does not activate on touchend when the gesture was a drag', () => {
    fixture.debugElement.triggerEventHandler('touchstart', {});
    drag.dragging = true;

    button().triggerEventHandler('touchend', {});

    expect(activate).not.toHaveBeenCalled();
  });

  it('clears the drag state on host touchstart, so the next tap activates', () => {
    fixture.debugElement.triggerEventHandler('touchstart', {});
    drag.dragging = true;
    button().triggerEventHandler('touchend', {});

    fixture.debugElement.triggerEventHandler('touchstart', {});
    button().triggerEventHandler('touchend', {});

    expect(activate).toHaveBeenCalledTimes(1);
  });

  it('omits the title attribute when the Feature appearance has an undefined tooltip', () => {
    const noTooltipFixture = TestBed.createComponent(AppletComponent);
    noTooltipFixture.componentInstance.feature = {
      id: FeatureId.About,
      title: 'About',
      appearance: signal({ icon: ICON, tooltip: undefined }),
      activate,
    };
    noTooltipFixture.detectChanges();

    const noTooltipButton = noTooltipFixture.debugElement.query(
      By.css('button'),
    ).nativeElement as HTMLButtonElement;
    expect(noTooltipButton.hasAttribute('title')).toBe(false);
    expect(noTooltipButton.getAttribute('title')).toBeNull();
  });
});
