import type { Mock } from 'vitest';
import { drainMicrotasks } from '../../../testing/flush';
import { HttpNowPlayingTransport } from './transport';
import type IcecastMetadataStats from 'icecast-metadata-stats';

/**
 * The library double: a read that never settles on its own, so only the
 * deadline, `stop()`, or the spec can end an attempt.
 */
class FakeLibrary {
  stopped = false;
  rejectOnStop = true;
  readonly reads: Promise<unknown>[] = [];
  private settle!: (value: unknown) => void;
  private reject!: (reason?: unknown) => void;

  constructor(
    readonly endpoint: string,
    readonly options: { sources?: string[] },
  ) {}

  fetch(): Promise<unknown> {
    const read = new Promise<unknown>((resolved, rejected) => {
      this.settle = resolved;
      this.reject = rejected;
    });
    this.reads.push(read);
    return read;
  }

  resolveRead(value: unknown): void {
    this.settle(value);
  }

  stop(): void {
    this.stopped = true;
    if (this.rejectOnStop) {
      this.reject?.(new Error('stopped'));
    }
  }
}

/** The transport under test, whose library factory hands back the double. */
class TestableTransport extends HttpNowPlayingTransport {
  readonly libraries: FakeLibrary[] = [];

  protected override createLibrary(
    url: string,
    options: { sources?: string[] },
  ): IcecastMetadataStats {
    const library = new FakeLibrary(url, options);
    this.libraries.push(library);
    return library as unknown as IcecastMetadataStats;
  }
}

describe('HttpNowPlayingTransport', () => {
  let transport: TestableTransport;

  beforeEach(() => {
    vi.useFakeTimers();
    transport = new TestableTransport();
  });

  const originalFetch = globalThis.fetch;

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    if (originalFetch === undefined) {
      delete (globalThis as { fetch?: unknown }).fetch;
    } else {
      globalThis.fetch = originalFetch;
    }
  });

  /** Replaces globalThis.fetch with a mock for the current test. afterEach restores originalFetch. */
  const useFetch = (mock: Mock) => {
    (globalThis as { fetch?: unknown }).fetch = mock;
    return mock;
  };

  it('settles our own fetch by its deadline, reporting a failed attempt rather than rejecting', async () => {
    const fetchMock = useFetch(
      vi.fn().mockImplementation(
        (_url: string, init?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new Error('aborted')),
            );
          }),
      ),
    );

    const attempt = transport.fetch({
      via: 'fetch',
      endpoint: 'https://radio.example/api/nowplaying/isekoi',
    });
    const settled = vi.fn();
    attempt.then(settled);

    vi.advanceTimersByTime(9_999);
    await drainMicrotasks();
    expect(settled).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    await attempt;
    expect(settled).toHaveBeenCalledWith(undefined);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reads azuracast JSON when the response is good, nothing when not ok, and clears the deadline timer', async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');

    useFetch(
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ now_playing: {} }),
      } as unknown as Response),
    );
    await expect(
      transport.fetch({ via: 'fetch', endpoint: 'https://x/api/nowplaying/a' }),
    ).resolves.toEqual({ now_playing: {} });
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    useFetch(
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({}),
      } as unknown as Response),
    );
    await expect(
      transport.fetch({ via: 'fetch', endpoint: 'https://x/api/nowplaying/a' }),
    ).resolves.toBeUndefined();
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('returns undefined and clears the deadline timer on fetchJson network and JSON parse errors', async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');

    useFetch(vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(
      transport.fetch({ via: 'fetch', endpoint: 'https://x/api/nowplaying/a' }),
    ).resolves.toBeUndefined();
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    useFetch(
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.reject(new SyntaxError('Unexpected token')),
      } as unknown as Response),
    );
    await expect(
      transport.fetch({ via: 'fetch', endpoint: 'https://x/api/nowplaying/a' }),
    ).resolves.toBeUndefined();
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves library stats on success, stops the instance, and clears the deadline timer', async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const stats = { icestats: { source: { title: 'Track' } } };

    const attempt = transport.fetch({
      via: 'library',
      url: 'https://ice.example/stream',
      source: 'icestats',
    });
    const [listener] = transport.libraries;
    expect(listener.endpoint).toBe('https://ice.example/stream');
    expect(listener.options.sources).toEqual(['icestats']);
    expect(listener.reads).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(1);

    listener.resolveRead(stats);
    await expect(attempt).resolves.toEqual(stats);
    await drainMicrotasks();

    expect(listener.stopped).toBe(true);
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives the library one read, stops the instance at the deadline, and resolves undefined when stop does not settle the read', async () => {
    const attempt = transport.fetch({
      via: 'library',
      url: 'https://ice.example/stream',
      source: 'icestats',
    });
    const settled = vi.fn();
    attempt.then(settled);

    const [listener] = transport.libraries;
    listener.rejectOnStop = false;
    expect(listener.endpoint).toBe('https://ice.example/stream');
    expect(listener.options.sources).toEqual(['icestats']);
    expect(listener.reads).toHaveLength(1);

    vi.advanceTimersByTime(9_999);
    await drainMicrotasks();
    expect(settled).not.toHaveBeenCalled();
    expect(listener.stopped).toBe(false);

    vi.advanceTimersByTime(1);
    await attempt;
    expect(settled).toHaveBeenCalledWith(undefined);
    expect(listener.stopped).toBe(true);

    // A newer library request starts; a late resolution from the timed-out
    // library must not throw or clear the newer request's library reference.
    const nextAttempt = transport.fetch({
      via: 'library',
      url: 'https://ice.example/next',
      source: 'icy',
    });
    const [, nextListener] = transport.libraries;

    listener.resolveRead({ stale: true });
    await drainMicrotasks();

    transport.cancel();
    await expect(nextAttempt).resolves.toBeUndefined();
    expect(nextListener.stopped).toBe(true);
  });

  it('cancel releases the socket: the fetch aborts and the library instance stops', async () => {
    useFetch(
      vi.fn().mockImplementation(
        (_url: string, init?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new Error('aborted')),
            );
          }),
      ),
    );

    const ours = transport.fetch({
      via: 'fetch',
      endpoint: 'https://x/api/nowplaying/a',
    });
    const theirs = transport.fetch({
      via: 'library',
      url: 'https://ice.example/stream',
      source: 'icy',
    });

    transport.cancel();
    await expect(ours).resolves.toBeUndefined();
    await expect(theirs).resolves.toBeUndefined();
    expect(transport.libraries[0].stopped).toBe(true);
  });
});
