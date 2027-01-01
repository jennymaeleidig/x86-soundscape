import { drainMicrotasks } from '../../../testing/flush';
import { CoalescedSource, coalescedSource } from './coalesced-source';

class FakeCoalescedSource<T> implements CoalescedSource<T> {
  value: T;
  readCount = 0;
  subscribeCount = 0;
  subscribers = 0;
  same?: (a: T, b: T) => boolean;

  private listeners = new Set<() => void>();

  constructor(initial: T, same?: (a: T, b: T) => boolean) {
    this.value = initial;
    this.same = same;
  }

  read(): T {
    this.readCount += 1;
    return this.value;
  }

  subscribe(onChange: () => void): () => void {
    this.listeners.add(onChange);
    this.subscribeCount += 1;
    this.subscribers += 1;
    return () => {
      this.listeners.delete(onChange);
      this.subscribers -= 1;
    };
  }

  notify(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}

describe('coalescedSource', () => {
  it('reads the initial value once and publishes it immediately on subscribe', () => {
    const source = new FakeCoalescedSource('initial');
    const seen: string[] = [];

    const subscription = coalescedSource(source).subscribe((value) =>
      seen.push(value),
    );
    try {
      expect(seen).toEqual(['initial']);
      expect(source.readCount).toBe(1);
      expect(source.subscribeCount).toBe(1);
      expect(source.subscribers).toBe(1);
    } finally {
      subscription.unsubscribe();
    }
    expect(source.subscribers).toBe(0);
  });

  it('coalesces a synchronous burst of notifications into one microtask read', async () => {
    const source = new FakeCoalescedSource(1);
    const seen: number[] = [];

    const subscription = coalescedSource(source).subscribe((value) =>
      seen.push(value),
    );
    try {
      expect(source.readCount).toBe(1);

      source.value = 2;
      source.notify();
      source.value = 3;
      source.notify();
      source.value = 4;
      source.notify();

      // Still before the microtask boundary: no coalesced read has run yet.
      expect(source.readCount).toBe(1);
      expect(seen).toEqual([1]);

      await drainMicrotasks();

      expect(source.readCount).toBe(2);
      expect(seen).toEqual([1, 4]);
    } finally {
      subscription.unsubscribe();
    }
  });

  it('dedupes by custom same comparator and defaults to Object.is', async () => {
    const customSource = new FakeCoalescedSource(
      { id: 1, label: 'a' },
      (a, b) => a.id === b.id,
    );
    const customSeen: { id: number; label: string }[] = [];

    const customSub = coalescedSource(customSource).subscribe((value) =>
      customSeen.push(value),
    );
    try {
      // Different reference and label, same id -> suppressed by custom `same`.
      customSource.value = { id: 1, label: 'b' };
      customSource.notify();
      await drainMicrotasks();
      expect(customSeen).toEqual([{ id: 1, label: 'a' }]);

      // Different id -> published.
      customSource.value = { id: 2, label: 'c' };
      customSource.notify();
      await drainMicrotasks();
      expect(customSeen).toEqual([
        { id: 1, label: 'a' },
        { id: 2, label: 'c' },
      ]);
    } finally {
      customSub.unsubscribe();
    }

    const defaultSource = new FakeCoalescedSource(Number.NaN);
    const defaultSeen: number[] = [];
    const defaultSub = coalescedSource(defaultSource).subscribe((value) =>
      defaultSeen.push(value),
    );
    try {
      defaultSource.value = Number.NaN;
      defaultSource.notify();
      await drainMicrotasks();
      expect(defaultSeen).toEqual([Number.NaN]);
    } finally {
      defaultSub.unsubscribe();
    }
  });

  it('skips a queued microtask read after the subscriber unsubscribes', async () => {
    const source = new FakeCoalescedSource('before');
    const seen: string[] = [];

    const subscription = coalescedSource(source).subscribe((value) =>
      seen.push(value),
    );
    expect(source.readCount).toBe(1);

    source.value = 'after';
    source.notify(); // queues the microtask read
    subscription.unsubscribe();

    await drainMicrotasks();

    expect(source.subscribers).toBe(0);
    expect(source.readCount).toBe(1);
    expect(seen).toEqual(['before']);
  });

  it('shares one subscription while active and creates a fresh read after refCount drops to zero', async () => {
    const source = new FakeCoalescedSource('first');
    const values$ = coalescedSource(source);

    const firstSeen: string[] = [];
    const subA = values$.subscribe((value) => firstSeen.push(value));
    const secondSeen: string[] = [];
    const subB = values$.subscribe((value) => secondSeen.push(value));
    try {
      expect(firstSeen).toEqual(['first']);
      expect(secondSeen).toEqual(['first']);
      expect(source.subscribers).toBe(1);
      expect(source.subscribeCount).toBe(1);
      expect(source.readCount).toBe(1);

      source.value = 'second';
      source.notify();
      await drainMicrotasks();
      expect(firstSeen).toEqual(['first', 'second']);
      expect(secondSeen).toEqual(['first', 'second']);
      expect(source.readCount).toBe(2);
    } finally {
      subA.unsubscribe();
      subB.unsubscribe();
    }
    expect(source.subscribers).toBe(0);

    // Mutate while nobody is subscribed; resubscribing must read the fresh
    // value rather than replaying the stale 'second'.
    source.value = 'third';

    const thirdSeen: string[] = [];
    const subC = values$.subscribe((value) => thirdSeen.push(value));
    try {
      expect(thirdSeen).toEqual(['third']);
      expect(source.subscribers).toBe(1);
      expect(source.subscribeCount).toBe(2);
      expect(source.readCount).toBe(3);

      source.value = 'fourth';
      source.notify();
      await drainMicrotasks();
      expect(thirdSeen).toEqual(['third', 'fourth']);
      expect(source.readCount).toBe(4);
    } finally {
      subC.unsubscribe();
    }
    expect(source.subscribers).toBe(0);
  });
});
