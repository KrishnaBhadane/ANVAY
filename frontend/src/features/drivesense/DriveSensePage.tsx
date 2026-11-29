import { useCallback, useEffect, useState } from 'react';
import { Activity, Download, Play, RotateCcw } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { v1Api } from '../../shared/api/v1Client';

type TracePresetId =
  | 'sustained-braking'
  | 'single-spike'
  | 'cornering'
  | 'mount-invalid'
  | 'missing-speed';

interface TracePreset {
  id: TracePresetId;
  name: string;
  desc: string;
  calibrated: boolean;
  buildSamples: () => Array<Record<string, unknown>>;
}

const TRACE_PRESETS: TracePreset[] = [
  {
    id: 'sustained-braking',
    name: 'Sustained Harsh Braking (≥0.4s)',
    desc: 'Emits 1 POSSIBLE_SUDDEN_BRAKING_ZONE candidate & feeds RoadMemory.',
    calibrated: true,
    buildSamples: () =>
      Array.from({ length: 30 }, (_, i) => ({
        timestamp_ms: 1700000000000 + i * 100,
        ax_mps2: i >= 8 && i <= 16 ? -4.3 : 0.1,
        ay_mps2: 0.05,
        az_mps2: 9.81,
        gz_rad: 0.01,
        speed_kmh: i >= 8 ? Math.max(18, 48 - (i - 8) * 3) : 48,
        lat: 18.5225,
        lon: 73.856,
        heading_deg: 0,
        accuracy_m: 6.0,
        mount_valid: true,
      })),
  },
  {
    id: 'single-spike',
    name: 'Brief Single Spike (100ms)',
    desc: 'Transient 100ms spike must emit 0 motion candidate events.',
    calibrated: true,
    buildSamples: () =>
      Array.from({ length: 25 }, (_, i) => ({
        timestamp_ms: 1700000000000 + i * 100,
        ax_mps2: i === 12 ? -4.9 : 0.05,
        ay_mps2: 0.0,
        az_mps2: 9.81,
        speed_kmh: 46,
        lat: 18.5225,
        lon: 73.856,
        heading_deg: 0,
        accuracy_m: 6.0,
        mount_valid: true,
      })),
  },
  {
    id: 'cornering',
    name: 'Sustained Lateral Cornering (≥0.5s)',
    desc: 'Lateral |ay| ≥ 2.5 m/s² corroborated by gyro yaw rate.',
    calibrated: true,
    buildSamples: () =>
      Array.from({ length: 28 }, (_, i) => ({
        timestamp_ms: 1700000000000 + i * 100,
        ax_mps2: -0.2,
        ay_mps2: i >= 8 && i <= 17 ? 3.1 : 0.1,
        az_mps2: 9.81,
        gz_rad: i >= 8 && i <= 17 ? 0.34 : 0.01,
        speed_kmh: 36,
        lat: 18.5225,
        lon: 73.856,
        heading_deg: 0,
        accuracy_m: 6.0,
        mount_valid: true,
      })),
  },
  {
    id: 'mount-invalid',
    name: 'Mount Shift / Timestamp Gap Fault',
    desc: 'Mount invalidation & >250ms gap suppress axis-specific classification.',
    calibrated: true,
    buildSamples: () => [
      { timestamp_ms: 1700000000000, ax_mps2: -4.2, ay_mps2: 0, az_mps2: 9.81, mount_valid: false },
      { timestamp_ms: 1700000000100, ax_mps2: -4.4, ay_mps2: 0, az_mps2: 9.81, mount_valid: false },
      { timestamp_ms: 1700000000600, ax_mps2: -4.5, ay_mps2: 0, az_mps2: 9.81, mount_valid: true },
      { timestamp_ms: 1700000000700, ax_mps2: -4.5, ay_mps2: 0, az_mps2: 9.81, mount_valid: true },
    ],
  },
  {
    id: 'missing-speed',
    name: 'IMU Only (Missing GPS Speed)',
    desc: 'Speed displays unavailable (—) without fabricated speed values.',
    calibrated: true,
    buildSamples: () =>
      Array.from({ length: 24 }, (_, i) => ({
        timestamp_ms: 1700000000000 + i * 100,
        ax_mps2: i >= 6 && i <= 13 ? -3.8 : 0.0,
        ay_mps2: 0.0,
        az_mps2: 9.81,
        speed_kmh: null,
        mount_valid: true,
      })),
  },
];

export function DriveSensePage() {
  const [presetId, setPresetId] = useState<TracePresetId>('sustained-braking');
  const [feedRoadMemory, setFeedRoadMemory] = useState(true);
  const [result, setResult] = useState<Awaited<
    ReturnType<typeof v1Api.processDriveSense>
  > | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runTrace = useCallback(
    async (pid: TracePresetId) => {
      const preset = TRACE_PRESETS.find((p) => p.id === pid) ?? TRACE_PRESETS[0];
      setLoading(true);
      setError(null);
      try {
        const res = await v1Api.processDriveSense({
          source_id: 'phone-imu-01',
          source_group: 'client-A',
          source_mode: 'REPLAY',
          calibrated: preset.calibrated,
          samples: preset.buildSamples(),
          feed_roadmemory: feedRoadMemory,
        });
        setResult(res);
        setSelectedEventId(res.events[0]?.event_id ?? null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'DriveSense failed');
      } finally {
        setLoading(false);
      }
    },
    [feedRoadMemory]
  );

  useEffect(() => {
    let active = true;
    const preset = TRACE_PRESETS.find((p) => p.id === presetId) ?? TRACE_PRESETS[0];
    v1Api
      .processDriveSense({
        source_id: 'phone-imu-01',
        source_group: 'client-A',
        source_mode: 'REPLAY',
        calibrated: preset.calibrated,
        samples: preset.buildSamples(),
        feed_roadmemory: feedRoadMemory,
      })
      .then((res) => {
        if (!active) return;
        setError(null);
        setResult(res);
        setSelectedEventId(res.events[0]?.event_id ?? null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'DriveSense failed');
      });
    return () => {
      active = false;
    };
  }, [presetId, feedRoadMemory]);

  const events = result?.events ?? [];
  const selectedEv =
    events.find((e) => e.event_id === selectedEventId) ?? events[0] ?? null;

  const chartData = (result?.series ?? []).map((pt, idx) => ({
    idx,
    t: `${(idx * 0.1).toFixed(1)}s`,
    ax: pt.ax_mps2,
    ay: pt.ay_mps2,
    speed: pt.speed_kmh,
  }));

  const latestSpeed =
    result?.series.length && result.series[result.series.length - 1].speed_kmh !== null
      ? `${result.series[result.series.length - 1].speed_kmh} km/h`
      : 'Unavailable (no GPS speed)';

  const handleExport = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `drivesense-${presetId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Header + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[#DCE3EA] bg-white p-5">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-[#176B73]" />
            <h2 className="text-[18px] font-bold text-[#15232C]">
              DriveSense — IMU Motion & Behaviour Intelligence
            </h2>
          </div>
          <p className="mt-1 text-[13px] text-[#62727E]">
            0.3s smoothed vehicle-frame acceleration, sustained-window rules,
            3s cooldown, and mount/gap suppression. Latest speed:{' '}
            <span className="font-mono font-semibold text-[#15232C]">
              {latestSpeed}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#DCE3EA] bg-[#F8FAFC] px-3 py-2 text-xs font-medium text-[#15232C]">
            <input
              type="checkbox"
              checked={feedRoadMemory}
              onChange={(e) => setFeedRoadMemory(e.target.checked)}
              className="accent-[#1768EE]"
            />
            Feed RoadMemory
          </label>
          <button
            type="button"
            onClick={() => void runTrace(presetId)}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#1768EE] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1255D6]"
          >
            <Play className="h-3.5 w-3.5" />
            {loading ? 'Processing...' : 'Run Trace'}
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={!result}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#DCE3EA] bg-white px-3.5 py-2 text-xs font-semibold text-[#15232C] hover:bg-[#F3F5F9]"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
        </div>
      </div>

      {/* Trace Selector Pills */}
      <div className="flex flex-wrap gap-2">
        {TRACE_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setPresetId(p.id)}
            className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              presetId === p.id
                ? 'border-[#1768EE] bg-[#EDF4FF] text-[#1768EE]'
                : 'border-[#DCE3EA] bg-white text-[#62727E] hover:text-[#15232C]'
            }`}
          >
            {p.name}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-[#C94343]">
          {error}
        </div>
      )}

      {/* 12-Col Grid: Signal Chart (8) + Event Inspector (4) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-[16px] border border-[#DCE3EA] bg-white p-5 lg:col-span-8">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-[15.5px] font-bold text-[#15232C]">
              Time-Aligned Vehicle Acceleration (m/s²)
            </h3>
            <span className="font-mono text-xs text-[#62727E]">
              Harsh Brake ≤ -3.0 | Accel ≥ +3.0 | Cornering |ay| ≥ 2.5
            </span>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EAEFF6" />
                <XAxis dataKey="t" tick={{ fontSize: 11, fill: '#62727E' }} />
                <YAxis
                  domain={[-6, 6]}
                  tick={{ fontSize: 11, fill: '#62727E' }}
                  label={{
                    value: 'm/s²',
                    angle: -90,
                    position: 'insideLeft',
                    fontSize: 11,
                  }}
                />
                <Tooltip />
                <ReferenceLine y={-3.0} stroke="#C94343" strokeDasharray="4 4" />
                <ReferenceLine y={3.0} stroke="#A8650B" strokeDasharray="4 4" />
                <Line
                  type="monotone"
                  dataKey="ax"
                  name="Longitudinal ax (m/s²)"
                  stroke="#1768EE"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="ay"
                  name="Lateral ay (m/s²)"
                  stroke="#176B73"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Event Inspector */}
        <aside className="rounded-[16px] border border-[#DCE3EA] bg-white p-5 lg:col-span-4">
          <h3 className="text-[15.5px] font-bold text-[#15232C]">
            Event Inspector
          </h3>
          {selectedEv ? (
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <p className="font-semibold text-[#62727E]">Candidate Type</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-[#15232C]">
                  {selectedEv.category}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-[#F8FAFC] p-2.5">
                  <p className="text-[#62727E]">Peak</p>
                  <p className="font-mono text-sm font-bold text-[#15232C]">
                    {selectedEv.peak_value} {selectedEv.unit}
                  </p>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] p-2.5">
                  <p className="text-[#62727E]">Quality</p>
                  <p className="font-mono text-sm font-bold text-[#15232C]">
                    {selectedEv.quality_score}
                  </p>
                </div>
              </div>
              <div>
                <p className="font-semibold text-[#62727E]">Window</p>
                <p className="font-mono text-[#15232C]">
                  {selectedEv.start_ms} → {selectedEv.end_ms} (
                  {selectedEv.end_ms - selectedEv.start_ms} ms)
                </p>
              </div>
              <div>
                <p className="font-semibold text-[#62727E]">
                  Location Uncertainty
                </p>
                <p className="font-mono text-[#15232C]">
                  {selectedEv.location_uncertainty_m !== null
                    ? `±${selectedEv.location_uncertainty_m} m`
                    : '— (No GPS fix)'}
                </p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                <p className="font-semibold text-[#A8650B]">
                  Physical Cause Boundary
                </p>
                <p className="mt-0.5 text-[#15232C]">
                  {selectedEv.cause_label}
                </p>
              </div>
              {selectedEv.passport_id && (
                <p className="font-mono text-[11px] text-[#176B73]">
                  Linked Passport: {selectedEv.passport_id}
                </p>
              )}
            </div>
          ) : (
            <div className="mt-6 rounded-xl border border-[#DCE3EA] bg-[#F8FAFC] p-4 text-xs text-[#62727E]">
              <RotateCcw className="mb-1.5 h-4 w-4 text-[#176B73]" />
              No sustained motion events qualified for this trace (brief spikes
              and invalid mount windows are suppressed).
            </div>
          )}
        </aside>
      </div>

      {/* Events Table */}
      <div className="overflow-x-auto rounded-[16px] border border-[#DCE3EA] bg-white p-5">
        <h3 className="mb-3 text-[15px] font-bold text-[#15232C]">
          Detected & Suppressed Motion Records ({events.length})
        </h3>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#DCE3EA] text-[#62727E]">
            <tr>
              <th className="py-2 pr-4">Event ID</th>
              <th className="py-2 pr-4">Category</th>
              <th className="py-2 pr-4">Peak</th>
              <th className="py-2 pr-4">Status</th>
              <th className="py-2 pr-4">Reasons</th>
              <th className="py-2">Note</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAEFF6]">
            {events.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-4 text-center text-[#62727E]">
                  Zero qualifying sustained events emitted.
                </td>
              </tr>
            ) : (
              events.map((ev) => (
                <tr
                  key={ev.event_id}
                  onClick={() => setSelectedEventId(ev.event_id)}
                  className="cursor-pointer hover:bg-[#F3F7FF]"
                >
                  <td className="py-2.5 pr-4 font-mono">{ev.event_id}</td>
                  <td className="py-2.5 pr-4 font-semibold">{ev.category}</td>
                  <td className="py-2.5 pr-4 font-mono">
                    {ev.peak_value} {ev.unit}
                  </td>
                  <td className="py-2.5 pr-4">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                        ev.suppressed
                          ? 'bg-slate-100 text-[#62727E]'
                          : 'bg-[#E6F4F5] text-[#176B73]'
                      }`}
                    >
                      {ev.suppressed ? 'SUPPRESSED' : 'CANDIDATE'}
                    </span>
                  </td>
                  <td className="py-2.5 pr-4 font-mono text-[11px]">
                    {ev.reason_codes.join(', ')}
                  </td>
                  <td className="py-2.5 text-[#62727E]">{ev.cause_label}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
