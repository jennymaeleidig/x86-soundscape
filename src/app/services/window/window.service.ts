import {
  Injectable,
  computed,
  inputBinding,
  outputBinding,
  signal,
  type WritableSignal,
} from '@angular/core';
import { MountService, type MountHandle } from '../mount/mount';
import { WindowComponent } from '../../components/window/window.component';
import { DesktopBounds } from './desktop-bounds';
import { Options } from './window.options';
import { FeatureId, externalFeatureId } from '../feature/feature';
import {
  suppliedBounds,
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
  visible: WritableSignal<boolean>;
}

/** Rounding and subpixel layout can differ from an explicit bound by under a pixel. */
const MEASUREMENT_ROUNDING_TOLERANCE = 1;

/**
 * The Window host. It owns the cascade index, the at-most-one-Window-per-Feature
 * rule and the Active Window, and nothing else: membership of one ordered
 * collection *is* the open set, and the last visible entry *is* the Active
 * Window, so neither fact can drift from the other.
 *
 * It is also the source of truth for each open Window's geometry: explicit
 * programmatic overrides (seeded by open and written by setBounds and manual
 * drags and resizes) layered over measured live geometry (fed back by the
 * Window itself).
 */
@Injectable({ providedIn: 'root' })
export class WindowService {
  private readonly openWindows = signal<readonly OpenWindow[]>([]);

  /**
   * The Active Window, or null when no visible Window is open: the last visible
   * entry in the open set, derived from the same signal the collection is
   * published through.
   */
  readonly activeWindow = computed<WindowSnapshot | null>(
    () => this.state().find((window) => window.active) ?? null,
  );

  /**
   * Every open Window, in open-set order, with its lowercase external id,
   * active flag, visibility and resolved bounds.
   */
  readonly state = computed<readonly WindowSnapshot[]>(() => {
    const active = this.visibleWindows().at(-1);
    return this.openWindows().map((open) => ({
      id: externalFeatureId(open.options.id),
      active: open === active,
      visible: open.visible(),
      bounds: this.effectiveBounds(open),
    }));
  });

  private readonly activeFeatureId = computed<FeatureId | null>(
    () => this.visibleWindows().at(-1)?.options.id ?? null,
  );

  constructor(
    private readonly mount: MountService,
    private readonly bounds: DesktopBounds,
  ) {}

  /** How many Windows are open. The cascade offset depends on this and nothing else. */
  get openCount(): number {
    return this.openWindows().length;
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
    const existing = this.find(options.id);
    if (existing) {
      if (bounds !== undefined) {
        this.setBounds(options.id, bounds);
      }
      existing.visible.set(true);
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
    mountedElement.style.setProperty('--cascade-n', String(this.openCount));
    target.append(mountedElement);

    const explicitBounds = signal<WindowBounds>(suppliedBounds(bounds));
    const measuredBounds = signal<WindowBounds>({});
    const open: OpenWindow = {
      options,
      mountedElement,
      handle: { destroy: () => undefined },
      explicitBounds,
      measuredBounds,
      visible: signal(true),
    };

    const handle = this.mount.mount(WindowComponent, mountedElement, [
      inputBinding('title', () => options.title),
      inputBinding('shape', () => options.window.shape),
      inputBinding('height', () => options.window.height),
      inputBinding('content', () => options.window.content),
      inputBinding('isActive', () => this.activeFeatureId() === options.id),
      inputBinding('visible', () => open.visible()),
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

    this.openWindows.update((windows) => [...windows, open]);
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
   * active flag, visibility, and resolved desktop-relative bounds.
   */
  listWindows(): WindowSnapshot[] {
    return this.state().map((window) => ({
      ...window,
      bounds: { ...window.bounds },
    }));
  }

  /**
   * Closes the Feature's Window: the handle destroys the component, its view,
   * its DOM subtree and its listeners, and the entry leaves the collection.
   * Closing the front Window therefore activates the most recently used
   * survivor, and closing the last Window leaves nothing active.
   */
  close(id: FeatureId): void {
    const windows = this.openWindows();
    const index = windows.findIndex((open) => open.options.id === id);
    if (index < 0) return;

    const open = windows[index];
    this.openWindows.set(windows.filter((_, at) => at !== index));
    open.handle.destroy();
    open.mountedElement.remove();
  }

  /** Hides an open Window without closing it or unmounting its content. */
  hide(id: FeatureId): void {
    this.find(id)?.visible.set(false);
  }

  /** Reveals a hidden open Window and raises it; showing a closed Window is a no-op. */
  show(id: FeatureId): void {
    const open = this.find(id);
    if (!open || open.visible()) return;
    open.visible.set(true);
    this.raise(id);
  }

  /**
   * Brings a visible open Window to the front by moving its entry to the end
   * of the collection. State only: no re-parenting and no geometry. Raising a
   * hidden or already-active Window is the identity.
   */
  raise(id: FeatureId): void {
    const windows = this.openWindows();
    const index = windows.findIndex((open) => open.options.id === id);
    if (
      index < 0 ||
      !windows[index].visible() ||
      index === windows.length - 1
    ) {
      return;
    }

    const next = [...windows];
    const [open] = next.splice(index, 1);
    next.push(open);
    this.openWindows.set(next);
  }

  /** Whether the Window is the last visible entry in openWindows, which is the Active Window. */
  isActive(id: FeatureId): boolean {
    return this.activeFeatureId() === id;
  }

  private find(id: FeatureId): OpenWindow | undefined {
    return this.openWindows().find((open) => open.options.id === id);
  }

  private visibleWindows(): OpenWindow[] {
    return this.openWindows().filter((open) => open.visible());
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
        ...position,
      }));
    }
  }

  /**
   * The Window's live geometry feeds the measured record. The first automatic
   * measurement is only a baseline and does not seed explicit bounds, so the
   * cascade and shape defaults stay in charge. After that, a real manual
   * resize moves the measurement past the rounding tolerance — including on a
   * Window opened with no explicit size — and commits the new width/height
   * into the explicit record so it survives later change detection. A
   * difference within a pixel is measurement rounding (or subpixel layout)
   * and keeps the programmatic explicit bound authoritative.
   */
  private reportMeasured(open: OpenWindow, measured: WindowBounds): void {
    const previousMeasured = open.measuredBounds();
    const nextMeasured = suppliedBounds(measured);
    open.measuredBounds.update((current) => ({ ...current, ...nextMeasured }));

    const explicit = open.explicitBounds();
    const nextExplicit: WindowBounds = { ...explicit };
    let changed = false;
    for (const key of ['w', 'h'] as const) {
      const value = nextMeasured[key];
      if (value === undefined || !Number.isFinite(value) || value <= 0) {
        continue;
      }
      const current = explicit[key];
      const previous = previousMeasured[key];
      const resized =
        current !== undefined
          ? Math.abs(value - current) >= MEASUREMENT_ROUNDING_TOLERANCE
          : previous !== undefined &&
            Math.abs(value - previous) >= MEASUREMENT_ROUNDING_TOLERANCE;
      if (resized) {
        nextExplicit[key] = value;
        changed = true;
      }
    }
    if (changed) open.explicitBounds.set(nextExplicit);
  }
}
