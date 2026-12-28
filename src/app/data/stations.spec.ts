import Stations from './stations';

describe('the Station catalog', () => {
  it('gives every Station a unique lowercase ASCII kebab-case slug', () => {
    const slugs = Stations.stations.map((station) => station.slug);
    for (const slug of slugs) {
      expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});
