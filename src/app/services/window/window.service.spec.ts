import type { Mock } from 'vitest';
import { Component, ChangeDetectionStrategy } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { WindowService } from './window.service';
import { MountService } from '../mount/mount';
import { WindowComponent } from '../../components/window/window.component';
import { DesktopBounds } from './desktop-bounds';
import { type Options } from './window.options';
import { FeatureId } from '../../services/feature/feature';

@Component({
  selector: 'app-window-host-stub',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: '',
})
class WindowStubContent {}

describe('WindowService', () => {
  let bounds: HTMLElement;
  let destroy: Mock;
  let mount: Mock;
  let service: WindowService;

  const optionsFor = (id: FeatureId, title: string): Options => ({
    id,
    title,
    window: { shape: 'text', height: '50%', content: WindowStubContent },
  });

  /** The cascade slots of the open Windows, in the order they were mounted. */
  const cascadeSlots = () =>
    Array.from(bounds.children).map((child) =>
      (child as HTMLElement).style.getPropertyValue('--cascade-n'),
    );

  /** The element the host mounted the Window into, for one mount call. */
  const mountedInto = (call: number): Element => mount.mock.calls[call][1];

  beforeEach(() => {
    bounds = document.createElement('div');
    destroy = vi.fn();
    mount = vi.fn(() => ({ destroy }));

    TestBed.configureTestingModule({
      providers: [
        { provide: MountService, useValue: { mount } },
        { provide: DesktopBounds, useValue: { element: bounds } },
      ],
    });
    service = TestBed.inject(WindowService);
  });

  it('mounts once when the same Feature is opened twice', () => {
    const options = optionsFor(FeatureId.About, 'About');

    service.open(options);
    service.open(options);

    expect(mount).toHaveBeenCalledTimes(1);
    expect(bounds.childElementCount).toBe(1);
  });

  it('opening an open Feature raises it instead: same entry, same geometry, now active', () => {
    service.open(optionsFor(FeatureId.About, 'About'));
    service.open(optionsFor(FeatureId.Weather, 'Weather'));

    service.open(optionsFor(FeatureId.About, 'About'));

    expect(mount).toHaveBeenCalledTimes(2); // no second Window opened
    expect(bounds.childElementCount).toBe(2); // no geometry change
    expect(service.isActive(FeatureId.About)).toBe(true);
  });

  it('opening an already-open Window with bounds merges them before raising it', () => {
    service.open(optionsFor(FeatureId.About, 'About'), {
      x: 12,
      y: 34,
      w: 320,
      h: 240,
    });
    service.open(optionsFor(FeatureId.Weather, 'Weather'), {
      x: 40,
      y: 50,
      w: 360,
      h: 480,
    });

    service.open(optionsFor(FeatureId.About, 'About'), { x: 1, y: 2 });

    expect(service.listWindows()).toEqual([
      {
        id: 'weather',
        active: false,
        visible: true,
        bounds: { x: 40, y: 50, w: 360, h: 480 },
      },
      {
        id: 'about',
        active: true,
        visible: true,
        bounds: { x: 1, y: 2, w: 320, h: 240 },
      },
    ]);
  });

  it('raising through open feeds the recency order, so closing the raised Window activates the survivor', () => {
    service.open(optionsFor(FeatureId.About, 'About'));
    service.open(optionsFor(FeatureId.Weather, 'Weather'));
    service.open(optionsFor(FeatureId.About, 'About'));

    service.close(FeatureId.About);

    expect(service.isActive(FeatureId.Weather)).toBe(true);
  });

  it('reactivating a Feature whose Window was closed opens a fresh Window, mounted afresh', () => {
    service.open(optionsFor(FeatureId.About, 'About'));
    service.open(optionsFor(FeatureId.Weather, 'Weather'));
    service.close(FeatureId.About);

    service.open(optionsFor(FeatureId.About, 'About'));

    expect(mount).toHaveBeenCalledTimes(3);
    // The cascade offset depends on how many Windows are open and nothing
    // else (the spec's invariant), so the reopened Window takes the slot its
    // position in the open set gives it.
    expect(cascadeSlots()).toEqual(['1', '1']);
  });

  it('keys on the identity, so two copies of one row still open once', () => {
    // The Desktop copies every row into its own position-carrying object, so
    // this pairs a row with its copy the way the Desktop hands them around.
    const copy = { id: FeatureId.About, title: 'About', x: 40, y: 80 };

    service.open(optionsFor(FeatureId.About, 'About'));
    service.open(optionsFor(copy.id, copy.title));

    expect(mount).toHaveBeenCalledTimes(1);
    expect(service.isActive(copy.id)).toBe(true);
  });

  it('mounts twice when two Features are opened', () => {
    service.open(optionsFor(FeatureId.About, 'About'));
    service.open(optionsFor(FeatureId.Weather, 'Weather'));

    expect(mount).toHaveBeenCalledTimes(2);
    expect(bounds.childElementCount).toBe(2);
    expect(service.openCount).toBe(2);
  });

  it('mounts the Window into the Desktop bounds, with the cascade slot on the element it mounts into', () => {
    service.open(optionsFor(FeatureId.About, 'About'));
    service.open(optionsFor(FeatureId.Weather, 'Weather'));

    expect(cascadeSlots()).toEqual(['0', '1']);
    expect(mount.mock.calls[0][0]).toBe(WindowComponent);
    expect(bounds.contains(mountedInto(0))).toBe(true);
    expect(bounds.contains(mountedInto(1))).toBe(true);
  });

  it('destroys the handle and removes the Window on close', () => {
    service.open(optionsFor(FeatureId.About, 'About'));

    service.close(FeatureId.About);

    expect(destroy).toHaveBeenCalledTimes(1);
    expect(bounds.childElementCount).toBe(0);
    expect(service.openCount).toBe(0);
  });

  it('closes the front Window onto the most recently used survivor', () => {
    service.open(optionsFor(FeatureId.About, 'About'));
    service.open(optionsFor(FeatureId.Visualizer, 'Visualizer'));
    service.open(optionsFor(FeatureId.Weather, 'Weather'));

    service.raise(FeatureId.About); // a title-bar press
    expect(service.isActive(FeatureId.About)).toBe(true);

    service.close(FeatureId.About);

    expect(service.isActive(FeatureId.Weather)).toBe(true);
    expect(service.isActive(FeatureId.Visualizer)).toBe(false);
  });

  it('leaves nothing active when the last Window closes', () => {
    service.open(optionsFor(FeatureId.About, 'About'));
    service.close(FeatureId.About);

    expect(service.isActive(FeatureId.About)).toBe(false);
    expect(service.isActive(FeatureId.Weather)).toBe(false);
  });

  it('raises by moving the entry and nothing else, and raising the active Window is the identity', () => {
    service.open(optionsFor(FeatureId.About, 'About'));
    service.open(optionsFor(FeatureId.Weather, 'Weather'));
    service.open(optionsFor(FeatureId.Visualizer, 'Visualizer'));

    service.raise(FeatureId.About);

    expect(service.openCount).toBe(3);
    expect(mount).toHaveBeenCalledTimes(3);
    expect(cascadeSlots()).toEqual(['0', '1', '2']);
    expect(service.isActive(FeatureId.About)).toBe(true);

    service.raise(FeatureId.About);

    expect(service.isActive(FeatureId.About)).toBe(true);
    expect(service.openCount).toBe(3);
  });

  it('hides an open Window without closing it and activates the most recently used visible survivor', () => {
    service.open(optionsFor(FeatureId.About, 'About'));
    service.open(optionsFor(FeatureId.Visualizer, 'Visualizer'));
    service.open(optionsFor(FeatureId.Weather, 'Weather'));

    service.hide(FeatureId.Weather);

    expect(mount).toHaveBeenCalledTimes(3);
    expect(bounds.childElementCount).toBe(3);
    expect(service.openCount).toBe(3);
    expect(service.isActive(FeatureId.Visualizer)).toBe(true);
    expect(service.isActive(FeatureId.Weather)).toBe(false);
    expect(service.listWindows()).toEqual([
      {
        id: 'about',
        active: false,
        visible: true,
        bounds: { x: 0, y: 0, w: 0, h: 0 },
      },
      {
        id: 'visualizer',
        active: true,
        visible: true,
        bounds: { x: 0, y: 0, w: 0, h: 0 },
      },
      {
        id: 'weather',
        active: false,
        visible: false,
        bounds: { x: 0, y: 0, w: 0, h: 0 },
      },
    ]);
  });

  it('shows a hidden Window at the front and ignores hide, show and raise on closed or hidden targets', () => {
    service.open(optionsFor(FeatureId.About, 'About'));
    service.open(optionsFor(FeatureId.Weather, 'Weather'));

    service.hide(FeatureId.Weather);
    service.raise(FeatureId.Weather);
    expect(service.isActive(FeatureId.About)).toBe(true);
    expect(service.listWindows()[1]).toMatchObject({
      id: 'weather',
      active: false,
      visible: false,
    });

    service.show(FeatureId.Weather);
    expect(service.isActive(FeatureId.Weather)).toBe(true);
    expect(service.listWindows()[1]).toMatchObject({
      id: 'weather',
      active: true,
      visible: true,
    });

    service.close(FeatureId.Weather);
    service.hide(FeatureId.Weather);
    service.show(FeatureId.Weather);
    expect(service.listWindows()).toHaveLength(1);
    expect(service.listWindows()[0].id).toBe('about');
    expect(mount).toHaveBeenCalledTimes(2);
  });

  it('leaves nothing active when every open Window is hidden', () => {
    service.open(optionsFor(FeatureId.About, 'About'));

    service.hide(FeatureId.About);

    expect(service.activeWindow()).toBeNull();
    expect(service.listWindows()[0]).toMatchObject({
      id: 'about',
      active: false,
      visible: false,
    });
    expect(service.openCount).toBe(1);
  });

  it('opening a hidden Window shows and raises it without remounting', () => {
    service.open(optionsFor(FeatureId.About, 'About'));
    service.open(optionsFor(FeatureId.Weather, 'Weather'));
    service.hide(FeatureId.About);

    service.open(optionsFor(FeatureId.About, 'About'));

    expect(mount).toHaveBeenCalledTimes(2);
    expect(service.isActive(FeatureId.About)).toBe(true);
    expect(service.listWindows()[1]).toMatchObject({
      id: 'about',
      active: true,
      visible: true,
    });
  });

  it('ignores a close for a Feature that has no Window open', () => {
    service.open(optionsFor(FeatureId.About, 'About'));

    service.close(FeatureId.Weather);

    expect(service.openCount).toBe(1);
    expect(destroy).not.toHaveBeenCalled();
  });

  it('lists open Windows with lowercase ids, active flag and explicit bounds', () => {
    service.open(optionsFor(FeatureId.About, 'About'), {
      x: 12,
      y: 34,
      w: 320,
      h: 240,
    });
    service.open(optionsFor(FeatureId.Weather, 'Weather'), {
      x: 40,
      y: 50,
      w: 360,
      h: 480,
    });

    expect(service.listWindows()).toEqual([
      {
        id: 'about',
        active: false,
        visible: true,
        bounds: { x: 12, y: 34, w: 320, h: 240 },
      },
      {
        id: 'weather',
        active: true,
        visible: true,
        bounds: { x: 40, y: 50, w: 360, h: 480 },
      },
    ]);
  });

  it('seeds partial bounds on open and merges partial setBounds from current geometry', () => {
    service.open(optionsFor(FeatureId.About, 'About'), {
      x: 12,
      y: 34,
      w: 320,
      h: 240,
    });

    service.setBounds(FeatureId.About, { w: 400 });
    expect(service.listWindows()[0].bounds).toEqual({
      x: 12,
      y: 34,
      w: 400,
      h: 240,
    });

    service.setBounds(FeatureId.About, { x: 5, h: 260 });
    expect(service.listWindows()[0].bounds).toEqual({
      x: 5,
      y: 34,
      w: 400,
      h: 260,
    });
  });

  it('keeps opening with a partial bounds object to only the named fields', () => {
    service.open(optionsFor(FeatureId.About, 'About'), { x: 12, w: 320 });

    expect(service.listWindows()[0].bounds).toEqual({
      x: 12,
      y: 0,
      w: 320,
      h: 0,
    });
  });

  it('treats setBounds on a closed Window as a no-op and does not leak bounds on reopen', () => {
    service.setBounds(FeatureId.About, { x: 12 });

    service.open(optionsFor(FeatureId.About, 'About'), { x: 12 });
    service.close(FeatureId.About);
    service.setBounds(FeatureId.About, { x: 99 });

    expect(service.listWindows()).toEqual([]);

    service.open(optionsFor(FeatureId.About, 'About'));
    expect(service.listWindows()[0].bounds).toEqual({
      x: 0,
      y: 0,
      w: 0,
      h: 0,
    });
  });

  it('publishes open and active Window state as readonly signals', () => {
    service.open(optionsFor(FeatureId.About, 'About'), { x: 1, y: 2 });
    service.open(optionsFor(FeatureId.Weather, 'Weather'), { x: 3, y: 4 });

    expect(service.state()).toEqual([
      {
        id: 'about',
        active: false,
        visible: true,
        bounds: { x: 1, y: 2, w: 0, h: 0 },
      },
      {
        id: 'weather',
        active: true,
        visible: true,
        bounds: { x: 3, y: 4, w: 0, h: 0 },
      },
    ]);
    expect(service.activeWindow()?.id).toBe('weather');

    service.raise(FeatureId.About);
    expect(service.activeWindow()?.id).toBe('about');
    expect(service.state().map((window) => [window.id, window.active])).toEqual(
      [
        ['weather', false],
        ['about', true],
      ],
    );

    service.close(FeatureId.About);
    expect(service.activeWindow()?.id).toBe('weather');
  });
});
