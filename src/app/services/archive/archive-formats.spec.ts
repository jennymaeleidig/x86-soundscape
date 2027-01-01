import { ACCEPTED_VIDEO_FORMATS } from './archive-formats';

describe('ACCEPTED_VIDEO_FORMATS', () => {
  it('includes all browser-playable video formats', () => {
    expect(ACCEPTED_VIDEO_FORMATS).toContain('h.264');
    expect(ACCEPTED_VIDEO_FORMATS).toContain('h.264 IA');
    expect(ACCEPTED_VIDEO_FORMATS).toContain('h.264 720P');
    expect(ACCEPTED_VIDEO_FORMATS).toContain('MPEG4');
    expect(ACCEPTED_VIDEO_FORMATS).toContain('WebM');
  });

  it('excludes Ogg Video to prevent silent 404 failures on Chrome and Safari', () => {
    expect(ACCEPTED_VIDEO_FORMATS).not.toContain('Ogg Video');
  });
});
