import Stations from '../../data/stations';
import {
  FeatureId,
  POP_UP_FEATURE_IDS,
  WINDOW_FEATURE_IDS,
  externalFeatureId,
} from '../feature/feature';
import { AUTO_SURF_INTERVALS } from '../surfer/surfer.service';
import { WEATHER_SOURCES } from '../weather-star/weather-sources';
import type { WeatherSource } from '../weather-star/weather-source.types';
import { WINAMP_WINDOW_IDS } from '../winamp/layout';
import { LAYOUT_PRESETS } from './presets';

/** The version clients pin their generated types and config checks against. */
export const CAPABILITY_SCHEMA_VERSION = '1.0';
export const CAPABILITY_API_VERSION = '1.1';

export type JsonSchema = Record<string, unknown>;

export interface ActionCapability {
  mutating: boolean;
  args: JsonSchema;
  description?: string;
}

export interface ActionDescriptor extends ActionCapability {
  path: string;
}

export interface StationCapability {
  slug: string;
  artist: string | null;
  title: string | null;
}

export interface WeatherAppCapability {
  id: string;
  displayName: string;
  acceptsLocationParam: boolean;
}

export interface CapabilityCatalogs {
  featureIds: string[];
  managedWindowIds: string[];
  popUpIds: string[];
  winampWindowIds: string[];
  presets: string[];
  stations: StationCapability[];
  weatherApps: WeatherAppCapability[];
  weatherAppIds: string[];
  surferIntervals: number[];
}

export interface CapabilityManifest {
  schemaVersion: string;
  apiVersion: string;
  actions: Record<string, ActionCapability>;
  catalogs: CapabilityCatalogs;
  layoutDefinitionSchema: JsonSchema;
}

export function argSchema(
  prefixItems: readonly JsonSchema[],
  minItems = prefixItems.length,
): JsonSchema {
  return {
    type: 'array',
    prefixItems: [...prefixItems],
    minItems,
    maxItems: prefixItems.length,
    items: false,
  };
}

export const STRING_SCHEMA: JsonSchema = { type: 'string' };
export const BOOLEAN_SCHEMA: JsonSchema = { type: 'boolean' };
export const NUMBER_SCHEMA: JsonSchema = { type: 'number' };

export function enumSchema(values: readonly (string | number)[]): JsonSchema {
  return {
    type: values.every((value) => typeof value === 'number')
      ? 'number'
      : 'string',
    enum: [...values],
  };
}

export const BOUNDS_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    x: { type: 'number' },
    y: { type: 'number' },
    w: { type: 'number' },
    h: { type: 'number' },
  },
};

const MANAGED_WINDOW_IDS = WINDOW_FEATURE_IDS.map(externalFeatureId);
const FEATURE_IDS = Object.values(FeatureId)
  .filter((value): value is FeatureId => typeof value === 'number')
  .map(externalFeatureId);
const POP_UP_IDS = POP_UP_FEATURE_IDS.map(externalFeatureId);
const WINAMP_IDS: string[] = [...WINAMP_WINDOW_IDS];
const PRESET_NAMES = Object.keys(LAYOUT_PRESETS);
const STATION_SLUGS = Stations.stations.map((station) => station.slug);
const WEATHER_APP_IDS: string[] = WEATHER_SOURCES.map((source) => source.id);

const pointSchema: JsonSchema = {
  type: 'object',
  required: ['x', 'y'],
  properties: { x: { type: 'number' }, y: { type: 'number' } },
};

const winampPositionMapSchema: JsonSchema = {
  type: 'object',
  properties: Object.fromEntries(WINAMP_IDS.map((id) => [id, pointSchema])),
};

const winampLayoutSchema: JsonSchema = {
  anyOf: [
    { type: 'string', enum: ['top-left', 'center'] },
    winampPositionMapSchema,
  ],
};

export const WINDOW_ID_SCHEMA = enumSchema(MANAGED_WINDOW_IDS);
export const POP_UP_ID_SCHEMA = enumSchema(POP_UP_IDS);
export const WINAMP_WINDOW_ID_SCHEMA = enumSchema(WINAMP_IDS);
export const WINAMP_LAYOUT_SCHEMA = winampLayoutSchema;
export const PRESET_NAME_SCHEMA = enumSchema(PRESET_NAMES);
export const STATION_SLUG_SCHEMA = enumSchema(STATION_SLUGS);
export const WEATHER_APP_ID_SCHEMA = enumSchema(WEATHER_APP_IDS);
export const SURFER_INTERVAL_SCHEMA = enumSchema(AUTO_SURF_INTERVALS);

export const layoutDefinitionSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    windows: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id'],
        properties: {
          id: WINDOW_ID_SCHEMA,
          state: {
            type: 'string',
            enum: [
              'open',
              'close',
              'show',
              'hide',
              'closed',
              'hidden',
              'shown',
            ],
          },
          action: {
            type: 'string',
            enum: [
              'open',
              'close',
              'show',
              'hide',
              'closed',
              'hidden',
              'shown',
            ],
          },
          bounds: BOUNDS_SCHEMA,
        },
      },
    },
    unlistedWindows: { type: 'string', enum: ['close', 'keep'] },
    winamp: {
      anyOf: [
        winampLayoutSchema,
        {
          type: 'object',
          additionalProperties: false,
          properties: {
            windows: {
              type: 'object',
              additionalProperties: false,
              properties: Object.fromEntries(
                WINAMP_IDS.map((id) => [id, { type: 'boolean' }]),
              ),
            },
            layout: winampLayoutSchema,
            positions: winampLayoutSchema,
          },
        },
      ],
    },
    weather: {
      type: 'object',
      additionalProperties: false,
      properties: {
        app: WEATHER_APP_ID_SCHEMA,
        location: { type: 'string' },
      },
    },
    surfer: {
      type: 'object',
      additionalProperties: false,
      properties: {
        autoSurf: { type: 'boolean' },
        interval: { type: 'number', enum: [...AUTO_SURF_INTERVALS] },
        intervalMinutes: { type: 'number', enum: [...AUTO_SURF_INTERVALS] },
      },
    },
    ambience: {
      type: 'object',
      additionalProperties: false,
      properties: {
        playing: { type: 'boolean' },
        muted: { type: 'boolean' },
        volume: { type: 'number' },
      },
    },
  },
};

const weatherApps: readonly WeatherSource[] = WEATHER_SOURCES;

export function buildCapabilities(
  descriptors: readonly ActionDescriptor[],
): CapabilityManifest {
  const actions: Record<string, ActionCapability> = {};
  for (const descriptor of [...descriptors].sort((a, b) =>
    a.path.localeCompare(b.path),
  )) {
    actions[descriptor.path] = {
      mutating: descriptor.mutating,
      args: descriptor.args,
      ...(descriptor.description === undefined
        ? {}
        : { description: descriptor.description }),
    };
  }
  return {
    schemaVersion: CAPABILITY_SCHEMA_VERSION,
    apiVersion: CAPABILITY_API_VERSION,
    actions,
    catalogs: {
      featureIds: [...FEATURE_IDS],
      managedWindowIds: [...MANAGED_WINDOW_IDS],
      popUpIds: [...POP_UP_IDS],
      winampWindowIds: [...WINAMP_IDS],
      presets: [...PRESET_NAMES],
      stations: Stations.stations.map((station) => ({
        slug: station.slug,
        artist: station.metaData?.artist ?? null,
        title: station.metaData?.title ?? null,
      })),
      weatherApps: weatherApps.map((source) => ({
        id: source.id,
        displayName: source.displayName,
        acceptsLocationParam: source.acceptsLocationParam,
      })),
      weatherAppIds: [...WEATHER_APP_IDS],
      surferIntervals: [...AUTO_SURF_INTERVALS],
    },
    layoutDefinitionSchema,
  };
}
