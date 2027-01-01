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

  it('toggles ws-iframe-overscan class based on active Weather source', () => {
    const iframe = getIframe();
    expect(iframe.classList.contains('ws-iframe-overscan')).toBe(true);

    const toggleBtn = fixture.nativeElement.querySelector(
      '.ws-toggle-btn',
    ) as HTMLButtonElement;
    toggleBtn.click();
    fixture.detectChanges();

    expect(iframe.classList.contains('ws-iframe-overscan')).toBe(false);

    toggleBtn.click();
    fixture.detectChanges();

    expect(iframe.classList.contains('ws-iframe-overscan')).toBe(true);
  });

  it('renders ws-offline-placeholder while loading and hides it after iframe load', () => {
    const iframe = getIframe();
    expect(
      fixture.nativeElement.querySelector('img.ws-offline-placeholder'),
    ).not.toBeNull();
    expect(iframe.classList.contains('ws-iframe-loading')).toBe(true);

    iframe.dispatchEvent(new Event('load'));
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('img.ws-offline-placeholder'),
    ).toBeNull();
    expect(iframe.classList.contains('ws-iframe-loading')).toBe(false);
  });

  it('updates toggle button label text and hides location controls on RetroCast', () => {
    const toggleBtn = fixture.nativeElement.querySelector(
      '.ws-toggle-btn',
    ) as HTMLButtonElement;
    expect(toggleBtn.textContent?.trim()).toBe('-> RetroCast');
    expect(
      fixture.nativeElement.querySelector('.weatherstar-location-input'),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector('.ws-update-btn'),
    ).not.toBeNull();

    toggleBtn.click();
    fixture.detectChanges();

    expect(toggleBtn.textContent?.trim()).toBe('-> WeatherStar 4000+');
    expect(
      fixture.nativeElement.querySelector('.weatherstar-location-input'),
    ).toBeNull();
    expect(fixture.nativeElement.querySelector('.ws-update-btn')).toBeNull();

    toggleBtn.click();
    fixture.detectChanges();

    expect(toggleBtn.textContent?.trim()).toBe('-> RetroCast');
    expect(
      fixture.nativeElement.querySelector('.weatherstar-location-input'),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector('.ws-update-btn'),
    ).not.toBeNull();
  });

  it('resets loading state on source toggles and location changes', () => {
    const component = fixture.componentInstance;
    const iframe = getIframe();
    const toggleBtn = fixture.nativeElement.querySelector(
      '.ws-toggle-btn',
    ) as HTMLButtonElement;

    iframe.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(component.loading()).toBe(false);
    expect(
      fixture.nativeElement.querySelector('img.ws-offline-placeholder'),
    ).toBeNull();

    toggleBtn.click();
    fixture.detectChanges();
    expect(component.loading()).toBe(true);
    expect(
      fixture.nativeElement.querySelector('img.ws-offline-placeholder'),
    ).not.toBeNull();

    iframe.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(component.loading()).toBe(false);

    toggleBtn.click();
    fixture.detectChanges();
    expect(component.loading()).toBe(true);

    iframe.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(component.loading()).toBe(false);

    component.rawLocation = 'Denver, CO, USA';
    const updateBtn = fixture.nativeElement.querySelector(
      '.ws-update-btn',
    ) as HTMLButtonElement;
    updateBtn.click();
    fixture.detectChanges();

    expect(service.location()).toBe('Denver, CO, USA');
    expect(component.loading()).toBe(true);
    expect(
      fixture.nativeElement.querySelector('img.ws-offline-placeholder'),
    ).not.toBeNull();
  });

  it('handles blank, whitespace, and duplicate location commits', () => {
    const component = fixture.componentInstance;
    const iframe = getIframe();

    iframe.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(component.loading()).toBe(false);

    component.rawLocation = '';
    component.commitLocation();
    fixture.detectChanges();
    expect(service.location()).toBe('');
    expect(component.loading()).toBe(true);

    iframe.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(component.loading()).toBe(false);

    component.rawLocation = '   ';
    component.commitLocation();
    fixture.detectChanges();
    expect(service.location()).toBe('   ');
    expect(component.loading()).toBe(true);

    iframe.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(component.loading()).toBe(false);

    component.rawLocation = '   ';
    component.commitLocation();
    fixture.detectChanges();
    expect(component.loading()).toBe(false);
  });
});
