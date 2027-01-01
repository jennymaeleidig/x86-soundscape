import { Injectable, computed, inject, signal } from '@angular/core';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { RETRO, WEATHER_SOURCES, WS4KP } from './weather-sources';
import type { WeatherSource } from './weather-source.types';

export const DEFAULT_WEATHER_APP = 'ws4kp';
export const DEFAULT_WEATHER_LOCATION = 'Richmond, VA, USA';

@Injectable({ providedIn: 'root' })
export class WeatherStarService {
  private readonly sanitizer = inject(DomSanitizer);

  private readonly apps: readonly WeatherSource[] = WEATHER_SOURCES;

  readonly activeAppId = signal(DEFAULT_WEATHER_APP);
  readonly location = signal(DEFAULT_WEATHER_LOCATION);

  readonly activeApp = computed(
    () => this.apps.find((a) => a.id === this.activeAppId()) ?? WS4KP,
  );

  readonly locationVisible = computed(
    () => this.activeApp().acceptsLocationParam,
  );

  readonly signedUrl = computed<SafeResourceUrl>(() =>
    this.sanitizer.bypassSecurityTrustResourceUrl(
      this.activeApp().buildUrl(this.location()),
    ),
  );

  // The non-active app — drives the single toggle button's label/destination.
  readonly otherApp = computed(
    () => this.apps.find((a) => a.id !== this.activeApp().id) ?? RETRO,
  );

  toggle(): void {
    this.activeAppId.set(this.otherApp().id);
  }

  setActiveApp(id: string): void {
    if (!this.apps.some((app) => app.id === id)) {
      throw new Error('Unknown Weather source "' + String(id) + '"');
    }
    if (this.activeAppId() === id) return;
    this.activeAppId.set(id);
  }

  updateLocation(loc: string): void {
    if (typeof loc !== 'string') {
      throw new Error('updateLocation: location must be a string');
    }
    if (!this.activeApp().acceptsLocationParam) return;
    if (this.location() === loc) return;
    this.location.set(loc);
  }
}
