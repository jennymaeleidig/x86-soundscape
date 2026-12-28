import { browserUrlSurface } from './url-surface';

describe('the browser URL surface', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('reads the pathname, search and hash and replaces without growing history', () => {
    const url = browserUrlSurface(window);
    window.history.replaceState(null, '', '/station/one?x=1#y');
    const length = window.history.length;

    expect(url.pathname()).toBe('/station/one');
    expect(url.search()).toBe('?x=1');
    expect(url.hash()).toBe('#y');

    url.replace('/station/two');
    expect(url.pathname()).toBe('/station/two');
    expect(url.search()).toBe('');
    expect(url.hash()).toBe('');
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
