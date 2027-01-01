import { TestBed } from '@angular/core/testing';

import { announcements } from './announcements';
import { AnnouncementsComponent } from './announcements.component';

describe('AnnouncementsComponent', () => {
  it('renders every announcement it owns, with no Window around it', () => {
    const fixture = TestBed.createComponent(AnnouncementsComponent);

    fixture.detectChanges();

    const entries = fixture.nativeElement.querySelectorAll('.grid > div');
    expect(entries.length).toBe(announcements.length);
    announcements.forEach((entry, index) => {
      expect(entries[index].textContent).toContain(entry.title);
    });
    expect(fixture.nativeElement.querySelector('.window')).toBeNull();
  });
});
