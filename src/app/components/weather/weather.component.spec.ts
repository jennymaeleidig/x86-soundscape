import { TestBed, ComponentFixture } from '@angular/core/testing';

import { WeatherComponent } from './weather.component';
import { WeatherStarService } from '../../services/weather-star/weather-star.service';

describe('WeatherComponent', () => {
  let fixture: ComponentFixture<WeatherComponent>;
  let service: WeatherStarService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [WeatherComponent],
    });
    fixture = TestBed.createComponent(WeatherComponent);
    service = TestBed.inject(WeatherStarService);
    fixture.detectChanges();
  });

  function getIframe(): HTMLIFrameElement {
    const iframe = fixture.nativeElement.querySelector(
      'iframe.ws-iframe',
    ) as HTMLIFrameElement | null;
    expect(iframe).not.toBeNull();
    return iframe!;
  }

  it('sandboxes the iframe, hides referrer, and omits geolocation for WS4KP', () => {
    expect(service.activeAppId()).toBe('ws4kp');

    const iframe = getIframe();
    expect(iframe.getAttribute('sandbox')).toBe(
      'allow-scripts allow-same-origin',
    );
    expect(iframe.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(iframe.getAttribute('allow')).toBeNull();
  });

  it('keeps sandbox, referrerpolicy, and no geolocation after toggling to RetroCast', () => {
    const toggleBtn = fixture.nativeElement.querySelector(
      '.ws-toggle-btn',
    ) as HTMLButtonElement;
    toggleBtn.click();
    fixture.detectChanges();

    expect(service.activeAppId()).toBe('retro');

    const iframe = getIframe();
    expect(iframe.getAttribute('sandbox')).toBe(
      'allow-scripts allow-same-origin',
    );
    expect(iframe.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(iframe.getAttribute('allow')).toBeNull();
  });

  it('commits location updates for WS4KP and clears loading state on iframe load', () => {
    const component = fixture.componentInstance;
    expect(component.loading()).toBe(true);

    const iframe = getIframe();
    iframe.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(component.loading()).toBe(false);

    component.rawLocation = 'Seattle, WA, USA';
    component.commitLocation();
    fixture.detectChanges();

    expect(service.location()).toBe('Seattle, WA, USA');
    expect(component.loading()).toBe(true);
  });
});
