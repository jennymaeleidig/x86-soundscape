import { TestBed } from '@angular/core/testing';

import { WeatherStarService } from './weather-star.service';

describe('WeatherStarService', () => {
  let service: WeatherStarService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(WeatherStarService);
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
});
