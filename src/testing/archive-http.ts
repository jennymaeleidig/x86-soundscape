import {
  HttpTestingController,
  type TestRequest,
} from '@angular/common/http/testing';

/**
 * Test double for the ArchiveService's three-request flow (count → page →
 * metadata). Shared by the specs that drive `randomVideo`.
 */

const SEARCH_URL = 'https://archive.org/advancedsearch.php';
const METADATA_URL = 'https://archive.org/metadata';

/** Flush the rows=0 count request. */
export const flushCount = (
  httpMock: HttpTestingController,
  numFound: number,
  expected?: { q?: string },
): TestRequest => {
  const req = httpMock.expectOne(
    (r) => r.url === SEARCH_URL && r.params.get('rows') === '0',
  );
  expect(req.request.method).toBe('GET');
  expect(req.request.params.get('output')).toBe('json');
  if (expected?.q !== undefined) {
    expect(req.request.params.get('q')).toBe(expected.q);
  }
  req.flush({ response: { numFound } });
  return req;
};

/** Flush a page request (rows=20). */
export const flushPage = (
  httpMock: HttpTestingController,
  docs: { identifier: string; format: string[] }[],
  expected?: { q?: string; page?: number },
): TestRequest => {
  const req = httpMock.expectOne(
    (r) => r.url === SEARCH_URL && r.params.get('rows') === '20',
  );
  expect(req.request.method).toBe('GET');
  expect(req.request.params.get('output')).toBe('json');
  expect(req.request.params.getAll('fl[]')).toEqual(['identifier', 'format']);
  if (expected?.q !== undefined) {
    expect(req.request.params.get('q')).toBe(expected.q);
  }
  if (expected?.page !== undefined) {
    expect(req.request.params.get('page')).toBe(String(expected.page));
  }
  req.flush({ response: { docs } });
  return req;
};

/** Flush the metadata request for an identifier. */
export const flushMetadata = (
  httpMock: HttpTestingController,
  identifier: string,
  body: Record<string, unknown>,
) => {
  const req = httpMock.expectOne(`${METADATA_URL}/${identifier}`);
  expect(req.request.method).toBe('GET');
  req.flush(body);
};

/** Flush one complete randomVideo fetch: count, a playable page, metadata. */
export const flushOneVideo = (httpMock: HttpTestingController) => {
  flushCount(httpMock, 1);
  flushPage(httpMock, [{ identifier: 'item-1', format: ['h.264'] }]);
  flushMetadata(httpMock, 'item-1', {
    metadata: {},
    files: [{ name: 'a.mp4', format: 'h.264' }],
  });
};

export { SEARCH_URL, METADATA_URL };
