import { TestBed } from '@angular/core/testing';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import {
  HttpErrorResponse,
  provideHttpClient,
  withXhr,
} from '@angular/common/http';

import { ArchiveService, type Video } from './archive.service';
import { CHANNELS } from './channels';
import {
  METADATA_URL,
  SEARCH_URL,
  flushCount,
  flushMetadata,
  flushPage,
} from '../../../testing/archive-http';

describe('ArchiveService', () => {
  let service: ArchiveService;
  let httpMock: HttpTestingController;

  /** A search doc with an item-level format array. */
  const doc = (identifier: string, formats: string[]) => ({
    identifier,
    format: formats,
  });

  /** Minimal metadata payload with a single playable file. */
  const metadataWith = (
    name: string,
    format: string,
    length: string,
    title = 'A Title',
    uploader = 'An Uploader',
  ) => ({
    metadata: { title, uploader },
    files: [{ name, format, length }],
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        ArchiveService,
      ],
    });
    service = TestBed.inject(ArchiveService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    // Any unexpected request fails the test.
    httpMock.verify();
  });

  it('3.2 — playable candidate on first page → returns video with correct field mapping', async () => {
    const [channel] = CHANNELS;

    const video = await new Promise<Video>((resolve, reject) => {
      service.randomVideo(channel).subscribe({ next: resolve, error: reject });

      // count (once), then one page, then metadata — exactly 3 calls.
      flushCount(httpMock, 17923);
      flushPage(httpMock, [
        doc('nick-toons-uk-adverts-continuity-2009', [
          'MPEG4',
          'Thumbnail',
          'Metadata',
        ]),
      ]);
      flushMetadata(
        httpMock,
        'nick-toons-uk-adverts-continuity-2009',
        metadataWith(
          'Nick Toons UK Adverts Continuity (2009).mp4',
          'MPEG4',
          '404.76',
          'Nick Toons UK - Adverts & Continuity (2009)',
          'powerspyinarchive@yahoo.com',
        ),
      );
    });

    expect(video.title).toBe('Nick Toons UK - Adverts & Continuity (2009)');
    expect(video.uploader).toBe('powerspyinarchive@yahoo.com');
    expect(video.duration).toBeCloseTo(404.76);
    // encodeURIComponent applied to a filename with spaces and parens.
    expect(video.url).toBe(
      'https://archive.org/download/nick-toons-uk-adverts-continuity-2009/' +
        'Nick%20Toons%20UK%20Adverts%20Continuity%20(2009).mp4',
    );
  });

  it('3.5 — count is fetched exactly once per subscribe across retries', async () => {
    const video = await new Promise<Video>((resolve, reject) => {
      service
        .randomVideo(CHANNELS[1])
        .subscribe({ next: resolve, error: reject });

      // Page 1 is degenerate (no playable format), forcing a re-roll.
      // Page 2 is playable. Count is fetched only ONCE despite two page fetches.
      flushCount(httpMock, 100);
      // Page 1: only Matroska / Windows Media (not in ACCEPTED) → degenerate.
      flushPage(httpMock, [doc('degenerate-1', ['Matroska', 'Windows Media'])]);
      // Page 2: playable.
      flushPage(httpMock, [doc('playable-1', ['h.264'])]);
      flushMetadata(
        httpMock,
        'playable-1',
        metadataWith(
          'playable-1.mp4',
          'h.264',
          '12.5',
          'Play Me',
          'The Uploader',
        ),
      );
    });

    expect(video.url).toContain('archive.org/download/');
    // Assert exactly one count request was made by the end.
    // (If a second count existed, httpMock.verify() in afterEach would
    // catch the leftover, and this explicit check documents intent.)
    expect(video.title).toBe('Play Me');
  });

  it('3.3 & 3.4 — 3 degenerate pages → emits an error', async () => {
    const error = await new Promise<Error>((resolve, reject) => {
      service
        .randomVideo(CHANNELS[2])
        .subscribe({ next: reject, error: resolve });

      flushCount(httpMock, 40);
      // Three degenerate pages in a row.
      flushPage(httpMock, [doc('d1', ['Cinepack'])]);
      flushPage(httpMock, [doc('d2', ['Animated GIF'])]);
      flushPage(httpMock, [doc('d3', ['Matroska'])]);
    });

    expect(error.message).toContain('No playable video found');
    // No metadata requests should have been made.
    httpMock.expectNone((r) => r.url.startsWith(METADATA_URL));
  });

  it('item-level format prefilter selects only playable candidates', async () => {
    const video = await new Promise<Video>((resolve, reject) => {
      service
        .randomVideo(CHANNELS[3])
        .subscribe({ next: resolve, error: reject });

      flushCount(httpMock, 10);
      flushPage(httpMock, [
        doc('degenerate-first', ['Matroska', 'Thumbnail']),
        doc('playable-2', ['MPEG4', 'Thumbnail']),
      ]);
      flushMetadata(
        httpMock,
        'playable-2',
        metadataWith('playable-2.mp4', 'MPEG4', '99', 'Gameplay', 'Uploader X'),
      );
    });

    // The SECOND doc is the playable one (MPEG4); the first is not.
    expect(video.url).toContain('playable-2');
  });

  it('caps random page selection at DEEP_PAGING_LIMIT (page <= 500)', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.9999);
    const channel = CHANNELS[0];
    const expectedCollection =
      channel.collections[channel.collections.length - 1];
    const expectedQuery = `mediatype:movies AND collection:${expectedCollection}`;

    let requestedPage = 0;

    const video = await new Promise<Video>((resolve, reject) => {
      service.randomVideo(channel).subscribe({ next: resolve, error: reject });

      flushCount(httpMock, 50000, { q: expectedQuery });
      const pageReq = flushPage(httpMock, [doc('capped-1', ['h.264'])], {
        q: expectedQuery,
        page: 500,
      });
      requestedPage = Number(pageReq.request.params.get('page'));
      flushMetadata(
        httpMock,
        'capped-1',
        metadataWith('capped-1.mp4', 'h.264', '30'),
      );
    });

    expect(requestedPage).toBeLessThanOrEqual(500);
    expect(requestedPage).toBe(500);
    expect(video.url).toContain('capped-1');
  });

  it('requests page=1 when numFound is 0 and errors after 3 empty pages', async () => {
    const error = await new Promise<Error>((resolve, reject) => {
      service
        .randomVideo(CHANNELS[0])
        .subscribe({ next: reject, error: resolve });

      flushCount(httpMock, 0);
      flushPage(httpMock, [], { page: 1 });
      flushPage(httpMock, [], { page: 1 });
      flushPage(httpMock, [], { page: 1 });
    });

    expect(error.message).toContain('No playable video found');
    httpMock.expectNone((r) => r.url.startsWith(METADATA_URL));
  });

  it('retries when item metadata has no playable file and recovers on a later attempt', async () => {
    const video = await new Promise<Video>((resolve, reject) => {
      service
        .randomVideo(CHANNELS[1])
        .subscribe({ next: resolve, error: reject });

      flushCount(httpMock, 60);
      // Attempt 1: search doc passes prefilter, but metadata has no playable file.
      flushPage(httpMock, [doc('empty-files-1', ['h.264'])]);
      flushMetadata(httpMock, 'empty-files-1', {
        metadata: { title: 'No Video Inside' },
        files: [
          { name: 'thumb.jpg', format: 'Thumbnail' },
          { name: 'clip.ogv', format: 'Ogg Video' },
        ],
      });

      // Attempt 2: recovers without re-fetching count.
      flushPage(httpMock, [doc('recovered-1', ['WebM'])]);
      flushMetadata(
        httpMock,
        'recovered-1',
        metadataWith('recovered-1.webm', 'WebM', '45', 'Recovered', 'Archiver'),
      );
    });

    expect(video).toEqual({
      url: 'https://archive.org/download/recovered-1/recovered-1.webm',
      title: 'Recovered',
      uploader: 'Archiver',
      duration: 45,
    });
  });

  it('errors after 3 attempts when item metadata never contains a playable file', async () => {
    const error = await new Promise<Error>((resolve, reject) => {
      service
        .randomVideo(CHANNELS[2])
        .subscribe({ next: reject, error: resolve });

      flushCount(httpMock, 60);
      for (const id of ['no-file-1', 'no-file-2', 'no-file-3']) {
        flushPage(httpMock, [doc(id, ['MPEG4'])]);
        flushMetadata(httpMock, id, {
          metadata: {},
          files: [{ name: `${id}.xml`, format: 'Metadata' }],
        });
      }
    });

    expect(error.message).toContain('No playable video found');
  });

  it('skips non-playable files in md.files and selects the first playable file', async () => {
    const video = await new Promise<Video>((resolve, reject) => {
      service
        .randomVideo(CHANNELS[3])
        .subscribe({ next: resolve, error: reject });

      flushCount(httpMock, 20);
      flushPage(httpMock, [doc('multi-file-1', ['h.264 720P', 'MPEG4'])]);
      flushMetadata(httpMock, 'multi-file-1', {
        metadata: { title: 'Multi File', uploader: 'Curator' },
        files: [
          { name: 'multi-file-1_meta.xml', format: 'Metadata' },
          { name: 'multi-file-1.gif', format: 'Animated GIF' },
          { name: 'multi-file-1.ogv', format: 'Ogg Video', length: '10' },
          {
            name: 'multi-file-1_720p.mp4',
            format: 'h.264 720P',
            length: '61.5',
          },
          { name: 'multi-file-1.mp4', format: 'MPEG4', length: '61.5' },
        ],
      });
    });

    expect(video).toEqual({
      url: 'https://archive.org/download/multi-file-1/multi-file-1_720p.mp4',
      title: 'Multi File',
      uploader: 'Curator',
      duration: 61.5,
    });
  });

  it('applies fallback defaults in buildVideo when title, uploader, and length are absent', async () => {
    const video = await new Promise<Video>((resolve, reject) => {
      service
        .randomVideo(CHANNELS[4])
        .subscribe({ next: resolve, error: reject });

      flushCount(httpMock, 1);
      flushPage(httpMock, [doc('sparse-item', ['WebM'])]);
      flushMetadata(httpMock, 'sparse-item', {
        metadata: {},
        files: [{ name: 'sparse.webm', format: 'WebM' }],
      });
    });

    expect(video).toEqual({
      url: 'https://archive.org/download/sparse-item/sparse.webm',
      title: 'No title available',
      uploader: 'Unknown uploader',
      duration: 0,
    });
  });

  it('propagates HTTP errors from the count request', async () => {
    const error = await new Promise<HttpErrorResponse>((resolve, reject) => {
      service
        .randomVideo(CHANNELS[0])
        .subscribe({ next: reject, error: resolve });

      const req = httpMock.expectOne(
        (r) => r.url === SEARCH_URL && r.params.get('rows') === '0',
      );
      req.flush('Service Unavailable', {
        status: 503,
        statusText: 'Service Unavailable',
      });
    });

    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect(error.status).toBe(503);
    httpMock.expectNone((r) => r.url.startsWith(METADATA_URL));
  });

  it('propagates HTTP errors from the page request', async () => {
    const error = await new Promise<HttpErrorResponse>((resolve, reject) => {
      service
        .randomVideo(CHANNELS[0])
        .subscribe({ next: reject, error: resolve });

      flushCount(httpMock, 20);
      const req = httpMock.expectOne(
        (r) => r.url === SEARCH_URL && r.params.get('rows') === '20',
      );
      req.flush('Bad Gateway', { status: 502, statusText: 'Bad Gateway' });
    });

    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect(error.status).toBe(502);
    httpMock.expectNone((r) => r.url.startsWith(METADATA_URL));
  });

  it('propagates HTTP errors from the metadata request', async () => {
    const error = await new Promise<HttpErrorResponse>((resolve, reject) => {
      service
        .randomVideo(CHANNELS[0])
        .subscribe({ next: reject, error: resolve });

      flushCount(httpMock, 20);
      flushPage(httpMock, [doc('missing-item', ['h.264'])]);
      const req = httpMock.expectOne(`${METADATA_URL}/missing-item`);
      req.flush('Not Found', { status: 404, statusText: 'Not Found' });
    });

    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect(error.status).toBe(404);
  });
});
