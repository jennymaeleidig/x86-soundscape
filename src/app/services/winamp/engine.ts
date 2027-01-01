import { InjectionToken } from '@angular/core';
import type Webamp from 'webamp/lazy';
import type { InjectableDependencies } from 'webamp/lazy';
import Stations from '../../data/stations';

/** The player's engine: one Webamp instance, the only authority on audio. */
export type Engine = InstanceType<typeof Webamp>;

/** Async factory that loads and initializes the Webamp engine on demand. */
export type EngineLoader = () => Promise<Engine>;

type MetadataApi = Awaited<
  ReturnType<InjectableDependencies['requireMusicMetadata']>
>;

/**
 * Every Station in `Stations.stations` declares explicit `metaData` and
 * `duration`, so Webamp never needs the bundled `music-metadata` parser for
 * station playback. Implementing `fetchFromUrl` and `parseBlob` (instead of
 * `parseWebStream`) also avoids fetching a stream URL to probe tags if a
 * metadata lookup is ever triggered.
 */
const METADATA_FALLBACK: MetadataApi = {
  fetchFromUrl: () =>
    Promise.reject(new Error('Audio metadata parsing is not bundled.')),
  parseBlob: () =>
    Promise.reject(new Error('Audio metadata parsing is not bundled.')),
};

async function createWebampEngine(): Promise<Engine> {
  const { default: WebampCtor } = await import('webamp/lazy');
  if (!WebampCtor.browserIsSupported()) {
    // pi-lens-ignore: no-alert — refusing to mount needs a visible message; no generic notifier exists.
    alert('Oh no! Webamp does not work in this browser!');
    throw new Error("What's the point of anything?");
  }
  // No initial tracks: constructing the player must perform no media
  // request, and no row may read as current before a gesture. The playlist
  // is filled from the Station list instead, below.
  const engine = new WebampCtor({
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
    requireJSZip: async () => (await import('jszip')).default,
    requireMusicMetadata: () => Promise.resolve(METADATA_FALLBACK),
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
}

/**
 * The async engine loader, as the adapter and specs see it. Built by the
 * token's factory in the app (memoized per injector so `webamp/lazy` is loaded
 * and constructed at most once); a spec provides its own double so the guarded
 * transport can be asserted against a recorded engine rather than a real one.
 */
export const WEBAMP_ENGINE_LOADER = new InjectionToken<EngineLoader>(
  'webamp engine loader',
  {
    providedIn: 'root',
    factory: () => {
      let pending: Promise<Engine> | null = null;
      return () => (pending ??= createWebampEngine());
    },
  },
);
