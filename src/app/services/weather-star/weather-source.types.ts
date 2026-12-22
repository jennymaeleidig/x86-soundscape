export interface WeatherSource {
  id: string;
  displayName: string;
  baseUrl: string;
  acceptsLocationParam: boolean;
  buildUrl: (location: string) => string;
}
