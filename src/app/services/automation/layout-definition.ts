import { isRecord } from '../guards';
import { BOUNDS_SCHEMA, type JsonSchema } from './schema';
import {
  validateWinampLayout,
  validateWinampWindowId,
  type WinampLayout,
  type WinampPositionMap,
  type WinampWindowId,
} from '../winamp/layout';
import type { WindowBounds } from '../window/window.bounds';
import { validateBounds } from './validation';
import { WEATHER_SOURCES } from '../weather-star/weather-sources';
import {
  autoSurfIntervalErrorMessage,
  isAutoSurfInterval,
} from '../surfer/surfer.service';

/** How a managed Window is treated by a layout directive. */
export type LayoutWindowState = 'open' | 'close' | 'show' | 'hide';

/** Declarative spellings accepted for a Window directive's state. */
export type LayoutWindowStateInput =
  LayoutWindowState | 'closed' | 'hidden' | 'shown';

export interface LayoutWindowDefinition {
  /** Lowercase external Feature id of a Window-bearing Feature. */
  id: string;
  /** Defaults to `open`. `hide` never mounts a closed Window. */
  state?: LayoutWindowStateInput;
  /** Alias for `state`; supply at most one of the two. */
  action?: LayoutWindowStateInput;
  /** Absolute desktop-relative pixels; omitted fields keep their current value. */
  bounds?: WindowBounds;
}

export interface LayoutWinampDefinition {
  /** Per-window open state; omitted Winamp windows are left unchanged. */
  windows?: Partial<Record<WinampWindowId, boolean>>;
  /** Named stack, centered stack, or an absolute partial position map. */
  layout?: WinampLayout;
  /** Alias for `layout`; supply at most one of the two. */
  positions?: WinampLayout;
}

/** A layout's Winamp section, or a bare layout shorthand. */
export type LayoutWinampInput = LayoutWinampDefinition | WinampLayout;

export interface LayoutWeatherDefinition {
  app?: string;
  location?: string;
}

export interface LayoutSurferDefinition {
  autoSurf?: boolean;
  /** Alias for `intervalMinutes`; supply at most one of the two. */
  interval?: number;
  intervalMinutes?: number;
}

export interface LayoutAmbienceDefinition {
  playing?: boolean;
  muted?: boolean;
  /** Clamped to the Ambience level range when applied. */
  volume?: number;
}

/**
 * One declarative layout. When `windows` is present, omitted managed Windows
 * are closed unless `unlistedWindows` is `'keep'`; when `windows` is absent,
 * managed Windows are left untouched. Omitted bounds and omitted fields in the
 * other sections leave their current values unchanged.
 */
export interface LayoutDefinition {
  windows?: readonly LayoutWindowDefinition[];
  unlistedWindows?: 'close' | 'keep';
  winamp?: LayoutWinampInput;
  weather?: LayoutWeatherDefinition;
  surfer?: LayoutSurferDefinition;
  ambience?: LayoutAmbienceDefinition;
}

export interface LayoutDefinitionCatalogs {
  /** Every Feature's lowercase external id. */
  featureIds: readonly string[];
  /** Lowercase external ids of Feature values that open a Window. */
  managedWindowIds: readonly string[];
}

interface NormalizedWindowDefinition {
  id: string;
  state: LayoutWindowState;
  bounds?: WindowBounds;
}

interface NormalizedWinampDefinition {
  windows?: Partial<Record<WinampWindowId, boolean>>;
  layout?: WinampLayout;
}

interface NormalizedSurferDefinition {
  autoSurf?: boolean;
  intervalMinutes?: number;
}

export interface NormalizedLayoutDefinition {
  windows?: NormalizedWindowDefinition[];
  unlistedWindows: 'close' | 'keep';
  winamp?: NormalizedWinampDefinition;
  weather?: LayoutWeatherDefinition;
  surfer?: NormalizedSurferDefinition;
  ambience?: LayoutAmbienceDefinition;
}

const WEATHER_SOURCE_ID_SET: ReadonlySet<string> = new Set(
  WEATHER_SOURCES.map((source) => source.id),
);

export const WINDOW_STATES: Readonly<
  Record<LayoutWindowStateInput, LayoutWindowState>
> = {
  open: 'open',
  close: 'close',
  closed: 'close',
  show: 'show',
  shown: 'show',
  hide: 'hide',
  hidden: 'hide',
};

export const WINDOW_STATE_VALUES = Object.keys(
  WINDOW_STATES,
) as readonly LayoutWindowStateInput[];

const DEFINITION_FIELDS = [
  'windows',
  'unlistedWindows',
  'winamp',
  'weather',
  'surfer',
  'ambience',
] as const;
const WINDOW_FIELDS = ['id', 'state', 'action', 'bounds'] as const;
const WINAMP_FIELDS = ['windows', 'layout', 'positions'] as const;
const WEATHER_FIELDS = ['app', 'location'] as const;
const SURFER_FIELDS = ['autoSurf', 'interval', 'intervalMinutes'] as const;
const AMBIENCE_FIELDS = ['playing', 'muted', 'volume'] as const;
const UNLISTED_WINDOW_VALUES = ['close', 'keep'] as const;

const DEFINITION_KEYS = new Set<string>(DEFINITION_FIELDS);
const WINDOW_KEYS = new Set<string>(WINDOW_FIELDS);
const WINAMP_KEYS = new Set<string>(WINAMP_FIELDS);
const WEATHER_KEYS = new Set<string>(WEATHER_FIELDS);
const SURFER_KEYS = new Set<string>(SURFER_FIELDS);
const AMBIENCE_KEYS = new Set<string>(AMBIENCE_FIELDS);

function fail(action: string, message: string): never {
  throw new Error(`${action}: ${message}`);
}

function requireRecord(
  value: unknown,
  action: string,
  label: string,
): Record<string, unknown> {
  if (!isRecord(value)) fail(action, `${label} must be an object`);
  return value;
}

function rejectUnknownKeys(
  value: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  action: string,
  label: string,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) fail(action, `${label} has unknown field "${key}"`);
  }
}

function parseWindowState(
  value: unknown,
  action: string,
  id: string,
): LayoutWindowState {
  if (value === undefined) return 'open';
  if (typeof value !== 'string' || !(value in WINDOW_STATES)) {
    fail(action, `window "${id}" state must be one of open, close, show, hide`);
  }
  return WINDOW_STATES[value as LayoutWindowStateInput];
}

function parseWindows(
  value: unknown,
  action: string,
  catalogs: LayoutDefinitionCatalogs,
): NormalizedWindowDefinition[] {
  if (!Array.isArray(value)) fail(action, 'windows must be an array');
  const featureIds = new Set(catalogs.featureIds.map((id) => id.toLowerCase()));
  const managedIds = new Set(
    catalogs.managedWindowIds.map((id) => id.toLowerCase()),
  );
  const seen = new Set<string>();
  return value.map((raw, index) => {
    const label = `windows[${index}]`;
    const item = requireRecord(raw, action, label);
    rejectUnknownKeys(item, WINDOW_KEYS, action, label);
    if (typeof item['id'] !== 'string' || item['id'].length === 0) {
      fail(action, `${label}.id must be a non-empty string`);
    }
    const id = item['id'].toLowerCase();
    if (!featureIds.has(id)) fail(action, `Unknown Feature "${item['id']}"`);
    if (!managedIds.has(id)) {
      fail(action, `Feature "${id}" has no Window`);
    }
    if (seen.has(id)) fail(action, `duplicate Window directive "${id}"`);
    seen.add(id);
    if (item['state'] !== undefined && item['action'] !== undefined) {
      fail(action, `window "${id}" must not supply both state and action`);
    }
    const state = parseWindowState(item['state'] ?? item['action'], action, id);
    const bounds =
      item['bounds'] === undefined
        ? undefined
        : validateBounds(item['bounds'], action);
    return bounds === undefined ? { id, state } : { id, state, bounds };
  });
}

function parseWinamp(
  value: unknown,
  action: string,
): NormalizedWinampDefinition {
  if (
    value === 'top-left' ||
    value === 'center' ||
    (isRecord(value) && !Object.keys(value).some((key) => WINAMP_KEYS.has(key)))
  ) {
    return { layout: validateWinampLayout(value) };
  }
  const winamp = requireRecord(value, action, 'winamp');
  rejectUnknownKeys(winamp, WINAMP_KEYS, action, 'winamp');
  let windows: Partial<Record<WinampWindowId, boolean>> | undefined;
  if (winamp['windows'] !== undefined) {
    const rawWindows = requireRecord(
      winamp['windows'],
      action,
      'winamp.windows',
    );
    windows = {};
    for (const [key, rawOpen] of Object.entries(rawWindows)) {
      const windowId = validateWinampWindowId(key);
      if (typeof rawOpen !== 'boolean') {
        fail(action, `winamp.windows.${key} must be a boolean`);
      }
      windows[windowId] = rawOpen;
    }
  }
  const hasLayout = winamp['layout'] !== undefined;
  const hasPositions = winamp['positions'] !== undefined;
  if (hasLayout && hasPositions) {
    fail(action, 'winamp must not supply both layout and positions');
  }
  const rawLayout = hasLayout ? winamp['layout'] : winamp['positions'];
  const layout =
    rawLayout === undefined ? undefined : validateWinampLayout(rawLayout);
  return {
    ...(windows === undefined ? {} : { windows }),
    ...(layout === undefined ? {} : { layout }),
  };
}

function parseWeather(value: unknown, action: string): LayoutWeatherDefinition {
  const weather = requireRecord(value, action, 'weather');
  rejectUnknownKeys(weather, WEATHER_KEYS, action, 'weather');
  const app = weather['app'];
  if (app !== undefined) {
    if (typeof app !== 'string') {
      fail(action, 'weather.app must be a string');
    }
    if (!WEATHER_SOURCE_ID_SET.has(app)) {
      fail(action, `Unknown Weather source "${app}"`);
    }
  }
  const location = weather['location'];
  if (location !== undefined && typeof location !== 'string') {
    fail(action, 'weather.location must be a string');
  }
  return {
    ...(app === undefined ? {} : { app }),
    ...(location === undefined ? {} : { location }),
  };
}

function parseSurfer(
  value: unknown,
  action: string,
): NormalizedSurferDefinition {
  const surfer = requireRecord(value, action, 'surfer');
  rejectUnknownKeys(surfer, SURFER_KEYS, action, 'surfer');
  const autoSurf = surfer['autoSurf'];
  if (autoSurf !== undefined && typeof autoSurf !== 'boolean') {
    fail(action, 'surfer.autoSurf must be a boolean');
  }
  const intervalMinutes = surfer['intervalMinutes'];
  const interval = surfer['interval'];
  if (intervalMinutes !== undefined && interval !== undefined) {
    fail(action, 'surfer must not supply both interval and intervalMinutes');
  }
  const rawInterval = intervalMinutes ?? interval;
  let normalizedInterval: number | undefined;
  if (rawInterval !== undefined) {
    if (!isAutoSurfInterval(rawInterval)) {
      throw new RangeError(
        `${action}: ${autoSurfIntervalErrorMessage(rawInterval)}`,
      );
    }
    normalizedInterval = rawInterval;
  }
  return {
    ...(autoSurf === undefined ? {} : { autoSurf }),
    ...(normalizedInterval === undefined
      ? {}
      : { intervalMinutes: normalizedInterval }),
  };
}

function parseAmbience(
  value: unknown,
  action: string,
): LayoutAmbienceDefinition {
  const ambience = requireRecord(value, action, 'ambience');
  rejectUnknownKeys(ambience, AMBIENCE_KEYS, action, 'ambience');
  const playing = ambience['playing'];
  if (playing !== undefined && typeof playing !== 'boolean') {
    fail(action, 'ambience.playing must be a boolean');
  }
  const muted = ambience['muted'];
  if (muted !== undefined && typeof muted !== 'boolean') {
    fail(action, 'ambience.muted must be a boolean');
  }
  const volume = ambience['volume'];
  if (
    volume !== undefined &&
    (typeof volume !== 'number' || !Number.isFinite(volume))
  ) {
    fail(action, 'ambience.volume must be a finite number');
  }
  return {
    ...(playing === undefined ? {} : { playing }),
    ...(muted === undefined ? {} : { muted }),
    ...(volume === undefined ? {} : { volume }),
  };
}

/** Validates an entire layout definition before any of it is applied. */
export function parseLayoutDefinition(
  value: unknown,
  catalogs: LayoutDefinitionCatalogs,
  action = 'applyLayout',
): NormalizedLayoutDefinition {
  const definition = requireRecord(value, action, 'layout definition');
  rejectUnknownKeys(definition, DEFINITION_KEYS, action, 'layout definition');
  const unlisted = definition['unlistedWindows'];
  if (unlisted !== undefined && unlisted !== 'close' && unlisted !== 'keep') {
    fail(action, 'unlistedWindows must be "close" or "keep"');
  }
  const windows =
    definition['windows'] === undefined
      ? undefined
      : parseWindows(definition['windows'], action, catalogs);
  const winamp =
    definition['winamp'] === undefined
      ? undefined
      : parseWinamp(definition['winamp'], action);
  const weather =
    definition['weather'] === undefined
      ? undefined
      : parseWeather(definition['weather'], action);
  const surfer =
    definition['surfer'] === undefined
      ? undefined
      : parseSurfer(definition['surfer'], action);
  const ambience =
    definition['ambience'] === undefined
      ? undefined
      : parseAmbience(definition['ambience'], action);
  return {
    ...(windows === undefined ? {} : { windows }),
    unlistedWindows: unlisted ?? 'close',
    ...(winamp === undefined ? {} : { winamp }),
    ...(weather === undefined ? {} : { weather }),
    ...(surfer === undefined ? {} : { surfer }),
    ...(ambience === undefined ? {} : { ambience }),
  };
}

/** Public type re-exports useful to consumers reading the manifest. */
export type { WinampLayout, WinampPositionMap, WinampWindowId };

/**
 * The published JSON Schema shapes that the layout grammar shares with the
 * action schemas, built once from one catalog snapshot.
 */
export interface LayoutSchemaParts {
  winampWindowIds: readonly string[];
  windowIdSchema: JsonSchema;
  winampLayoutSchema: JsonSchema;
  weatherSourceIdSchema: JsonSchema;
  surferIntervalSchema: JsonSchema;
}

export function layoutDefinitionSchema(parts: LayoutSchemaParts): JsonSchema {
  const winampIds = parts.winampWindowIds;
  const windowStateSchema: JsonSchema = {
    type: 'string',
    enum: [...WINDOW_STATE_VALUES],
  };
  return {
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
            id: parts.windowIdSchema,
            state: windowStateSchema,
            action: windowStateSchema,
            bounds: BOUNDS_SCHEMA,
          },
        },
      },
      unlistedWindows: {
        type: 'string',
        enum: [...UNLISTED_WINDOW_VALUES],
      },
      winamp: {
        anyOf: [
          parts.winampLayoutSchema,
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
              layout: parts.winampLayoutSchema,
              positions: parts.winampLayoutSchema,
            },
          },
        ],
      },
      weather: {
        type: 'object',
        additionalProperties: false,
        properties: {
          app: parts.weatherSourceIdSchema,
          location: { type: 'string' },
        },
      },
      surfer: {
        type: 'object',
        additionalProperties: false,
        properties: {
          autoSurf: { type: 'boolean' },
          interval: parts.surferIntervalSchema,
          intervalMinutes: parts.surferIntervalSchema,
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
}
