import type { Station } from '../app/data/stations';

/** An ICY-shaped metadata payload, the shape the icy Kind reads. */
export const icyPayload = (streamTitle: string) => ({
  icy: { StreamTitle: streamTitle },
});

/** Deterministic base Station fixture decoupled from the live catalog. */
export const stationFixture = (overrides: Partial<Station> = {}): Station => ({
  slug: 'fixture-station',
  metaData: { artist: 'Fixture Station', title: 'Live Stream' },
  url: 'https://ice.example/stream',
  duration: 5999,
  ...overrides,
});

/** Default icy Station (no declared metadataKind). */
export const plainStation = (overrides: Partial<Station> = {}): Station =>
  stationFixture({
    slug: 'icy-station',
    metaData: { artist: 'ICY Radio', title: 'Default Stream' },
    url: 'https://ice.example/icy',
    ...overrides,
  });

/** Icestats Station reading from an indexed source array. */
export const icestatsStation = (overrides: Partial<Station> = {}): Station =>
  stationFixture({
    slug: 'icestats-indexed-station',
    metaData: { artist: 'Icestats Array Radio', title: 'Indexed Stream' },
    url: 'https://ice.example/icestats-array',
    metadataKind: {
      kind: 'icestats',
      sourceIndex: 0,
      titleField: 'yp_currently_playing',
      artistField: 'artist',
    },
    ...overrides,
  });

/** Icestats Station reading directly from a source object (no sourceIndex). */
export const icestatsObjectStation = (
  overrides: Partial<Station> = {},
): Station =>
  stationFixture({
    slug: 'icestats-object-station',
    metaData: { artist: 'Icestats Object Radio', title: 'Object Stream' },
    url: 'https://ice.example/icestats-object',
    metadataKind: {
      kind: 'icestats',
      titleField: 'song',
    },
    ...overrides,
  });

/** Azuracast Station fetching its shortcode endpoint. */
export const azuracastStation = (overrides: Partial<Station> = {}): Station =>
  stationFixture({
    slug: 'azuracast-station',
    metaData: { artist: 'Azuracast Radio', title: 'API Stream' },
    url: 'https://radio.example/listen/test/radio.mp3',
    metadataKind: { kind: 'azuracast', shortcode: 'test' },
    ...overrides,
  });

/** Station that declares `none` and never polls. */
export const noneStation = (overrides: Partial<Station> = {}): Station =>
  stationFixture({
    slug: 'none-station',
    metaData: { artist: 'Silent Metadata Radio', title: 'Descriptor Only' },
    url: 'https://ice.example/none',
    metadataKind: { kind: 'none' },
    ...overrides,
  });
