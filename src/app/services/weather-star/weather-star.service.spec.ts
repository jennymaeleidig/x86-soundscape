import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';

import {
  DEFAULT_WEATHER_APP,
  DEFAULT_WEATHER_LOCATION,
  WeatherStarService,
} from './weather-star.service';
import { RETRO, WS4KP } from './weather-sources';

describe('WeatherStarService', () => {
  let service: WeatherStarService;
  let sanitizer: DomSanitizer;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(WeatherStarService);
    sanitizer = TestBed.inject(DomSanitizer);
  });

  it('validates setActiveApp against known Weather source ids', () => {
    service.setActiveApp('retro');
    expect(service.activeAppId()).toBe('retro');

    service.setActiveApp('ws4kp');
    expect(service.activeAppId()).toBe('ws4kp');

    expect(() => service.setActiveApp('nope')).toThrow(
      /Unknown Weather source "nope"/,
    );
    expect(service.activeAppId()).toBe('ws4kp');
  });

  it('retains accepted-source behaviour for updateLocation', () => {
    service.updateLocation('Seattle, WA, USA');
    expect(service.location()).toBe('Seattle, WA, USA');

    service.setActiveApp('retro');
    service.updateLocation('Ignored, USA');
    expect(service.location()).toBe('Seattle, WA, USA');
  });

  it('initializes with default Weather source, location, and derived signals', () => {
    expect(service.activeAppId()).toBe(DEFAULT_WEATHER_APP);
    expect(service.location()).toBe(DEFAULT_WEATHER_LOCATION);
    expect(service.activeApp()).toBe(WS4KP);
    expect(service.otherApp()).toBe(RETRO);
    expect(service.locationVisible()).toBe(true);
  });

  it('toggles between WS4KP and RetroCast and updates derived signals', () => {
    service.toggle();
    expect(service.activeAppId()).toBe('retro');
    expect(service.activeApp()).toBe(RETRO);
    expect(service.otherApp()).toBe(WS4KP);
    expect(service.locationVisible()).toBe(false);

    service.toggle();
    expect(service.activeAppId()).toBe('ws4kp');
    expect(service.activeApp()).toBe(WS4KP);
    expect(service.otherApp()).toBe(RETRO);
    expect(service.locationVisible()).toBe(true);
  });

  it('keeps otherApp distinct from activeApp when activeAppId is set directly to an unknown id', () => {
    service.activeAppId.set('unknown');

    expect(service.activeApp()).toBe(WS4KP);
    expect(service.otherApp()).toBe(RETRO);
    expect(service.locationVisible()).toBe(true);

    service.toggle();
    expect(service.activeAppId()).toBe('retro');
    expect(service.activeApp()).toBe(RETRO);
    expect(service.otherApp()).toBe(WS4KP);
  });

  it('recomputes signedUrl through DomSanitizer when location or source changes', () => {
    const spy = vi.spyOn(sanitizer, 'bypassSecurityTrustResourceUrl');

    const initialUrl = service.signedUrl();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenLastCalledWith(
      WS4KP.buildUrl(DEFAULT_WEATHER_LOCATION),
    );

    service.updateLocation('Boston, MA, USA');
    const updatedLocationUrl = service.signedUrl();
    expect(updatedLocationUrl).not.toBe(initialUrl);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenLastCalledWith(WS4KP.buildUrl('Boston, MA, USA'));

    service.toggle();
    const retroUrl = service.signedUrl();
    expect(retroUrl).not.toBe(updatedLocationUrl);
    expect(spy).toHaveBeenCalledTimes(3);
    expect(spy).toHaveBeenLastCalledWith(RETRO.buildUrl('Boston, MA, USA'));
  });

  it('does not retrigger signedUrl on duplicate location updates or no-op setActiveApp', () => {
    const spy = vi.spyOn(sanitizer, 'bypassSecurityTrustResourceUrl');

    const initialUrl = service.signedUrl();
    expect(spy).toHaveBeenCalledTimes(1);

    service.updateLocation(DEFAULT_WEATHER_LOCATION);
    expect(service.signedUrl()).toBe(initialUrl);
    expect(spy).toHaveBeenCalledTimes(1);

    service.setActiveApp(DEFAULT_WEATHER_APP);
    expect(service.signedUrl()).toBe(initialUrl);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('throws when updateLocation receives a non-string value', () => {
    for (const invalid of [null, undefined, 42, {}]) {
      expect(() =>
        service.updateLocation(invalid as unknown as string),
      ).toThrow(/updateLocation: location must be a string/);
    }
    expect(service.location()).toBe(DEFAULT_WEATHER_LOCATION);
  });

  it('accepts empty and whitespace strings in updateLocation for WS4KP', () => {
    service.updateLocation('');
    expect(service.location()).toBe('');

    service.updateLocation('   ');
    expect(service.location()).toBe('   ');
  });
});
