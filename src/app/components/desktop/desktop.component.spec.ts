import { Component, importProvidersFrom, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { CdkDrag, CdkDragEnd, CdkDragMove } from '@angular/cdk/drag-drop';
import { DragToSelectModule } from 'ngx-drag-to-select';
import { firstValueFrom } from 'rxjs';

import { DesktopComponent } from './desktop.component';
import { MenuComponent } from '../menu/menu.component';
import { WinampComponent } from '../winamp/winamp.component';
import { AppletComponent } from '../applet/applet.component';
import { AppletDrag } from '../applet/applet-drag';
import { DesktopBounds } from '../../services/window/desktop-bounds';
import { FeatureRegistry } from '../../services/feature/feature-registry';
import { WindowService } from '../../services/window/window.service';
import { WinampService } from '../../services/winamp/winamp.service';
import {
  AmbienceService,
  INITIAL_AMBIENCE_STATE,
} from '../../services/ambience/ambience';

@Component({
  selector: 'app-menu',
  standalone: true,
  template: '',
})
class MenuStubComponent {}

@Component({
  selector: 'app-winamp',
  standalone: true,
  template: '',
})
class WinampStubComponent {}

describe('DesktopComponent', () => {
  let fixture: ComponentFixture<DesktopComponent>;
  let component: DesktopComponent;
  let registry: FeatureRegistry;
  let desktopBounds: DesktopBounds;

  const syncView = () => {
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
  };

  const selectableItems = () =>
    fixture.debugElement.queryAll(By.css('[dtsselectitem], .dts-select-item'));

  const cdkDragElements = () =>
    fixture.debugElement.queryAll(By.directive(CdkDrag));

  const createDragMoveEvent = (x: number, y: number): CdkDragMove =>
    ({ distance: { x, y } }) as CdkDragMove;

  const createDragEndEvent = (transform: string, reset = vi.fn()): CdkDragEnd =>
    ({
      source: {
        element: {
          nativeElement: {
            style: { transform },
          },
        },
        reset,
      },
    }) as unknown as CdkDragEnd;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        importProvidersFrom(DragToSelectModule.forRoot()),
        { provide: WindowService, useValue: { open: vi.fn() } },
        {
          provide: WinampService,
          useValue: { reopenWinamp: vi.fn(), playRadio: vi.fn() },
        },
        {
          provide: AmbienceService,
          useValue: {
            state: signal(INITIAL_AMBIENCE_STATE).asReadonly(),
            togglePlayback: vi.fn(),
          },
        },
      ],
    });

    TestBed.overrideComponent(DesktopComponent, {
      remove: { imports: [MenuComponent, WinampComponent] },
      add: { imports: [MenuStubComponent, WinampStubComponent] },
    });

    registry = TestBed.inject(FeatureRegistry);
    desktopBounds = TestBed.inject(DesktopBounds);

    fixture = TestBed.createComponent(DesktopComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('copies each row into its own position-carrying object and passes the row through', () => {
    const rows = registry.features;

    expect(component.applets.length).toBe(rows.length);
    component.applets.forEach((applet, index) => {
      expect(applet).not.toBe(rows[index]);
      expect(applet.feature).toBe(rows[index]);
      expect(applet.x).toBe(0);
      expect(applet.y).toBe(0);
    });
  });

  it('wires DesktopBounds.element to #bounds and disables selectOnClick in ngAfterViewInit', () => {
    const boundsEl = fixture.nativeElement.querySelector('.desktop-bounds');

    expect(boundsEl).toBeTruthy();
    expect(desktopBounds.element).toBe(boundsEl);
    expect(desktopBounds.element).toBe(component.bounds.nativeElement);
    expect(component.selectContainer.selectOnClick).toBe(false);
  });

  it('provides itself as AppletDrag to child AppletComponents and tracks gesture and moving state', () => {
    const appletDebugEls = fixture.debugElement.queryAll(
      By.directive(AppletComponent),
    );
    expect(appletDebugEls.length).toBe(component.applets.length);

    for (const appletDebugEl of appletDebugEls) {
      expect(appletDebugEl.injector.get(AppletDrag)).toBe(component);
    }

    const drag = appletDebugEls[0].injector.get(AppletDrag);

    expect(drag.isDragGesture()).toBe(false);

    drag.setMoving(true);
    fixture.detectChanges();
    expect(component.appletIsMoving()).toBe(true);
    expect(component.selectContainer.disabled).toBe(true);

    drag.setMoving(false);
    fixture.detectChanges();
    expect(component.appletIsMoving()).toBe(false);
    expect(component.selectContainer.disabled).toBe(false);

    cdkDragElements()[0].triggerEventHandler('cdkDragStarted', {});
    expect(drag.isDragGesture()).toBe(true);

    drag.beginGesture();
    expect(drag.isDragGesture()).toBe(false);
  });

  describe('selection and drag start', () => {
    it('replaces selection when dragging an unselected applet', () => {
      const [first, second] = component.applets;
      component.selectedApplets = [first];
      syncView();

      cdkDragElements()[1].triggerEventHandler('cdkDragStarted', {});
      syncView();

      expect(component.selectedApplets).toEqual([second]);
      expect(component.isSelected(first)).toBe(false);
      expect(component.isSelected(second)).toBe(true);
    });

    it('retains multi-selection when dragging an already-selected applet', () => {
      const [first, second] = component.applets;
      component.selectedApplets = [first, second];
      syncView();

      cdkDragElements()[0].triggerEventHandler('cdkDragStarted', {});
      syncView();

      expect(component.selectedApplets).toEqual([first, second]);
      expect(component.isSelected(first)).toBe(true);
      expect(component.isSelected(second)).toBe(true);
    });

    it('toggles isSelected() and [class.selected] on rendered applet wrappers', async () => {
      const [first, second] = component.applets;
      const items = selectableItems();

      expect(items.length).toBe(component.applets.length);
      expect(component.isSelected(first)).toBe(false);
      expect(items[0].nativeElement.classList.contains('selected')).toBe(false);
      expect(items[1].nativeElement.classList.contains('selected')).toBe(false);

      const firstSelected = firstValueFrom(
        component.selectContainer.selectedItemsChange,
      );
      component.selectContainer.selectItems((item) => item === first);
      await firstSelected;
      syncView();

      expect(component.isSelected(first)).toBe(true);
      expect(component.isSelected(second)).toBe(false);
      expect(items[0].nativeElement.classList.contains('selected')).toBe(true);
      expect(items[1].nativeElement.classList.contains('selected')).toBe(false);

      const secondSelected = firstValueFrom(
        component.selectContainer.selectedItemsChange,
      );
      component.selectContainer.clearSelection();
      component.selectContainer.selectItems((item) => item === second);
      await secondSelected;
      syncView();

      expect(component.isSelected(first)).toBe(false);
      expect(component.isSelected(second)).toBe(true);
      expect(items[0].nativeElement.classList.contains('selected')).toBe(false);
      expect(items[1].nativeElement.classList.contains('selected')).toBe(true);
    });
  });

  describe('drag movement', () => {
    it('offsets sibling selected applets on drag move and updates [style.transform]', () => {
      const [first, second, third] = component.applets;
      first.x = 10;
      first.y = 20;
      second.x = 30;
      second.y = 40;
      component.selectedApplets = [first, second];
      syncView();

      const items = selectableItems();
      expect(items[0].nativeElement.style.transform).toBe(
        'translate3d(10px, 20px, 0px)',
      );
      expect(items[1].nativeElement.style.transform).toBe(
        'translate3d(30px, 40px, 0px)',
      );
      expect(items[2].nativeElement.style.transform).toBe('none');

      cdkDragElements()[0].triggerEventHandler('cdkDragStarted', {});
      cdkDragElements()[0].triggerEventHandler(
        'cdkDragMoved',
        createDragMoveEvent(15, -10),
      );
      syncView();

      // Actively dragged applet keeps its starting coordinates while CDK handles its live transform
      expect(first.x).toBe(10);
      expect(first.y).toBe(20);
      // Selected sibling moves by the drag distance
      expect(second.x).toBe(45);
      expect(second.y).toBe(30);
      // Unselected applet is untouched
      expect(third.x).toBe(0);
      expect(third.y).toBe(0);

      expect(items[1].nativeElement.style.transform).toBe(
        'translate3d(45px, 30px, 0px)',
      );
      expect(items[2].nativeElement.style.transform).toBe('none');
    });
  });

  describe('drag end and transform parsing', () => {
    it.each([
      {
        label: 'positive translate3d',
        transform: 'translate3d(24px, 36px, 0px)',
        expectedDelta: { x: 24, y: 36 },
      },
      {
        label: 'negative translate3d',
        transform: 'translate3d(-18px, -42px, 0px)',
        expectedDelta: { x: -18, y: -42 },
      },
      {
        label: 'decimal translate3d',
        transform: 'translate3d(12.5px, -3.25px, 0px)',
        expectedDelta: { x: 12.5, y: -3.25 },
      },
      {
        label: 'none transform',
        transform: 'none',
        expectedDelta: { x: 0, y: 0 },
      },
      {
        label: 'empty transform',
        transform: '',
        expectedDelta: { x: 0, y: 0 },
      },
      {
        label: 'non-matching transform',
        transform: 'rotate(45deg)',
        expectedDelta: { x: 0, y: 0 },
      },
    ])(
      'parses $label without NaN and resets the drag source',
      ({ transform, expectedDelta }) => {
        const [first] = component.applets;
        first.x = 10;
        first.y = 20;
        const reset = vi.fn();

        cdkDragElements()[0].triggerEventHandler('cdkDragStarted', {});
        cdkDragElements()[0].triggerEventHandler(
          'cdkDragEnded',
          createDragEndEvent(transform, reset),
        );

        expect(Number.isNaN(first.x)).toBe(false);
        expect(Number.isNaN(first.y)).toBe(false);
        expect(first.x).toBe(10 + expectedDelta.x);
        expect(first.y).toBe(20 + expectedDelta.y);
        expect(reset).toHaveBeenCalledTimes(1);
      },
    );

    it('updates coordinates and DOM transforms for all selected applets on drag end', () => {
      const [first, second, third] = component.applets;
      first.x = 10;
      first.y = 20;
      second.x = 30;
      second.y = 40;
      component.selectedApplets = [first, second];
      syncView();

      const reset = vi.fn();

      cdkDragElements()[0].triggerEventHandler('cdkDragStarted', {});
      cdkDragElements()[0].triggerEventHandler(
        'cdkDragMoved',
        createDragMoveEvent(100, 100),
      );
      // Constrained final delta differs from raw move distance
      cdkDragElements()[0].triggerEventHandler(
        'cdkDragEnded',
        createDragEndEvent('translate3d(15px, -5px, 0px)', reset),
      );
      syncView();

      expect(first.x).toBe(25);
      expect(first.y).toBe(15);
      expect(second.x).toBe(45);
      expect(second.y).toBe(35);
      expect(third.x).toBe(0);
      expect(third.y).toBe(0);
      expect(reset).toHaveBeenCalledTimes(1);

      const items = selectableItems();
      expect(items[0].nativeElement.style.transform).toBe(
        'translate3d(25px, 15px, 0px)',
      );
      expect(items[1].nativeElement.style.transform).toBe(
        'translate3d(45px, 35px, 0px)',
      );
      expect(items[2].nativeElement.style.transform).toBe('none');
    });
  });

  describe('selectContainer update timer', () => {
    it('calls selectContainer.update() after 50 ms on drag end', () => {
      vi.useFakeTimers();
      const updateSpy = vi.spyOn(component.selectContainer, 'update');

      cdkDragElements()[0].triggerEventHandler('cdkDragStarted', {});
      cdkDragElements()[0].triggerEventHandler(
        'cdkDragEnded',
        createDragEndEvent('translate3d(10px, 10px, 0px)'),
      );

      vi.advanceTimersByTime(49);
      expect(updateSpy).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });

    it('cancels an earlier timer when onDragEnded runs again within 50 ms', () => {
      vi.useFakeTimers();
      const updateSpy = vi.spyOn(component.selectContainer, 'update');

      cdkDragElements()[0].triggerEventHandler('cdkDragStarted', {});
      cdkDragElements()[0].triggerEventHandler(
        'cdkDragEnded',
        createDragEndEvent('translate3d(10px, 10px, 0px)'),
      );

      vi.advanceTimersByTime(30);
      expect(updateSpy).not.toHaveBeenCalled();

      cdkDragElements()[0].triggerEventHandler('cdkDragStarted', {});
      cdkDragElements()[0].triggerEventHandler(
        'cdkDragEnded',
        createDragEndEvent('translate3d(5px, 5px, 0px)'),
      );

      vi.advanceTimersByTime(49);
      expect(updateSpy).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });

    it('clears the pending timer on destroy so selectContainer.update() does not run', () => {
      vi.useFakeTimers();
      const updateSpy = vi.spyOn(component.selectContainer, 'update');

      cdkDragElements()[0].triggerEventHandler('cdkDragStarted', {});
      cdkDragElements()[0].triggerEventHandler(
        'cdkDragEnded',
        createDragEndEvent('translate3d(10px, 10px, 0px)'),
      );

      fixture.destroy();
      vi.advanceTimersByTime(50);

      expect(updateSpy).not.toHaveBeenCalled();
    });
  });
});
