import { ChangeDetectionStrategy, Component } from '@angular/core';
import { InteractivityChecker } from '@angular/cdk/a11y';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { PopUpComponent } from './pop-up.component';

@Component({
  selector: 'app-pop-up-stub',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: '<p class="stub-body">stub dialog content</p>',
})
class PopUpStubContent {}

@Component({
  selector: 'app-test-interactive-content',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: '<button type="button" id="inner-action">Inner Action</button>',
})
class InteractiveContentComponent {}

describe('PopUpComponent', () => {
  let fixture: ComponentFixture<PopUpComponent>;

  const show = (title = 'Notice') => {
    fixture.componentRef.setInput('title', title);
    fixture.componentRef.setInput('content', PopUpStubContent);
    fixture.detectChanges();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [PopUpComponent] });
    fixture = TestBed.createComponent(PopUpComponent);
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('renders the given title and mounts the content component via NgComponentOutlet', () => {
    show('Welcome');

    expect(
      fixture.debugElement.query(By.css('h1.modal-text')).nativeElement
        .textContent,
    ).toBe('Welcome');
    const stubBodies = fixture.debugElement.queryAll(By.css('.stub-body'));
    expect(stubBodies).toHaveLength(1);
    expect(stubBodies[0].nativeElement.textContent).toBe('stub dialog content');
  });

  it('emits onClose when the backdrop is clicked', () => {
    show();
    const closed = vi.fn();
    fixture.componentInstance.onClose.subscribe(closed);

    const backdrop = fixture.nativeElement.firstElementChild as HTMLElement;
    backdrop.click();

    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('emits onClose once when the OK button is clicked', () => {
    show();
    const closed = vi.fn();
    fixture.componentInstance.onClose.subscribe(closed);

    const okButton = fixture.debugElement.query(By.css('button.btn'))
      .nativeElement as HTMLButtonElement;
    okButton.click();

    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('emits onClose when Escape is pressed on the document', () => {
    show();
    const closed = vi.fn();
    fixture.componentInstance.onClose.subscribe(closed);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('stops click propagation inside the dialog container and does not emit onClose', () => {
    show();
    const closed = vi.fn();
    fixture.componentInstance.onClose.subscribe(closed);

    const dialog = fixture.debugElement.query(By.css('.modal-dialog'))
      .nativeElement as HTMLElement;
    const clickEvent = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
    });
    const stopPropagation = vi.spyOn(clickEvent, 'stopPropagation');

    dialog.dispatchEvent(clickEvent);

    expect(stopPropagation).toHaveBeenCalledTimes(1);
    expect(closed).not.toHaveBeenCalled();
  });

  describe('ARIA dialog semantics and focus trapping', () => {
    beforeEach(() => {
      // jsdom has no layout geometry (offsetWidth/offsetHeight/getClientRects are 0),
      // which causes CDK's InteractivityChecker.isVisible() to return false.
      vi.spyOn(InteractivityChecker.prototype, 'isVisible').mockReturnValue(
        true,
      );
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    const mountPopUp = async (
      title = 'About',
      content:
        | typeof PopUpStubContent
        | typeof InteractiveContentComponent = PopUpStubContent,
    ) => {
      const popUpFixture = TestBed.createComponent(PopUpComponent);
      popUpFixture.componentRef.setInput('title', title);
      popUpFixture.componentRef.setInput('content', content);
      popUpFixture.detectChanges();
      await popUpFixture.whenStable();
      return popUpFixture;
    };

    it('exposes role="dialog", aria-modal="true", and aria-labelledby linked to the heading', async () => {
      const popUpFixture = await mountPopUp('About');
      const host: HTMLElement = popUpFixture.nativeElement;

      const dialog = host.querySelector('[role="dialog"]');
      const heading = host.querySelector('h1');

      expect(dialog).not.toBeNull();
      expect(dialog?.getAttribute('aria-modal')).toBe('true');
      expect(heading?.id).toBeTruthy();
      expect(dialog?.getAttribute('aria-labelledby')).toBe(heading?.id);
      expect(heading?.textContent?.trim()).toBe('About');

      popUpFixture.destroy();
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

      const popUpFixture = await mountPopUp('About');
      const host: HTMLElement = popUpFixture.nativeElement;
      const okButton = host.querySelector('button');

      expect(host.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).toBe(okButton);

      popUpFixture.destroy();
      trigger.remove();
    });

    it('wraps focus inside the dialog when Tab or Shift+Tab reaches the focus trap anchors', async () => {
      const popUpFixture = await mountPopUp(
        'Interactive',
        InteractiveContentComponent,
      );
      const host: HTMLElement = popUpFixture.nativeElement;

      const innerButton = host.querySelector<HTMLButtonElement>('#inner-action');
      const okButton = Array.from(host.querySelectorAll('button')).find(
        (btn) => btn.textContent?.trim() === 'OK',
      );
      const anchors = host.querySelectorAll<HTMLElement>(
        '.cdk-focus-trap-anchor',
      );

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

      popUpFixture.destroy();
    });
  });
});
