import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUpDown,
  Crosshair,
  Loader2,
  MapPin,
  Navigation,
  ShieldCheck,
} from 'lucide-react';
import {
  computeTripRoutes,
  PRESET_TRIPS,
  reverseGeocode,
  searchPlaces,
} from '../services/routingService';
import type { PlacePoint, TripPlan } from '../types/navigation';

interface TripSetupScreenProps {
  initialOrigin?: PlacePoint | null;
  initialDestination?: PlacePoint | null;
  onStartDrive: (plan: TripPlan) => void;
}

export function TripSetupScreen({
  initialOrigin = null,
  initialDestination = null,
  onStartDrive,
}: TripSetupScreenProps) {
  const [originText, setOriginText] = useState(
    initialOrigin?.label ?? PRESET_TRIPS[0].origin.label
  );
  const [destText, setDestText] = useState(
    initialDestination?.label ?? PRESET_TRIPS[0].destination.label
  );
  const [originPoint, setOriginPoint] = useState<PlacePoint | null>(
    initialOrigin ?? PRESET_TRIPS[0].origin
  );
  const [destPoint, setDestPoint] = useState<PlacePoint | null>(
    initialDestination ?? PRESET_TRIPS[0].destination
  );

  const [originSuggestions, setOriginSuggestions] = useState<PlacePoint[]>([]);
  const [destSuggestions, setDestSuggestions] = useState<PlacePoint[]>([]);
  const [originFocused, setOriginFocused] = useState(false);
  const [destFocused, setDestFocused] = useState(false);

  const [locating, setLocating] = useState(false);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Debounced Nominatim autocomplete for Origin
  useEffect(() => {
    if (!originFocused || (originPoint && originPoint.label === originText)) {
      return;
    }
    const timer = window.setTimeout(() => {
      void searchPlaces(originText).then(setOriginSuggestions);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [originFocused, originPoint, originText]);

  // Debounced Nominatim autocomplete for Destination
  useEffect(() => {
    if (!destFocused || (destPoint && destPoint.label === destText)) {
      return;
    }
    const timer = window.setTimeout(() => {
      void searchPlaces(destText).then(setDestSuggestions);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [destFocused, destPoint, destText]);

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setErrorMsg('Browser geolocation is unavailable.');
      return;
    }
    setLocating(true);
    setErrorMsg(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void reverseGeocode(pos.coords.latitude, pos.coords.longitude)
          .then((pt) => {
            setOriginPoint(pt);
            setOriginText(pt.label);
            setOriginSuggestions([]);
          })
          .finally(() => setLocating(false));
      },
      () => {
        setErrorMsg('Could not access GPS location. Enter origin manually.');
        setLocating(false);
      },
      { timeout: 7000 }
    );
  };

  const handleSwap = () => {
    setOriginText(destText);
    setDestText(originText);
    setOriginPoint(destPoint);
    setDestPoint(originPoint);
  };

  const handleLaunchDrive = async (
    forcedOrigin?: PlacePoint,
    forcedDest?: PlacePoint
  ) => {
    setErrorMsg(null);
    setLoadingRoute(true);
    try {
      let from = forcedOrigin ?? originPoint;
      let to = forcedDest ?? destPoint;

      if (!from || from.label !== originText) {
        const matches = await searchPlaces(originText);
        from = matches[0] ?? from;
      }
      if (!to || to.label !== destText) {
        const matches = await searchPlaces(destText);
        to = matches[0] ?? to;
      }

      if (!from || !to) {
        setErrorMsg(
          'Please select valid From and Destination locations from suggestions or quick presets.'
        );
        return;
      }

      const plan = await computeTripRoutes(from, to);
      onStartDrive(plan);
    } finally {
      setLoadingRoute(false);
    }
  };

  return (
    <div className="flex min-h-screen w-screen flex-col justify-between bg-[#F4F6FA] px-4 py-8 text-[#111827]">
      {/* Top Centered Brand */}
      <div className="mx-auto flex w-full max-w-[540px] flex-col items-center pt-4">
        <img
          src="/anvay-logo.png"
          alt="ANVAY — Smarter Roads. Safer Tomorrow."
          className="h-auto w-[210px] object-contain"
        />
        <p className="mt-3 text-center text-[14px] font-medium text-[#6B7280]">
          Select your starting point and destination to initialize live map
          routing, traffic rerouting & collision safety.
        </p>

        {/* Main Trip Card */}
        <div className="mt-7 w-full rounded-[24px] border border-[#EAEFF6] bg-white p-6 shadow-[0_12px_36px_rgba(15,23,42,0.06)]">
          <div className="flex items-center justify-between border-b border-[#F1F5F9] pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EDF4FF] text-[#1668FF]">
                <Navigation className="h-4.5 w-4.5" />
              </div>
              <div>
                <h1 className="text-[17px] font-bold text-[#111827]">
                  Plan Your Smart Drive
                </h1>
                <p className="text-[12px] text-[#6B7280]">
                  Auto-reroutes if congestion or road hazards occur ahead
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              Live Map Ready
            </span>
          </div>

          <div className="mt-5 space-y-3.5">
            {/* From Input */}
            <div className="relative">
              <label className="mb-1 block text-[12px] font-semibold text-[#374151]">
                From (Starting Point)
              </label>
              <div className="flex items-center gap-2 rounded-xl border border-[#DCE3EE] bg-[#F8FAFC] px-3.5 py-2.5 focus-within:border-[#1668FF] focus-within:bg-white">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#1668FF]" />
                <input
                  type="text"
                  value={originText}
                  onFocus={() => setOriginFocused(true)}
                  onBlur={() =>
                    window.setTimeout(() => setOriginFocused(false), 180)
                  }
                  onChange={(e) => {
                    setOriginText(e.target.value);
                    setOriginPoint(null);
                  }}
                  placeholder="Search starting address or landmark..."
                  className="w-full bg-transparent text-[13.5px] font-medium text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleUseGps}
                  disabled={locating}
                  title="Use current GPS location"
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1668FF] shadow-xs hover:bg-[#EDF4FF]"
                >
                  {locating ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Crosshair className="h-3 w-3" />
                  )}
                  GPS
                </button>
              </div>

              {originFocused && originSuggestions.length > 0 && (
                <div className="absolute right-0 left-0 z-30 mt-1 max-h-48 overflow-y-auto rounded-xl border border-[#EAEFF6] bg-white p-1.5 shadow-lg">
                  {originSuggestions.map((item, idx) => (
                    <button
                      key={`${item.lat}-${idx}`}
                      type="button"
                      onMouseDown={() => {
                        setOriginPoint(item);
                        setOriginText(item.label);
                        setOriginSuggestions([]);
                        setOriginFocused(false);
                      }}
                      className="flex w-full cursor-pointer items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[#111827] hover:bg-[#F3F7FF]"
                    >
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1668FF]" />
                      <span className="line-clamp-2">{item.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Swap Row */}
            <div className="flex justify-end pr-2">
              <button
                type="button"
                onClick={handleSwap}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#EAEFF6] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-medium text-[#4B5563] hover:bg-[#EEF2F7]"
              >
                <ArrowUpDown className="h-3 w-3" />
                Swap
              </button>
            </div>

            {/* Destination Input */}
            <div className="relative">
              <label className="mb-1 block text-[12px] font-semibold text-[#374151]">
                To (Destination)
              </label>
              <div className="flex items-center gap-2 rounded-xl border border-[#DCE3EE] bg-[#F8FAFC] px-3.5 py-2.5 focus-within:border-[#1668FF] focus-within:bg-white">
                <MapPin className="h-4 w-4 shrink-0 text-[#EF4444]" />
                <input
                  type="text"
                  value={destText}
                  onFocus={() => setDestFocused(true)}
                  onBlur={() =>
                    window.setTimeout(() => setDestFocused(false), 180)
                  }
                  onChange={(e) => {
                    setDestText(e.target.value);
                    setDestPoint(null);
                  }}
                  placeholder="Search destination address or landmark..."
                  className="w-full bg-transparent text-[13.5px] font-medium text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none"
                />
              </div>

              {destFocused && destSuggestions.length > 0 && (
                <div className="absolute right-0 left-0 z-30 mt-1 max-h-48 overflow-y-auto rounded-xl border border-[#EAEFF6] bg-white p-1.5 shadow-lg">
                  {destSuggestions.map((item, idx) => (
                    <button
                      key={`${item.lat}-${idx}`}
                      type="button"
                      onMouseDown={() => {
                        setDestPoint(item);
                        setDestText(item.label);
                        setDestSuggestions([]);
                        setDestFocused(false);
                      }}
                      className="flex w-full cursor-pointer items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[#111827] hover:bg-[#F3F7FF]"
                    >
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
                      <span className="line-clamp-2">{item.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {errorMsg && (
            <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {errorMsg}
            </p>
          )}

          {/* Quick Demo Corridors */}
          <div className="mt-5">
            <p className="mb-2 text-[11px] font-semibold tracking-wide text-[#6B7280] uppercase">
              Quick Demo Routes
            </p>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_TRIPS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setOriginPoint(preset.origin);
                    setOriginText(preset.origin.label);
                    setDestPoint(preset.destination);
                    setDestText(preset.destination.label);
                  }}
                  className="cursor-pointer rounded-full border border-[#E5ECF6] bg-[#F8FAFC] px-3 py-1 text-[11.5px] font-medium text-[#374151] transition-colors hover:border-[#1668FF] hover:bg-[#EDF4FF] hover:text-[#1668FF]"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Primary Launch Button */}
          <button
            type="button"
            disabled={loadingRoute}
            onClick={() => void handleLaunchDrive()}
            className="mt-6 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#1668FF] px-5 py-3.5 text-[14.5px] font-semibold text-white shadow-[0_8px_20px_-6px_rgba(22,104,255,0.55)] transition-colors hover:bg-[#1255D6] disabled:cursor-not-allowed disabled:opacity-65"
          >
            {loadingRoute ? (
              <>
                <Loader2 className="h-4.5 w-4.5 animate-spin" />
                <span>Calculating Optimal & Alternate Routes...</span>
              </>
            ) : (
              <>
                <span>Load Map & Start Drive</span>
                <ArrowRight className="h-4.5 w-4.5" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Subtle Footer */}
      <p className="mt-6 text-center text-[11.5px] text-[#9CA3AF]">
        Powered by OpenStreetMap & OSRM • Automatic congestion rerouting
        enabled
      </p>
    </div>
  );
}
