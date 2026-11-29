import type { PlacePoint, RouteOption, TripPlan } from '../types/navigation';

export const PRESET_TRIPS: {
  label: string;
  origin: PlacePoint;
  destination: PlacePoint;
}[] = [
  {
    label: 'Pune Station → Hinjewadi IT Park',
    origin: { label: 'Pune Railway Station, Pune', lat: 18.5289, lon: 73.8744 },
    destination: { label: 'Hinjewadi Phase 1, Pune', lat: 18.5913, lon: 73.7389 },
  },
  {
    label: 'Bandra Kurla → Nariman Point',
    origin: { label: 'Bandra Kurla Complex, Mumbai', lat: 19.0653, lon: 72.8682 },
    destination: { label: 'Nariman Point, Mumbai', lat: 18.9256, lon: 72.8242 },
  },
  {
    label: 'Connaught Place → India Gate',
    origin: { label: 'Connaught Place, New Delhi', lat: 28.6315, lon: 77.2167 },
    destination: { label: 'India Gate, New Delhi', lat: 28.6129, lon: 77.2295 },
  },
];

export async function searchPlaces(query: string): Promise<PlacePoint[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  try {
    const backendRes = await fetch(
      `/api/map/geocode?q=${encodeURIComponent(trimmed)}`
    );
    if (backendRes.ok) {
      const items = (await backendRes.json()) as PlacePoint[];
      if (Array.isArray(items) && items.length > 0) {
        return items;
      }
    }
  } catch {
    // Fall back to public Nominatim below
  }
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(
      trimmed
    )}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      display_name: string;
      lat: string;
      lon: string;
    }[];
    return data.map((item) => ({
      label: item.display_name,
      lat: parseFloat(item.lat),
      lon: parseFloat(item.lon),
    }));
  } catch {
    return [];
  }
}

export async function reverseGeocode(
  lat: number,
  lon: number
): Promise<PlacePoint> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as { display_name?: string };
      if (data.display_name) {
        return { label: data.display_name, lat, lon };
      }
    }
  } catch {
    // Fallback below
  }
  return {
    label: `Current Location (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
    lat,
    lon,
  };
}

function buildOffsetBypass(
  baseCoords: [number, number][],
  baseDistKm: number,
  baseEtaMin: number
): RouteOption {
  const n = baseCoords.length;
  const bypassCoords: [number, number][] = baseCoords.map(([lat, lon], idx) => {
    if (idx === 0 || idx === n - 1) return [lat, lon];
    const t = idx / (n - 1);
    const arc = Math.sin(t * Math.PI);
    return [lat + 0.0085 * arc, lon - 0.009 * arc];
  });

  return {
    id: 'bypass-1',
    name: 'Smart Congestion Bypass',
    distanceKm: Number((baseDistKm * 1.14).toFixed(1)),
    etaMinutes: Math.max(2, Math.round(baseEtaMin + 2)),
    coordinates: bypassCoords,
  };
}

function haversineKm(a: PlacePoint, b: PlacePoint): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const s1 =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(s1), Math.sqrt(1 - s1));
}

export async function computeTripRoutes(
  origin: PlacePoint,
  destination: PlacePoint
): Promise<TripPlan> {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${origin.lon},${origin.lat};${destination.lon},${destination.lat}?overview=full&geometries=geojson&alternatives=true`;
    const res = await fetch(url);
    if (res.ok) {
      const data = (await res.json()) as {
        code?: string;
        routes?: {
          distance: number;
          duration: number;
          geometry: { coordinates: [number, number][] };
        }[];
      };

      if (data.code === 'Ok' && data.routes && data.routes.length > 0) {
        const primaryRaw = data.routes[0];
        const primaryCoords: [number, number][] =
          primaryRaw.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
        const primaryDist = Number((primaryRaw.distance / 1000).toFixed(1));
        const primaryEta = Math.max(1, Math.round(primaryRaw.duration / 60));

        const primaryRoute: RouteOption = {
          id: 'primary',
          name: 'Primary Corridor',
          distanceKm: primaryDist,
          etaMinutes: primaryEta,
          coordinates: primaryCoords,
        };

        let alternateRoute: RouteOption;
        if (data.routes.length > 1) {
          const altRaw = data.routes[1];
          alternateRoute = {
            id: 'alt-osrm',
            name: 'Alternate Bypass Route',
            distanceKm: Number((altRaw.distance / 1000).toFixed(1)),
            etaMinutes: Math.max(1, Math.round(altRaw.duration / 60)),
            coordinates: altRaw.geometry.coordinates.map(([lon, lat]) => [
              lat,
              lon,
            ]),
          };
        } else {
          alternateRoute = buildOffsetBypass(
            primaryCoords,
            primaryDist,
            primaryEta
          );
        }

        const midIdx = Math.floor(primaryCoords.length * 0.55);
        const hazardPoint =
          primaryCoords[midIdx] ?? [origin.lat, origin.lon];

        return {
          origin,
          destination,
          primaryRoute,
          alternateRoute,
          hazardPoint,
        };
      }
    }
  } catch {
    // Offline / timeout fallback below
  }

  // Clean geometric fallback when offline
  const approxKm = Math.max(1.2, Number((haversineKm(origin, destination) * 1.25).toFixed(1)));
  const approxMin = Math.max(3, Math.round(approxKm * 2.1));
  const steps = 16;
  const fallbackCoords: [number, number][] = Array.from(
    { length: steps },
    (_, i) => {
      const t = i / (steps - 1);
      const curve = Math.sin(t * Math.PI) * 0.0025;
      return [
        origin.lat + (destination.lat - origin.lat) * t + curve,
        origin.lon + (destination.lon - origin.lon) * t - curve * 0.6,
      ];
    }
  );

  const primaryRoute: RouteOption = {
    id: 'primary-fallback',
    name: 'Primary Corridor',
    distanceKm: approxKm,
    etaMinutes: approxMin,
    coordinates: fallbackCoords,
  };
  const alternateRoute = buildOffsetBypass(fallbackCoords, approxKm, approxMin);

  return {
    origin,
    destination,
    primaryRoute,
    alternateRoute,
    hazardPoint: fallbackCoords[Math.floor(fallbackCoords.length * 0.55)],
  };
}
