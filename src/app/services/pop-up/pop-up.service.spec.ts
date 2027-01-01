import type { Mock } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { PopUpService } from './pop-up.service';
import { MountService } from '../mount/mount';
import { FeatureId } from '../feature/feature';
import { announcements } from '../../components/announcements/announcements';

describe('PopUpService', () => {
  describe('with the real mount module', () => {
    let service: PopUpService;

    beforeEach(() => {
      TestBed.configureTestingModule({});
      service = TestBed.inject(PopUpService);
    });

    afterEach(() => {
      service.close();
      document
        .querySelectorAll('app-pop-up')
        .forEach((element) => element.remove());
      vi.restoreAllMocks();
    });

    /** A mounted view shows in the DOM only once change detection runs. */
    const open = (id: FeatureId) => {
      service.open(id);
      TestBed.inject(ApplicationRef).tick();
    };

    const popUp = (): Element | null =>
      document.body.querySelector('app-pop-up');

    /** Presses Escape on the document, as the user does. */
    const pressEscape = () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      TestBed.inject(ApplicationRef).tick();
    };

    it('mounts the Pop-up into the document body, so it overlays the page', () => {
      open(FeatureId.About);

      expect(popUp()).not.toBeNull();
    });

    it("mounts the Feature's own content component, the way the Window host does", () => {
      open(FeatureId.About);

      expect(popUp()?.querySelector('app-about')).not.toBeNull();
    });

    it('shows the About text under its own heading', () => {
      open(FeatureId.About);

      const text = popUp()?.textContent ?? '';
      expect(text).toContain('About');
      expect(text).toContain('x86 Soundscape');
    });

    it('shows only the latest announcement, from the same list the Window shows', () => {
      open(FeatureId.Announcements);

      const popUpText = popUp()?.textContent ?? '';
      const [latest, previous] = announcements;
      expect(popUpText).toContain('Latest');
      expect(popUpText).toContain(latest.title);
      expect(popUpText).toContain(latest.msg);
      expect(popUpText).not.toContain(previous.title);
    });

    it('the OK button dismisses it', () => {
      open(FeatureId.About);

      const ok = Array.from(popUp()?.querySelectorAll('button') ?? []).find(
        (button) => button.textContent?.trim() === 'OK',
      );
      ok?.click();
      TestBed.inject(ApplicationRef).tick();

      expect(popUp()).toBeNull();
    });

    it('a backdrop click dismisses it', () => {
      open(FeatureId.About);

      popUp()?.firstElementChild?.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
      TestBed.inject(ApplicationRef).tick();

      expect(popUp()).toBeNull();
    });

    it('Escape dismisses it, and a later Escape runs nothing of the dismissed Pop-up', () => {
      open(FeatureId.About);

      pressEscape();
      expect(popUp()).toBeNull();

      const close = vi.spyOn(service, 'close');
      pressEscape();
      expect(close).not.toHaveBeenCalled();
    });

    it('publishes the active Pop-up Feature id, or null when none is open', () => {
      expect(service.activeId()).toBeNull();

      open(FeatureId.About);
      expect(service.activeId()).toBe(FeatureId.About);

      open(FeatureId.Announcements);
      expect(service.activeId()).toBe(FeatureId.Announcements);

      service.close();
      expect(service.activeId()).toBeNull();
    });

    it('clears the active id when the Pop-up dismisses itself', () => {
      open(FeatureId.About);

      pressEscape();

      expect(service.activeId()).toBeNull();
    });

    it('a close destroys the component and its DOM', () => {
      open(FeatureId.About);
      service.close();

      expect(popUp()).toBeNull();
    });
  });

  describe('with the mount module mocked, for the at-most-one rule', () => {
    let destroy: Mock;
    let mount: Mock;
    let service: PopUpService;

    beforeEach(() => {
      destroy = vi.fn();
      mount = vi.fn().mockReturnValue({ destroy });

      TestBed.configureTestingModule({
        providers: [{ provide: MountService, useValue: { mount } }],
      });
      service = TestBed.inject(PopUpService);
    });

    it('keeps at most one Pop-up open: opening another destroys the one it replaces', () => {
      service.open(FeatureId.About);
      service.open(FeatureId.Announcements);

      expect(mount).toHaveBeenCalledTimes(2);
      expect(destroy).toHaveBeenCalledTimes(1);
    });

    it('a close destroys the handle, and nothing is left to close again', () => {
      service.open(FeatureId.About);
      service.close();
      service.close();

      expect(destroy).toHaveBeenCalledTimes(1);
    });

    it('ignores a close when no Pop-up is open', () => {
      service.close();

      expect(destroy).not.toHaveBeenCalled();
    });

    it('throws when opening a Feature with no Pop-up view', () => {
      expect(() => service.open(FeatureId.Weather)).toThrow(
        'Weather has no Pop-up view',
      );

      expect(mount).not.toHaveBeenCalled();
      expect(service.activeId()).toBeNull();
    });

    it('throws for an unsupported FeatureId before closing an already-open Pop-up or clearing activeId', () => {
      service.open(FeatureId.About);

      expect(() => service.open(FeatureId.Weather)).toThrow(
        'Weather has no Pop-up view',
      );

      expect(mount).toHaveBeenCalledTimes(1);
      expect(destroy).not.toHaveBeenCalled();
      expect(service.activeId()).toBe(FeatureId.About);
    });
  });
});
