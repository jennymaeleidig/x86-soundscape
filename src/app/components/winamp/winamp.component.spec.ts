import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { BehaviorSubject } from 'rxjs';
import Webamp from 'webamp';

import { WinampComponent } from './winamp.component';
import { WinampService } from '../../services/winamp/winamp.service';
import type { GroupSize } from '../../services/winamp/group-size';

describe('WinampComponent', () => {
  let fixture: ComponentFixture<WinampComponent>;
  let groupSize$: BehaviorSubject<GroupSize | null>;
  let renderWinamp: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    groupSize$ = new BehaviorSubject<GroupSize | null>(null);
    renderWinamp = vi.fn();

    TestBed.configureTestingModule({
      imports: [WinampComponent],
      providers: [
        {
          provide: WinampService,
          useValue: {
            groupSize$: groupSize$.asObservable(),
            renderWinamp,
          },
        },
      ],
    });
    fixture = TestBed.createComponent(WinampComponent);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('passes the #winamp native element to WinampService.renderWinamp in ngAfterViewInit', () => {
    vi.spyOn(Webamp, 'browserIsSupported').mockReturnValue(true);

    fixture.detectChanges();

    const mount = fixture.debugElement.query(By.css('div'))
      .nativeElement as HTMLElement;
    expect(renderWinamp).toHaveBeenCalledTimes(1);
    expect(renderWinamp).toHaveBeenCalledWith(mount);
  });

  it('binds min-width and min-height from groupSize$ emissions', () => {
    vi.spyOn(Webamp, 'browserIsSupported').mockReturnValue(true);

    fixture.detectChanges();
    const mount = fixture.debugElement.query(By.css('div'))
      .nativeElement as HTMLElement;

    expect(mount.style.minWidth).toBe('');
    expect(mount.style.minHeight).toBe('');

    groupSize$.next({ width: 275, height: 348 });
    fixture.detectChanges();

    expect(mount.style.minWidth).toBe('275px');
    expect(mount.style.minHeight).toBe('348px');

    groupSize$.next(null);
    fixture.detectChanges();

    expect(mount.style.minWidth).toBe('');
    expect(mount.style.minHeight).toBe('');
  });

  it('alerts and throws in ngOnInit when Webamp does not support the browser', () => {
    vi.spyOn(Webamp, 'browserIsSupported').mockReturnValue(false);
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});

    expect(() => fixture.detectChanges()).toThrow(
      "What's the point of anything?",
    );
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledWith(
      'Oh no! Webamp does not work in this browser!',
    );
    expect(renderWinamp).not.toHaveBeenCalled();
  });
});
