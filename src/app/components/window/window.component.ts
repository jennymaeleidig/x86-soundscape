import {
  Component,
  ElementRef,
  EventEmitter,
  Output,
  ViewChild,
  type Type,
  ChangeDetectionStrategy,
  AfterViewInit,
  OnDestroy,
  computed,
  input,
} from '@angular/core';
import { CdkDrag, CdkDragEnd, CdkDragHandle } from '@angular/cdk/drag-drop';
import { NgClass, NgComponentOutlet, NgStyle } from '@angular/common';
import {
  type WindowBounds,
  type WindowGeometry,
} from '../../services/window/window.bounds';

/**
 * One chrome in front of a given title, shape and content. It injects nothing
 * and knows nothing about Features: everything it needs arrives as an input,
 * and its whole conversation with its host is `isActive`, `visible`,
 * `onActivate`, `onClose`, the bounds it renders, and the geometry it reports
 * back.
 */
@Component({
  selector: 'app-window',
  standalone: true,
  imports: [CdkDrag, CdkDragHandle, NgClass, NgComponentOutlet, NgStyle],
  templateUrl: './window.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './window.component.css',
})
export class WindowComponent implements AfterViewInit, OnDestroy {
  /** Printed exactly as given. */
  readonly title = input.required<string>();

  /** Which of the two frames to build. */
  readonly shape = input.required<'text' | 'embed'>();

  /** The `text` shape's fractional height. */
  readonly height = input<string>();

  /** The component rendered once into the pane. */
  readonly content = input.required<Type<unknown>>();

  readonly isActive = input(false);

  /** Whether the Window is rendered; false hides it without unmounting its content. */
  readonly visible = input(true);

  /** Explicit pixel bounds only: absent fields keep the cascade and shape defaults. */
  readonly bounds = input<WindowBounds>();

  @Output() readonly onActivate = new EventEmitter<void>();
  @Output() readonly onClose = new EventEmitter<void>();
  @Output() readonly onBoundsMeasured = new EventEmitter<WindowBounds>();
  @Output() readonly onDragEnd = new EventEmitter<{ x: number; y: number }>();

  @ViewChild('frame', { static: true })
  private frame!: ElementRef<HTMLElement>;

  private resizeObserver?: ResizeObserver;

  readonly frameStyles = computed<Record<string, string>>(() => {
    const bounds = this.bounds() ?? {};
    const styles: Record<string, string> = {};
    if (bounds.x !== undefined) styles['left'] = `${bounds.x}px`;
    if (bounds.y !== undefined) styles['top'] = `${bounds.y}px`;
    if (bounds.w !== undefined) styles['width'] = `${bounds.w}px`;
    if (bounds.h !== undefined) {
      styles['height'] = `${bounds.h}px`;
    } else if (this.shape() === 'text' && this.height() !== undefined) {
      styles['height'] = this.height()!;
    }
    return styles;
  });

  readonly hasExplicitWidth = computed(() => this.bounds()?.w !== undefined);

  ngAfterViewInit(): void {
    this.reportMeasured();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.reportMeasured());
      this.resizeObserver.observe(this.frame.nativeElement);
    }
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
  }

  /**
   * The CDK free-drag position is a transient transform. Commit the final
   * desktop-relative position to the host and clear the transform so the next
   * change detection renders at the committed left/top without an offset.
   */
  onDragEnded(event: CdkDragEnd): void {
    const position = this.measure();
    this.onDragEnd.emit({ x: position.x, y: position.y });
    event.source.reset();
  }

  private reportMeasured(): void {
    if (!this.visible()) return;
    this.onBoundsMeasured.emit(this.measure());
  }

  private measure(): WindowGeometry {
    const frame = this.frame.nativeElement;
    const rect = frame.getBoundingClientRect();
    const desktop = frame.closest('.desktop-bounds')?.getBoundingClientRect();
    return {
      x: Math.round(rect.left - (desktop?.left ?? 0)),
      y: Math.round(rect.top - (desktop?.top ?? 0)),
      w: Math.round(rect.width),
      h: Math.round(rect.height),
    };
  }
}
