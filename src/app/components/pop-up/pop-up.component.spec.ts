import { Component } from '@angular/core';
import { InteractivityChecker } from '@angular/cdk/a11y';
import { TestBed } from '@angular/core/testing';

import { PopUpComponent } from './pop-up.component';

@Component({
  selector: 'app-test-plain-content',
  standalone: true,
  template: '<p>Plain content</p>',
})
class PlainContentComponent {}

@Component({
  selector: 'app-test-interactive-content',
  standalone: true,
  template: '<button type="button" id="inner-action">Inner Action</button>',
})
class InteractiveContentComponent {}

describe('PopUpComponent', () => {
  beforeEach(() => {
    // jsdom has no layout geometry (offsetWidth/offsetHeight/getClientRects are 0),
    // which causes CDK's InteractivityChecker.isVisible() to return false.
    vi.spyOn(InteractivityChecker.prototype, 'isVisible').mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const mountPopUp = async (
    title = 'About',
    content: typeof PlainContentComponent | typeof InteractiveContentComponent = PlainContentComponent,
  ) => {
    const fixture = TestBed.createComponent(PopUpComponent);
    fixture.componentRef.setInput('title', title);
    fixture.componentRef.setInput('content', content);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  };

  it('exposes role="dialog", aria-modal="true", and aria-labelledby linked to the heading', async () => {
    const fixture = await mountPopUp('About');
    const host: HTMLElement = fixture.nativeElement;

    const dialog = host.querySelector('[role="dialog"]');
    const heading = host.querySelector('h1');

    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(heading?.id).toBeTruthy();
    expect(dialog?.getAttribute('aria-labelledby')).toBe(heading?.id);
    expect(heading?.textContent?.trim()).toBe('About');

    fixture.destroy();
  });

  it('assigns unique heading IDs to distinct instances', async () => {
    const first = await mountPopUp('About');
    const second = await mountPopUp('Latest');

    const firstId = first.nativeElement.querySelector('h1')?.id;
    const secondId = second.nativeElement.querySelector('h1')?.id;

    expect(firstId).toBeTruthy();
    expect(secondId).toBeTruthy();
    expect(firstId).not.toBe(secondId);

    first.destroy();
    second.destroy();
  });

  it('moves focus inside the dialog automatically on mount', async () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'Trigger';
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const fixture = await mountPopUp('About');
    const host: HTMLElement = fixture.nativeElement;
    const okButton = host.querySelector('button');

    expect(host.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(okButton);

    fixture.destroy();
    trigger.remove();
  });

  it('wraps focus inside the dialog when Tab or Shift+Tab reaches the focus trap anchors', async () => {
    const fixture = await mountPopUp('Interactive', InteractiveContentComponent);
    const host: HTMLElement = fixture.nativeElement;

    const innerButton = host.querySelector<HTMLButtonElement>('#inner-action');
    const okButton = Array.from(host.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === 'OK',
    );
    const anchors = host.querySelectorAll<HTMLElement>('.cdk-focus-trap-anchor');

    expect(innerButton).not.toBeNull();
    expect(okButton).toBeDefined();
    expect(anchors.length).toBe(2);

    const [startAnchor, endAnchor] = Array.from(anchors);

    // Tabbing past the last element lands on the end anchor -> wraps to first focusable control.
    endAnchor.focus();
    expect(document.activeElement).toBe(innerButton);

    // Shift+Tabbing before the first element lands on the start anchor -> wraps to last focusable control.
    startAnchor.focus();
    expect(document.activeElement).toBe(okButton);

    fixture.destroy();
  });

  it('emits onClose from the OK button, backdrop click, and Escape key', async () => {
    const fixture = await mountPopUp('About');
    const onClose = vi.fn();
    fixture.componentInstance.onClose.subscribe(onClose);

    const host: HTMLElement = fixture.nativeElement;
    const okButton = host.querySelector('button');
    okButton?.click();
    expect(onClose).toHaveBeenCalledTimes(1);

    host.firstElementChild?.dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );
    expect(onClose).toHaveBeenCalledTimes(2);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(onClose).toHaveBeenCalledTimes(3);

    fixture.destroy();
  });
});
