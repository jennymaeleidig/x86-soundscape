import { ChangeDetectionStrategy, Component } from '@angular/core';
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
});
