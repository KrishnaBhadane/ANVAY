export interface PlacePoint {
  label: string;
  lat: number;
  lon: number;
}

export interface RouteOption {
  id: string;
  name: string;
  distanceKm: number;
  etaMinutes: number;
  coordinates: [number, number][]; // [lat, lon]
}

export interface TripPlan {
  origin: PlacePoint;
  destination: PlacePoint;
  primaryRoute: RouteOption;
  alternateRoute: RouteOption;
  hazardPoint: [number, number]; // Midpoint on primary route where congestion/hazard occurs
}
