import {
  Injectable,
  inputBinding,
  outputBinding,
  signal,
  type WritableSignal,
} from '@angular/core';
import { MountService, type MountHandle } from '../mount/mount';
import { WindowComponent } from '../../components/window/window.component';
import { DesktopBounds } from './desktop-bounds';
import { Options } from './window.options';
import { FeatureId } from '../feature/feature';
import {
  type WindowBounds,
  type WindowGeometry,
  type WindowSnapshot,
} from './window.bounds';

/** One open Window: what it was opened for, where it is mounted, how it goes away, and its geometry. */
interface OpenWindow {
  options: Options;
  mountedElement: HTMLElement;
  handle: MountHandle;
  explicitBounds: WritableSignal<WindowBounds>;
  measuredBounds: WritableSignal<WindowBounds>;
}

const BOUNDS_KEYS = ['x', 'y', 'w', 'h'] as const;

/** Keeps only the fields a caller actually supplied, so absent fields stay absent. */
function suppliedBounds(bounds?: WindowBounds): WindowBounds {
  const result: WindowBounds = {};
  if (!bounds) return result;
  for (const key of BOUNDS_KEYS) {
    if (bounds[key] !== undefined) result[key] = bounds[key];
  }
  return result;
}

/**
 * The Window host. It owns the cascade index, the at-most-one-Window-per-Feature
 * rule and the Active Window, and nothing else: membership of one ordered
 * collection *is* the open set, and the last entry *is* the Active Window, so
 * neither fact can drift from the other.
 *
 * It is also the source of truth for each open Window's geometry: explicit
 * programmatic overrides (seeded by open and written by setBounds and manual
 * drags) layered over measured live geometry (fed back by the Window itself).
 */
@Injectable({ providedIn: 'root' })
export class WindowService {
  private readonly windows: OpenWindow[] = [];
  private readonly stateVersion = signal(0);

  constructor(
    private readonly mount: MountService,
    private readonly bounds: DesktopBounds,
  ) {}

  /** How many Windows are open. The cascade offset depends on this and nothing else. */
  get openCount(): number {
    return this.windows.length;
  }

  /**
   * Opens the Feature's Window, or — when it is already open — raises it: the
   * same move a title-bar press makes, so a second activation brings the
   * Window to the front rather than opening a second one. Raising the
   * already-active Window is the identity.
   *
   * Optional bounds seed explicit fields; absent fields leave the cascade and
   * shape defaults untouched.
   */
  open(options: Options, bounds?: WindowBounds): void {
    if (this.isOpen(options.id)) {
      this.raise(options.id);
      return;
    }

    const target = this.bounds.element;
    if (!target) {
      throw new Error('The Desktop bounds are not published yet');
    }

    // The host mounts into one element of its own per Window, so the cascade
    // slot travels as a custom property on the element the host mounts into
    // and the Window itself needs no cascade member. The mount module creates
    // the component's own element inside this one, because Angular clears the
    // element it is handed as a host.
    const mountedElement = document.createElement('div');
    mountedElement.style.setProperty(
      '--cascade-n',
      String(this.windows.length),
    );
    target.append(mountedElement);

    const explicitBounds = signal<WindowBounds>(suppliedBounds(bounds));
    const measuredBounds = signal<WindowBounds>({});
    const open: OpenWindow = {
      options,
      mountedElement,
      handle: { destroy: () => undefined },
      explicitBounds,
      measuredBounds,
    };

    const handle = this.mount.mount(WindowComponent, mountedElement, [
      inputBinding('title', () => options.title),
      inputBinding('shape', () => options.window.shape),
      inputBinding('height', () => options.window.height),
      inputBinding('content', () => options.window.content),
      inputBinding('isActive', () => {
        this.stateVersion();
        return this.isActive(options.id);
      }),
      inputBinding('bounds', () => explicitBounds()),
      outputBinding('onActivate', () => this.raise(options.id)),
      outputBinding('onClose', () => this.close(options.id)),
      outputBinding('onBoundsMeasured', (measured: WindowBounds) =>
        this.reportMeasured(open, measured),
      ),
      outputBinding('onDragEnd', (position: { x: number; y: number }) =>
        this.commitDrag(open, position),
      ),
    ]);
    open.handle = handle;

    this.windows.push(open);
    this.stateVersion.update((version) => version + 1);
  }

  /** Sets the open Window's explicit bounds, merging absent fields from its geometry. */
  setBounds(id: FeatureId, bounds: WindowBounds): void {
    const open = this.find(id);
    if (!open) return;

    open.explicitBounds.update((current) => ({
      ...current,
      ...suppliedBounds(bounds),
    }));
  }

  /**
   * Reports every open Window in open-set order with its lowercase external id,
   * active flag, and resolved desktop-relative bounds.
   */
  listWindows(): WindowSnapshot[] {
    return this.windows.map((open) => ({
      id: FeatureId[open.options.id].toLowerCase(),
      active: this.isActive(open.options.id),
      bounds: this.effectiveBounds(open),
    }));
  }

  /**
   * Closes the Feature's Window: the handle destroys the component, its view,
   * its DOM subtree and its listeners, and the entry leaves the collection.
   * Closing the front Window therefore activates the most recently used
   * survivor, and closing the last Window leaves nothing active.
   */
  close(id: FeatureId): void {
    const index = this.indexOf(id);
    if (index < 0) return;

    const [open] = this.windows.splice(index, 1);
    open.handle.destroy();
    open.mountedElement.remove();
    this.stateVersion.update((version) => version + 1);
  }

  /**
   * Brings an open Window to the front by moving its entry to the end of the
   * collection. State only: no re-parenting and no geometry. Raising the
   * already-active Window is the identity.
   */
  raise(id: FeatureId): void {
    const index = this.indexOf(id);
    if (index < 0 || index === this.windows.length - 1) return;

    const [open] = this.windows.splice(index, 1);
    this.windows.push(open);
    this.stateVersion.update((version) => version + 1);
  }

  /** Whether the Window belongs to the last entry, which is the Active Window. */
  isActive(id: FeatureId): boolean {
    return this.windows.at(-1)?.options.id === id;
  }

  private find(id: FeatureId): OpenWindow | undefined {
    return this.windows.find((open) => open.options.id === id);
  }

  private isOpen(id: FeatureId): boolean {
    return this.windows.some((open) => open.options.id === id);
  }

  private indexOf(id: FeatureId): number {
    return this.windows.findIndex((open) => open.options.id === id);
  }

  private effectiveBounds(open: OpenWindow): WindowGeometry {
    const measured = open.measuredBounds();
    const explicit = open.explicitBounds();
    return {
      x: explicit.x ?? measured.x ?? 0,
      y: explicit.y ?? measured.y ?? 0,
      w: explicit.w ?? measured.w ?? 0,
      h: explicit.h ?? measured.h ?? 0,
    };
  }

  /** Manual drags commit the observed final position into explicit bounds. */
  private commitDrag(
    open: OpenWindow,
    position: { x: number; y: number },
  ): void {
    if (Number.isFinite(position.x) && Number.isFinite(position.y)) {
      open.explicitBounds.update((current) => ({
        ...current,
        x: position.x,
        y: position.y,
      }));
      open.measuredBounds.update((current) => ({
        ...current,
        x: position.x,
        y: position.y,
      }));
    }
  }

  /**
   * The Window's live geometry feeds the measured record. If the listener
   * manually resizes an explicitly sized Window, the new measured size also
   * updates that explicit field so later change detection and inspection keep
   * the listener's size instead of reverting to the old programmatic one.
   */
  private reportMeasured(open: OpenWindow, measured: WindowBounds): void {
    const nextMeasured = suppliedBounds(measured);
    open.measuredBounds.update((current) => ({ ...current, ...nextMeasured }));

    const explicit = open.explicitBounds();
    const nextExplicit: WindowBounds = { ...explicit };
    let changed = false;
    for (const key of ['w', 'h'] as const) {
      const value = nextMeasured[key];
      if (
        value !== undefined &&
        value > 0 &&
        explicit[key] !== undefined &&
        explicit[key] !== value
      ) {
        nextExplicit[key] = value;
        changed = true;
      }
    }
    if (changed) open.explicitBounds.set(nextExplicit);
  }
}
