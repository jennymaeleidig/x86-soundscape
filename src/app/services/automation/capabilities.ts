import Stations from '../../data/stations';
import {
  externalFeatureId,
  type Feature,
  type FeatureId,
} from '../feature/feature';
import { AUTO_SURF_INTERVALS } from '../surfer/surfer.service';
import { WEATHER_SOURCES } from '../weather-star/weather-sources';
import type { WeatherSource } from '../weather-star/weather-source.types';
import { WINAMP_LAYOUT_NAMES, WINAMP_WINDOW_IDS } from '../winamp/layout';
import { hasWindow } from './features';
import {
  WINDOW_STATE_VALUES,
  type LayoutDefinitionCatalogs,
} from './layout-definition';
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

export interface WeatherSourceCapability {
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
  weatherSources: WeatherSourceCapability[];
  weatherSourceIds: string[];
  surferIntervals: number[];
}

export interface CapabilityManifest {
  schemaVersion: string;
  apiVersion: string;
  actions: Record<string, ActionCapability>;
  catalogs: CapabilityCatalogs;
  layoutDefinitionSchema: JsonSchema;
}

export interface CapabilitySchemas {
  WINDOW_ID: JsonSchema;
  POP_UP_ID: JsonSchema;
  WINAMP_WINDOW_ID: JsonSchema;
  WINAMP_LAYOUT: JsonSchema;
  PRESET_NAME: JsonSchema;
  STATION_SLUG: JsonSchema;
  WEATHER_SOURCE_ID: JsonSchema;
  SURFER_INTERVAL: JsonSchema;
  layoutDefinition: JsonSchema;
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

/** Feature catalogs shared by layout validation and the capability manifest. */
export function featureCatalogs(
  features: readonly Feature[],
): LayoutDefinitionCatalogs {
  return {
    featureIds: features.map((feature) => externalFeatureId(feature.id)),
    managedWindowIds: features
      .filter(hasWindow)
      .map((feature) => externalFeatureId(feature.id)),
  };
}

/** The full manifest catalog set, derived from live registries and static tables. */
export function capabilityCatalogs(
  features: readonly Feature[],
  popUpViews: Readonly<Partial<Record<number, unknown>>>,
): CapabilityCatalogs {
  const { featureIds, managedWindowIds } = featureCatalogs(features);
  return {
    featureIds: [...featureIds],
    managedWindowIds: [...managedWindowIds],
    popUpIds: Object.keys(popUpViews).map((id) =>
      externalFeatureId(Number(id) as FeatureId),
    ),
    winampWindowIds: [...WINAMP_WINDOW_IDS],
    presets: Object.keys(LAYOUT_PRESETS),
    stations: Stations.stations.map((station) => ({
      slug: station.slug,
      artist: station.metaData?.artist ?? null,
      title: station.metaData?.title ?? null,
    })),
    weatherSources: WEATHER_SOURCES.map((source: WeatherSource) => ({
      id: source.id,
      displayName: source.displayName,
      acceptsLocationParam: source.acceptsLocationParam,
    })),
    weatherSourceIds: WEATHER_SOURCES.map((source) => source.id),
    surferIntervals: [...AUTO_SURF_INTERVALS],
  };
}

/** Builds every action and layout schema from one catalog snapshot. */
export function createCapabilitySchemas(
  catalogs: CapabilityCatalogs,
): CapabilitySchemas {
  const winampIds = catalogs.winampWindowIds;
  const pointSchema: JsonSchema = {
    type: 'object',
    required: ['x', 'y'],
    properties: { x: { type: 'number' }, y: { type: 'number' } },
  };
  const winampPositionMapSchema: JsonSchema = {
    type: 'object',
    additionalProperties: false,
    properties: Object.fromEntries(winampIds.map((id) => [id, pointSchema])),
  };
  const winampLayoutSchema: JsonSchema = {
    anyOf: [
      { type: 'string', enum: [...WINAMP_LAYOUT_NAMES] },
      winampPositionMapSchema,
    ],
  };
  const windowIdSchema = enumSchema(catalogs.managedWindowIds);
  const popUpIdSchema = enumSchema(catalogs.popUpIds);
  const winampWindowIdSchema = enumSchema(winampIds);
  const presetNameSchema = enumSchema(catalogs.presets);
  const stationSlugSchema = enumSchema(
    catalogs.stations.map((station) => station.slug),
  );
  const weatherSourceIdSchema = enumSchema(catalogs.weatherSourceIds);
  const surferIntervalSchema = enumSchema(catalogs.surferIntervals);
  const windowStateSchema: JsonSchema = {
    type: 'string',
    enum: [...WINDOW_STATE_VALUES],
  };
  const layoutDefinitionSchema: JsonSchema = {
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
            id: windowIdSchema,
            state: windowStateSchema,
            action: windowStateSchema,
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
                  winampIds.map((id) => [id, { type: 'boolean' }]),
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
          app: weatherSourceIdSchema,
          location: { type: 'string' },
        },
      },
      surfer: {
        type: 'object',
        additionalProperties: false,
        properties: {
          autoSurf: { type: 'boolean' },
          interval: surferIntervalSchema,
          intervalMinutes: surferIntervalSchema,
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
  return {
    WINDOW_ID: windowIdSchema,
    POP_UP_ID: popUpIdSchema,
    WINAMP_WINDOW_ID: winampWindowIdSchema,
    WINAMP_LAYOUT: winampLayoutSchema,
    PRESET_NAME: presetNameSchema,
    STATION_SLUG: stationSlugSchema,
    WEATHER_SOURCE_ID: weatherSourceIdSchema,
    SURFER_INTERVAL: surferIntervalSchema,
    layoutDefinition: layoutDefinitionSchema,
  };
}

export function buildCapabilities(
  descriptors: readonly ActionDescriptor[],
  catalogs: CapabilityCatalogs,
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
    catalogs,
    layoutDefinitionSchema: createCapabilitySchemas(catalogs).layoutDefinition,
  };
}
