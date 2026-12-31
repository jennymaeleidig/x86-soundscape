/** The JSON-Schema subset the capability manifest publishes. */
export type JsonSchema = Record<string, unknown>;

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
