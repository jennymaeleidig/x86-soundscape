import { externalFeatureId, type Feature, type WindowDescription } from '../feature/feature';
import type { FeatureRegistry } from '../feature/feature-registry';
import type { Options } from '../window/window.options';

type WindowFeature = Feature & { window: WindowDescription };

export function hasWindow(feature: Feature): feature is WindowFeature {
  return feature.window !== undefined;
}

export function windowOptions(feature: WindowFeature): Options {
  return { id: feature.id, title: feature.title, window: feature.window };
}

export function findFeature(
  features: FeatureRegistry,
  id: unknown,
  action: string,
): Feature {
  if (typeof id !== 'string') {
    throw new Error(`${action}: Feature id must be a string`);
  }
  const name = id.toLowerCase();
  const feature = features.features.find(
    (candidate) => externalFeatureId(candidate.id) === name,
  );
  if (!feature) {
    throw new Error(`Unknown Feature "${id}"`);
  }
  return feature;
}

export function windowFeature(
  features: FeatureRegistry,
  id: unknown,
  action: string,
): WindowFeature {
  const feature = findFeature(features, id, action);
  if (!hasWindow(feature)) {
    throw new Error(
      `Feature "${externalFeatureId(feature.id)}" has no Window`,
    );
  }
  return feature;
}
