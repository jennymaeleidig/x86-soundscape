import { Injectable, inputBinding, outputBinding, signal } from '@angular/core';
import { PopUpComponent } from '../../components/pop-up/pop-up.component';
import { MountService, type MountHandle } from '../mount/mount';
import { FeatureId } from '../feature/feature';
import { POP_UP_VIEWS } from './pop-up.shapes';

/**
 * The Pop-up host. It owns one rule — at most one Pop-up open at a time — and
 * nothing else: it holds the handle of the one open Pop-up, and opening
 * another destroys the one it replaces. The component mounts straight into
 * the document body, so the host retains nothing but the handle: the mount
 * module appends the component's own element and takes exactly it away.
 */
@Injectable({
  providedIn: 'root',
})
export class PopUpService {
  private handle: MountHandle | undefined;
  private returnFocusTo: HTMLElement | null = null;
  private readonly active = signal<FeatureId | null>(null);

  /** The Feature whose Pop-up is open, or null — for automation snapshots. */
  readonly activeId = this.active.asReadonly();

  constructor(private readonly mount: MountService) {}

  /**
   * Mounts the Pop-up for the Feature into the document body, so it overlays
   * the page. The shape's content component is rendered the way the Window
   * host renders its Feature's content, with no data plumbing of its own.
   */
  open(id: FeatureId) {
    const view = POP_UP_VIEWS[id];
    if (!view) {
      throw new Error(`${FeatureId[id]} has no Pop-up view`);
    }

    if (this.handle) {
      const previous = this.handle;
      this.handle = undefined;
      previous.destroy();
    } else {
      this.returnFocusTo =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    }

    this.handle = this.mount.mount(PopUpComponent, document.body, [
      inputBinding('title', () => view.title),
      inputBinding('content', () => view.content),
      outputBinding('onClose', () => this.close()),
    ]);
    this.active.set(id);
  }

  /**
   * Dismisses the open Pop-up: the handle destroys the component, its view,
   * its DOM subtree and its document Escape listener, then restores focus to
   * the element that held focus before the Pop-up opened. Dismissing one that
   * is not open is nothing.
   */
  close() {
    this.active.set(null);
    if (!this.handle) return;

    const handle = this.handle;
    this.handle = undefined;
    const returnFocusTo = this.returnFocusTo;
    this.returnFocusTo = null;

    handle.destroy();

    if (returnFocusTo?.isConnected) {
      returnFocusTo.focus();
    }
  }
}
