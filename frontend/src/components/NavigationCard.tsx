import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  GitFork,
  MapPin,
  Navigation,
  Pencil,
  Radio,
  X,
} from 'lucide-react';
import type { V2VMessage } from '../types/mobility';
import type { TripPlan } from '../types/navigation';

interface NavigationCardProps {
  tripPlan: TripPlan;
  trafficDensity: number;
  trafficStatus: 'Normal' | 'Moderate' | 'Congested';
  hasV2VHazard: boolean;
  hazardMessage: string;
  v2vMessages?: V2VMessage[];
  onChangeTrip: () => void;
  onAutoReroute?: (rerouted: boolean, routeName: string) => void;
}

export function NavigationCard({
  tripPlan,
  trafficDensity,
  trafficStatus,
  hasV2VHazard,
  hazardMessage,
  v2vMessages = [],
  onChangeTrip,
  onAutoReroute,
}: NavigationCardProps) {
  const [routeModalOpen, setRouteModalOpen] = useState(false);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const prevReroutedRef = useRef<boolean | null>(null);

  // Auto-reroute when congestion is high (>=70%) or traffic is Congested
  const isRerouted = trafficDensity >= 70 || trafficStatus === 'Congested';
  const activeRoute = isRerouted
    ? tripPlan.alternateRoute
    : tripPlan.primaryRoute;

  useEffect(() => {
    if (prevReroutedRef.current === null) {
      prevReroutedRef.current = isRerouted;
      return;
    }
    if (prevReroutedRef.current !== isRerouted) {
      prevReroutedRef.current = isRerouted;
      onAutoReroute?.(isRerouted, activeRoute.name);
    }
  }, [activeRoute.name, isRerouted, onAutoReroute]);

  // Initialize Leaflet map once
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      zoomControl: false,
      attributionControl: false,
    }).setView([tripPlan.origin.lat, tripPlan.origin.lon], 13);

    L.tileLayer('/api/map/tiles/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, [tripPlan.origin.lat, tripPlan.origin.lon]);

  // Draw / update routes, ego marker, destination, and hazard marker dynamically
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    if (isRerouted) {
      // Draw congested primary route in dashed red so driver sees why we rerouted
      L.polyline(tripPlan.primaryRoute.coordinates, {
        color: '#EF4444',
        weight: 4,
        opacity: 0.72,
        dashArray: '7, 7',
      }).addTo(group);

      // Draw active clean alternate bypass route in bright blue
      L.polyline(tripPlan.alternateRoute.coordinates, {
        color: '#93C5FD',
        weight: 10,
        opacity: 0.5,
      }).addTo(group);
      L.polyline(tripPlan.alternateRoute.coordinates, {
        color: '#1668FF',
        weight: 5.5,
        opacity: 0.95,
      }).addTo(group);
    } else {
      // Subtle preview of alternate route
      L.polyline(tripPlan.alternateRoute.coordinates, {
        color: '#94A3B8',
        weight: 3,
        opacity: 0.4,
        dashArray: '5, 6',
      }).addTo(group);

      // Active optimal primary route
      L.polyline(tripPlan.primaryRoute.coordinates, {
        color: '#93C5FD',
        weight: 10,
        opacity: 0.55,
      }).addTo(group);
      L.polyline(tripPlan.primaryRoute.coordinates, {
        color: '#1668FF',
        weight: 5.5,
        opacity: 0.98,
      }).addTo(group);
    }

    // Ego vehicle navigation pointer at start/origin
    const egoIcon = L.divIcon({
      className: '',
      iconSize: [34, 34],
      iconAnchor: [17, 17],
      html: `<div style="width:34px;height:34px;border-radius:9999px;background:#fff;border:3px solid #93C5FD;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(22,104,255,0.35);">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="#1668FF"><path d="M12 2L4.5 20.3L5.2 21L12 18L18.8 21L19.5 20.3L12 2Z"/></svg>
      </div>`,
    });
    L.marker([tripPlan.origin.lat, tripPlan.origin.lon], {
      icon: egoIcon,
    }).addTo(group);

    // Destination marker
    const destIcon = L.divIcon({
      className: '',
      iconSize: [24, 24],
      iconAnchor: [12, 22],
      html: `<div style="width:20px;height:20px;border-radius:9999px;background:#111827;border:3px solid #fff;box-shadow:0 3px 8px rgba(0,0,0,0.3);"></div>`,
    });
    L.marker([tripPlan.destination.lat, tripPlan.destination.lon], {
      icon: destIcon,
    }).addTo(group);

    // Red hazard pin on congested/hazard segment
    if (hasV2VHazard || isRerouted) {
      const hazardIcon = L.divIcon({
        className: '',
        iconSize: [34, 34],
        iconAnchor: [17, 17],
        html: `<div style="position:relative;width:34px;height:34px;display:flex;align-items:center;justify-content:center;">
          <span style="position:absolute;inset:0;border-radius:9999px;background:rgba(239,68,68,0.28);"></span>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="#DC2626" stroke="#fff" stroke-width="1.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13" stroke="#fff" stroke-width="2"/><circle cx="12" cy="17" r="1" fill="#fff"/></svg>
        </div>`,
      });
      L.marker(tripPlan.hazardPoint, { icon: hazardIcon }).addTo(group);
    }

    const bounds = L.latLngBounds([
      ...tripPlan.primaryRoute.coordinates,
      ...tripPlan.alternateRoute.coordinates,
    ]);
    map.fitBounds(bounds, { padding: [26, 26], animate: false });
  }, [hasV2VHazard, isRerouted, tripPlan]);

  return (
    <>
      <section className="flex h-full flex-col justify-between rounded-[20px] border border-[#EAEFF6] bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
        {/* Card Header */}
        <div className="mb-3 flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2">
            <Navigation className="h-[18px] w-[18px] fill-[#111827] text-[#111827]" />
            <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-[#111827]">
              Navigation
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onChangeTrip}
              title="Change From / Destination"
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#E5ECF6] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-medium text-[#4B5563] hover:bg-[#EEF2F7]"
            >
              <Pencil className="h-3 w-3" />
              <span>Trip</span>
            </button>

            <div
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium ${
                isRerouted
                  ? 'bg-amber-50 text-amber-700'
                  : 'bg-[#EDF4FF] text-[#1668FF]'
              }`}
            >
              {isRerouted ? (
                <GitFork className="h-3.5 w-3.5" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 fill-[#1668FF] text-white" />
              )}
              <span>{isRerouted ? 'Simulated Reroute' : 'Simulated Route'}</span>
            </div>
          </div>
        </div>

        {/* Real Interactive Leaflet Map */}
        <div className="relative aspect-[4/3.15] w-full overflow-hidden rounded-[14px] border border-[#E9EEF5] bg-[#ECEFF4]">
          <div ref={mapContainerRef} className="z-0 h-full w-full" />

          {/* Tiny Destination Label Overlay */}
          <div className="pointer-events-none absolute top-2.5 left-2.5 z-10 max-w-[80%] truncate rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-[#1F2937] shadow-xs backdrop-blur-xs">
            To: {tripPlan.destination.label.split(',')[0]}
          </div>
        </div>

        {/* Bottom Stats & Action Button */}
        <div className="mt-3.5 flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-4">
            <div className="flex items-start gap-1.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 fill-[#111827] text-white" />
              <div>
                <p className="text-[14px] leading-tight font-bold text-[#111827]">
                  {activeRoute.distanceKm.toFixed(1)} km
                </p>
                <p className="text-[11px] font-medium text-[#6B7280]">
                  to Destination
                </p>
              </div>
            </div>

            <div className="flex items-start gap-1.5">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#111827]" />
              <div>
                <p className="text-[14px] leading-tight font-bold text-[#111827]">
                  {activeRoute.etaMinutes} min
                </p>
                <p className="text-[11px] font-medium text-[#6B7280]">ETA</p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setRouteModalOpen(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#1668FF] px-4 py-2 text-[13px] font-semibold text-white shadow-[0_6px_16px_-4px_rgba(22,104,255,0.5)] transition-colors hover:bg-[#1255D6]"
          >
            <span>View Route</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* Route & V2V Hazard Modal */}
      {routeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-[#EAEFF6] bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-[#F1F5F9] pb-3">
              <div className="flex items-center gap-2">
                <Radio className="h-4 w-4 text-[#1668FF]" />
                <h3 className="text-[16px] font-semibold text-[#111827]">
                  Live Route & Auto-Rerouting
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRouteModalOpen(false)}
                className="cursor-pointer rounded-lg p-1 text-[#6B7280] hover:bg-[#F3F4F6]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm">
              <div className="rounded-xl border border-[#EAEFF6] bg-[#F8FAFC] p-3 text-xs">
                <p className="font-semibold text-[#111827]">
                  From: {tripPlan.origin.label.split(',')[0]}
                </p>
                <p className="mt-0.5 font-semibold text-[#111827]">
                  To: {tripPlan.destination.label.split(',')[0]}
                </p>
              </div>

              <div
                className={`rounded-xl border p-3.5 ${
                  isRerouted
                    ? 'border-amber-200 bg-amber-50/70'
                    : 'border-blue-100 bg-[#F4F8FF]'
                }`}
              >
                <p className="font-semibold text-[#111827]">
                  Active: {activeRoute.name} • {activeRoute.distanceKm} km (
                  {activeRoute.etaMinutes} min)
                </p>
                <p className="mt-1 text-xs text-[#4B5563]">
                  {isRerouted
                    ? `Traffic density reached ${trafficDensity}% — automatically rerouted onto faster bypass.`
                    : `Primary corridor clear (${trafficDensity}% density). Alternate bypass ready automatically if congestion rises.`}
                </p>
              </div>

              {hasV2VHazard && (
                <div className="rounded-xl border border-red-200 bg-red-50/70 p-3.5">
                  <p className="flex items-center gap-1.5 font-semibold text-red-700">
                    <AlertTriangle className="h-4 w-4" />
                    V2V/V2I Hazard Broadcast Ahead
                  </p>
                  <p className="mt-1 text-xs text-red-800">{hazardMessage}</p>
                </div>
              )}

              {v2vMessages.length > 0 && (
                <div className="space-y-1.5 rounded-xl border border-[#EAEFF6] bg-[#F8FAFC] p-3">
                  <p className="text-[11px] font-semibold tracking-wide text-[#6B7280] uppercase">
                    Live V2V / V2I Network Log
                  </p>
                  {v2vMessages.slice(0, 3).map((m, idx) => (
                    <div
                      key={`${m.sender_id}-${idx}`}
                      className="flex items-start justify-between gap-2 text-xs"
                    >
                      <span className="font-semibold text-[#111827]">
                        {m.sender_id} ({m.distance_m}m):
                      </span>
                      <span className="flex-1 text-[#4B5563]">{m.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-5 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setRouteModalOpen(false);
                  onChangeTrip();
                }}
                className="cursor-pointer rounded-xl border border-[#DCE6FA] bg-[#F4F8FF] px-3.5 py-2 text-xs font-semibold text-[#1668FF] hover:bg-[#E7F0FF]"
              >
                Change From / Destination
              </button>
              <button
                type="button"
                onClick={() => setRouteModalOpen(false)}
                className="cursor-pointer rounded-xl bg-[#1668FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1255D6]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
