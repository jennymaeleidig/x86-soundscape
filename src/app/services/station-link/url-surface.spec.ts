import { browserUrlSurface } from './url-surface';

describe('the browser URL surface', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('reads the pathname and replaces the address without growing history', () => {
    const url = browserUrlSurface(window);
    window.history.replaceState(null, '', '/station/one');
    const length = window.history.length;

    expect(url.pathname()).toBe('/station/one');

    url.replace('/station/two');
    expect(url.pathname()).toBe('/station/two');
    expect(window.history.length).toBe(length);
  });

  it('subscribes to popstate and releases the listener on unsubscribe', () => {
    const url = browserUrlSurface(window);
    let calls = 0;
    const unsubscribe = url.onPopstate(() => {
      calls += 1;
    });

    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(calls).toBe(1);

    unsubscribe();
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(calls).toBe(1);
  });
});
