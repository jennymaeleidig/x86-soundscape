import {
  NowPlayingTransport,
  type NowPlayingRequest,
} from '../app/services/now-playing/transport';

export interface FakeTransportOptions {
  /**
   * When true, an empty queue returns a pending promise instead of throwing,
   * for specs that wire NowPlayingService without driving its responses.
   */
  silent?: boolean;
}

/**
 * The transport double specs hand Now Playing: each queued answer is handed
 * out in turn, and a pending answer can be resolved by hand, so a payload can
 * be made to land after its tune ended.
 */
export class FakeTransport extends NowPlayingTransport {
  sources: NowPlayingRequest[] = [];
  cancelled = 0;
  private answers: Promise<unknown | undefined>[] = [];
  private readonly silent: boolean;

  constructor(options: FakeTransportOptions = {}) {
    super();
    this.silent = options.silent ?? false;
  }

  queue(...answers: (unknown | undefined)[] | Promise<unknown | undefined>[]) {
    this.answers.push(
      ...answers.map((answer) =>
        answer instanceof Promise ? answer : Promise.resolve(answer),
      ),
    );
  }

  /** An answer the spec resolves by hand, so a payload can land late. */
  deferred(): {
    promise: Promise<unknown | undefined>;
    resolve: (value: unknown) => void;
  } {
    let resolve!: (value: unknown) => void;
    return {
      promise: new Promise((settled) => (resolve = settled)),
      resolve,
    };
  }

  fetch(source: NowPlayingRequest): Promise<unknown | undefined> {
    this.sources.push(source);
    if (this.answers.length > 0) {
      return this.answers.shift()!;
    }
    if (this.silent) {
      return new Promise<undefined>(() => undefined);
    }
    throw new Error(
      'FakeTransport.fetch() called with an empty answer queue; queue an answer or construct FakeTransport({ silent: true }).',
    );
  }

  cancel(): void {
    this.cancelled++;
  }
}
