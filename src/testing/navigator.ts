/**
 * Swaps the whole `navigator` property — jsdom defines it as an accessor, so
 * plain assignment does not take — runs the callback, then restores it.
 * Specs use it to stand a double in where real browser globals are read.
 */
export function withNavigator<T>(
  value: unknown,
  run: () => Promise<T>,
): Promise<T>;
export function withNavigator<T>(value: unknown, run: () => T): T;
export function withNavigator<T>(
  value: unknown,
  run: () => T | Promise<T>,
): T | Promise<T> {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const restore = () => {
    if (original) {
      Object.defineProperty(globalThis, 'navigator', original);
    } else {
      delete (globalThis as Record<string, unknown>)['navigator'];
    }
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value,
  });
  let result: T | Promise<T>;
  try {
    result = run();
  } catch (error) {
    restore();
    throw error;
  }
  if (isPromiseLike(result)) {
    return Promise.resolve(result).finally(restore);
  }
  restore();
  return result;
}

function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}
