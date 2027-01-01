import { type Signal, type Type } from '@angular/core';

/**
 * The identity of a Feature. It is deliberately apart from the Feature value:
 * callers and wrappers (such as the Desktop's position-carrying objects) can
 * carry or reconstruct descriptors without relying on Feature object identity.
 * The identity is the key; the row is the value.
 */
export enum FeatureId {
  About,
  Announcements,
  Visualizer,
  Webamp,
  PlayRadio,
  Ambience,
  Weather,
}

/** The external lowercase name automation uses for a Feature. */
export function externalFeatureId(id: FeatureId): string {
  return FeatureId[id].toLowerCase();
}

/**
 * How a Feature's Applet looks: the icon it shows, its tooltip when it has one,
 * and its pressed state when the Applet acts as a toggle.
 */
export interface FeatureAppearance {
  icon: string;
  tooltip?: string;
  pressed?: boolean;
}

/**
 * The Window a Feature opens, described by the Feature itself: which of the two
 * frames the Window builds, the fractional height the `text` shape takes, and
 * the component rendered into its pane. A Window it cannot render is therefore
 * unrepresentable rather than an empty box.
 */
export interface WindowDescription {
  shape: 'text' | 'embed';
  height?: string;
  content: Type<unknown>;
}

/**
 * An actionable unit in the system: its identity, its title, how its Applet
 * looks, the Window it opens (if it has one) and what activating it does. A
 * Feature that opens a Window and a Feature that is an Action are the same kind
 * of thing — an Action is a row with no `window`.
 */
export interface Feature {
  id: FeatureId;
  title: string;
  appearance: Signal<FeatureAppearance>;
  window?: WindowDescription;
  activate(): void;
}
