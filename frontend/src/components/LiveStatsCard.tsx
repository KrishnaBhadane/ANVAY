import { BarChart2 } from 'lucide-react';
import type { InputMode } from '../types/mobility';

interface LiveStatsCardProps {
  roadMode: InputMode;
  trackedCount: number | null;
  trafficDensity: number | null;
  avgSpeed: number | null;
  incidentsToday: number;
}

export function LiveStatsCard({
  roadMode,
  trackedCount,
  trafficDensity,
  avgSpeed,
  incidentsToday,
}: LiveStatsCardProps) {
  const isMeasured = roadMode !== 'simulation' && trackedCount !== null;
  const provenanceLabel =
    roadMode === 'uploaded-video'
      ? 'REPLAY'
      : roadMode === 'live-camera'
        ? 'LIVE CV'
        : 'SIMULATION';

  return (
    <section className="flex h-full flex-col justify-between rounded-[16px] border border-[#DCE3EA] bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
      <div className="mb-3 flex items-center justify-between px-0.5">
        <div className="flex items-center gap-2">
          <BarChart2 className="h-[18px] w-[18px] text-[#15232C]" />
          <h2 className="text-[15.5px] font-semibold tracking-[-0.01em] text-[#15232C]">
            Measured & Fixture Stats
          </h2>
        </div>
        <span className="rounded-full border border-[#DCE3EA] bg-[#F3F5F9] px-2 py-0.5 text-[10.5px] font-semibold text-[#62727E]">
          {provenanceLabel}
        </span>
      </div>

      {/* Metrics with explicit denominator / em-dash when unmeasured */}
      <div className="grid flex-1 grid-cols-3 items-center gap-3 pt-1 text-center">
        <div className="rounded-xl bg-[#F8FAFC] p-2.5">
          <p className="text-[11px] font-medium text-[#62727E]">
            Corridor Occupancy
          </p>
          <p className="mt-1 font-mono text-[20px] leading-none font-bold text-[#15232C]">
            {trafficDensity !== null ? `${trafficDensity}%` : '—'}
          </p>
          <p className="mt-1.5 text-[10.5px] text-[#62727E]">
            {isMeasured
              ? `${trackedCount} tracked / 7 cap`
              : 'Fixture denominator'}
          </p>
        </div>

        <div className="rounded-xl bg-[#F8FAFC] p-2.5">
          <p className="text-[11px] font-medium text-[#62727E]">
            Est. Mean Speed
          </p>
          <p className="mt-1 font-mono text-[20px] leading-none font-bold text-[#15232C]">
            {avgSpeed !== null ? (
              <>
                {avgSpeed}{' '}
                <span className="text-[12px] font-semibold">km/h</span>
              </>
            ) : (
              '—'
            )}
          </p>
          <p className="mt-1.5 text-[10.5px] text-[#62727E]">
            {avgSpeed !== null
              ? isMeasured
                ? 'From ByteTrack px/s'
                : 'Seeded fixture'
              : 'No valid track speed'}
          </p>
        </div>

        <div className="rounded-xl bg-[#F8FAFC] p-2.5">
          <p className="text-[11px] font-medium text-[#62727E]">
            Active Alerts
          </p>
          <p className="mt-1 font-mono text-[20px] leading-none font-bold text-[#15232C]">
            {incidentsToday}
          </p>
          <p className="mt-1.5 text-[10.5px] text-[#62727E]">
            Persisted SQLite rows
          </p>
        </div>
      </div>
    </section>
  );
}
