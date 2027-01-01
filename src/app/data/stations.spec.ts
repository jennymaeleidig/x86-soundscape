import Stations from './stations';

describe('the Station catalog', () => {
  it('gives every Station a unique lowercase ASCII kebab-case slug', () => {
    const slugs = Stations.stations.map((station) => station.slug);
    for (const slug of slugs) {
      expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('defines non-empty artist and title metadata for every Station', () => {
    expect(Stations.stations).toHaveLength(25);
    for (const station of Stations.stations) {
      expect(station.metaData).toBeDefined();
      expect(station.metaData?.artist?.trim()).toBeTruthy();
      expect(station.metaData?.title?.trim()).toBeTruthy();
    }
  });

  it('gives every Station a unique valid https:// stream URL', () => {
    const seen = new Set<string>();
    for (const station of Stations.stations) {
      const parsed = new URL(station.url);
      expect(parsed.protocol).toBe('https:');
      expect(parsed.hostname.trim()).toBeTruthy();
      expect(seen.has(station.url)).toBe(false);
      seen.add(station.url);
    }
  });

  it('gives every Station a positive duration', () => {
    for (const station of Stations.stations) {
      expect(typeof station.duration).toBe('number');
      expect(station.duration).toBeGreaterThan(0);
    }
  });

  it('declares valid metadataKind configurations for icestats and azuracast Stations', () => {
    const withMetadataKind = Stations.stations.filter(
      (station) => station.metadataKind !== undefined,
    );
    expect(withMetadataKind.length).toBeGreaterThan(0);

    for (const station of withMetadataKind) {
      const kind = station.metadataKind!;
      switch (kind.kind) {
        case 'icestats':
          expect(kind.titleField.trim()).toBeTruthy();
          if (kind.sourceIndex !== undefined) {
            expect(Number.isInteger(kind.sourceIndex)).toBe(true);
            expect(kind.sourceIndex).toBeGreaterThanOrEqual(0);
          }
          if (kind.artistField !== undefined) {
            expect(kind.artistField.trim()).toBeTruthy();
          }
          break;
        case 'azuracast':
          expect(kind.shortcode.trim()).toBeTruthy();
          break;
        case 'icy':
        case 'none':
          break;
      }
    }
  });
});
