import { validateWinampLayout, validateWinampWindowId } from '../winamp/layout';
import {
  parseLayoutDefinition,
  type LayoutDefinitionCatalogs,
} from './layout-definition';
import {
  argSchema,
  BOUNDS_SCHEMA,
  BOOLEAN_SCHEMA,
  NUMBER_SCHEMA,
  STRING_SCHEMA,
  type JsonSchema,
} from './schema';
import { validateBounds } from './validation';

interface BaseArg {
  label: string;
  schema: JsonSchema;
}

export interface StringArg extends BaseArg {
  kind: 'string';
  optional?: boolean;
  skipEnum?: boolean;
  enumError?: (value: string) => string;
}

export interface BooleanArg extends BaseArg {
  kind: 'boolean';
}

export interface NumberArg extends BaseArg {
  kind: 'number';
  refine?: (value: number) => void;
}

export interface IntegerArg extends BaseArg {
  kind: 'integer';
}

export interface BoundsArg extends BaseArg {
  kind: 'bounds';
  optional?: boolean;
}

export interface WinampWindowIdArg extends BaseArg {
  kind: 'winampWindowId';
}

export interface WinampLayoutArg extends BaseArg {
  kind: 'winampLayout';
}

export interface LayoutDefinitionArg extends BaseArg {
  kind: 'layoutDefinition';
  catalogs: LayoutDefinitionCatalogs;
}

export interface ArgsArrayArg extends BaseArg {
  kind: 'argsArray';
}

export type ArgSpec =
  | StringArg
  | BooleanArg
  | NumberArg
  | IntegerArg
  | BoundsArg
  | WinampWindowIdArg
  | WinampLayoutArg
  | LayoutDefinitionArg
  | ArgsArrayArg;

export interface ActionArgsSpec<A extends unknown[]> {
  schema: JsonSchema;
  parse(rawArgs: readonly unknown[], action: string): A;
}

function parseArg(spec: ArgSpec, value: unknown, action: string): unknown {
  switch (spec.kind) {
    case 'string': {
      if (value === undefined && spec.optional) return undefined;
      if (typeof value !== 'string') {
        throw new Error(`${action}: ${spec.label} must be a string`);
      }
      const allowed = spec.schema['enum'];
      if (
        !spec.skipEnum &&
        Array.isArray(allowed) &&
        !allowed.includes(value)
      ) {
        throw new Error(
          spec.enumError?.(value) ??
            `${action}: ${spec.label} must be one of ${allowed.join(', ')}`,
        );
      }
      return value;
    }
    case 'boolean':
      if (typeof value !== 'boolean') {
        throw new Error(`${action}: ${spec.label} must be a boolean`);
      }
      return value;
    case 'number': {
      if (typeof value !== 'number') {
        throw new Error(`${action}: ${spec.label} must be a number`);
      }
      if (!Number.isFinite(value)) {
        throw new Error(`${action}: ${spec.label} must be a finite number`);
      }
      spec.refine?.(value);
      return value;
    }
    case 'integer':
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        throw new Error(`${action}: ${spec.label} must be an integer`);
      }
      return value;
    case 'bounds':
      if (value === undefined && spec.optional) return undefined;
      return validateBounds(value, action);
    case 'winampWindowId':
      return validateWinampWindowId(value);
    case 'winampLayout':
      return validateWinampLayout(value);
    case 'layoutDefinition':
      return parseLayoutDefinition(value, spec.catalogs, action);
    case 'argsArray':
      if (value === undefined) return undefined;
      if (!Array.isArray(value)) {
        throw new Error(`${action}: ${spec.label} must be an array`);
      }
      return value;
  }
}

/** Declares an action's whole argument contract once; both schema and parser derive from it. */
export function actionArgs<A extends unknown[]>(
  specs: readonly ArgSpec[],
  minItems = specs.length,
): ActionArgsSpec<A> {
  return {
    schema: argSchema(
      specs.map((spec) => spec.schema),
      minItems,
    ),
    parse(rawArgs, action): A {
      if (rawArgs.length > specs.length) {
        throw new Error(
          `${action}: expected at most ${specs.length} ${specs.length === 1 ? 'argument' : 'arguments'}, got ${rawArgs.length}`,
        );
      }
      return specs.map((spec, index) =>
        parseArg(spec, rawArgs[index], action),
      ) as A;
    },
  };
}

export function stringArg(
  label: string,
  schema: JsonSchema = STRING_SCHEMA,
  options: {
    optional?: boolean;
    skipEnum?: boolean;
    enumError?: (value: string) => string;
  } = {},
): StringArg {
  return { kind: 'string', label, schema, ...options };
}

export function optionalStringArg(
  label: string,
  schema: JsonSchema = STRING_SCHEMA,
): StringArg {
  return stringArg(label, schema, { optional: true });
}

export function booleanArg(
  label: string,
  schema: JsonSchema = BOOLEAN_SCHEMA,
): BooleanArg {
  return { kind: 'boolean', label, schema };
}

export function numberArg(
  label: string,
  schema: JsonSchema = NUMBER_SCHEMA,
  refine?: (value: number) => void,
): NumberArg {
  return { kind: 'number', label, schema, refine };
}

export function integerArg(label: string): IntegerArg {
  return { kind: 'integer', label, schema: { type: 'integer' } };
}

export function boundsArg(optional = false): BoundsArg {
  return { kind: 'bounds', label: 'bounds', schema: BOUNDS_SCHEMA, optional };
}

export function winampWindowIdArg(schema: JsonSchema): WinampWindowIdArg {
  return { kind: 'winampWindowId', label: 'Webamp window id', schema };
}

export function winampLayoutArg(schema: JsonSchema): WinampLayoutArg {
  return { kind: 'winampLayout', label: 'Winamp layout', schema };
}

export function layoutDefinitionArg(
  schema: JsonSchema,
  catalogs: LayoutDefinitionCatalogs,
): LayoutDefinitionArg {
  return {
    kind: 'layoutDefinition',
    label: 'layout definition',
    schema,
    catalogs,
  };
}

export function optionalArgsArrayArg(schema: JsonSchema): ArgsArrayArg {
  return { kind: 'argsArray', label: 'args', schema };
}

/** An argument-free action contract. */
export function noArgsSpec(): ActionArgsSpec<[]> {
  return actionArgs<[]>([]);
}
