import { InjectionToken } from '@angular/core';
import Webamp from 'webamp';
import Stations from '../../data/stations';

/**
 * The engine, as the wrapper and the wiring see it: the Webamp instance and
 * everything it publishes. Built by the token's factory in the app; a spec
 * provides its own double, so the guarded transport can be asserted against a
 * recorded engine rather than a real one.
 */
export const WEBAMP_ENGINE = new InjectionToken<Engine>('webamp engine', {
  providedIn: 'root',
  factory: () => {
    // No initial tracks: constructing the player must perform no media
    // request, and no row may read as current before a gesture. The playlist
    // is filled from the Station list instead, below.
    const engine = new Webamp({
      initialTracks: [],
      initialSkin: {
        url: 'assets/skins/classic_mac_v1.wsz',
      },
      availableSkins: [{ url: 'assets/skins/Old_Mac-OS.wsz', name: 'MacOS' }],
      zIndex: 15,
      // The engine's own media-session integration stays off: the adapter in
      // `media-session.ts` is the widget's one writer, and a second one
      // behind the engine's back would fight it for the metadata.
      enableMediaSession: false,
    });
    // Every Station declares both its duration and its metadata, so the
    // playlist fill is the no-fetch load style — nothing is lazy-loaded —
    // and the playlist window lists every Station on load, with no row
    // reading as current until a real gesture tunes one.
    engine.appendTracks(Stations.stations);
    // The playlist repeats: Next on the last Station wraps to the first
    // rather than ending the broadcast — the engine's own flag, not wrap
    // code of ours. Repeat defaults to off, so one toggle turns it on.
    if (!engine.isRepeatEnabled()) {
      engine.toggleRepeat();
    }
    return engine;
  },
});

/** The player's engine: one Webamp instance, the only authority on audio. */
export type Engine = InstanceType<typeof Webamp>;
