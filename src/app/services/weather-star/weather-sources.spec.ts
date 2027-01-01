import { RETRO, WEATHER_SOURCES, WS4KP } from './weather-sources';

describe('weather-sources', () => {
  describe('WEATHER_SOURCES', () => {
    it('lists sources in catalog order [WS4KP, RETRO]', () => {
      expect(WEATHER_SOURCES).toEqual([WS4KP, RETRO]);
      expect(WEATHER_SOURCES[0]).toBe(WS4KP);
      expect(WEATHER_SOURCES[1]).toBe(RETRO);
    });
  });

  describe('WS4KP', () => {
    it('has expected metadata', () => {
      expect(WS4KP.id).toBe('ws4kp');
      expect(WS4KP.displayName).toBe('WeatherStar 4000+');
      expect(WS4KP.baseUrl).toBe('https://weatherstar.netbymatt.com/');
      expect(WS4KP.acceptsLocationParam).toBe(true);
    });

    it('encodes spaces and commas in latLonQuery and txtLocation', () => {
      const location = 'Richmond, VA, USA';
      const url = WS4KP.buildUrl(location);
      const encoded = encodeURIComponent(location);

      expect(url.startsWith('https://weatherstar.netbymatt.com/?')).toBe(true);
      expect(url).toContain(`&latLonQuery=${encoded}&txtLocation=${encoded}`);
      expect(encoded).toBe('Richmond%2C%20VA%2C%20USA');
    });

    it('encodes special characters in latLonQuery and txtLocation', () => {
      const location = "St. John's, NL & QC / #1?a=b%20+c";
      const url = WS4KP.buildUrl(location);
      const encoded = encodeURIComponent(location);

      expect(url).toContain(`&latLonQuery=${encoded}&txtLocation=${encoded}`);

      const parsed = new URL(url);
      expect(parsed.searchParams.get('latLonQuery')).toBe(location);
      expect(parsed.searchParams.get('txtLocation')).toBe(location);
      expect(parsed.searchParams.get('kiosk')).toBe('true');
      expect(parsed.searchParams.get('units')).toBe('us');
    });

    it('builds a valid URL for an empty location string', () => {
      const url = WS4KP.buildUrl('');
      expect(url).toContain('&latLonQuery=&txtLocation=');
    });
  });

  describe('RETRO', () => {
    it('has expected metadata', () => {
      expect(RETRO.id).toBe('retro');
      expect(RETRO.displayName).toBe('RetroCast');
      expect(RETRO.baseUrl).toBe('https://weather.com/retro/');
      expect(RETRO.acceptsLocationParam).toBe(false);
    });

    it('ignores the location parameter and returns the static RetroCast URL', () => {
      expect(RETRO.buildUrl('Richmond, VA, USA')).toBe(
        'https://weather.com/retro/',
      );
      expect(RETRO.buildUrl('New York, NY & NJ / #1?a=b')).toBe(
        'https://weather.com/retro/',
      );
      expect(RETRO.buildUrl('')).toBe('https://weather.com/retro/');
    });
  });
});
