import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  StepForward,
} from 'lucide-react';
import { v1Api, type AdvisoryState } from '../../shared/api/v1Client';

interface ActorState {
  actor_id: string;
  type: 'vehicle' | 'motorcycle' | 'pedestrian';
  x: number;
  y: number;
  vx: number;
  vy: number;
  length_m: number;
  width_m: number;
  uncertainty_m: number;
  history_count: number;
  history_duration_s: number;
  timestamp_ms: number;
}

interface OccluderRect {
  label: string;
  polygon: Array<[number, number]>;
}

interface VaciePreset {
  id: string;
  label: string;
  description: string;
  calibrationValid: boolean;
  staleOffsetMs: number;
  actors: Omit<ActorState, 'timestamp_ms'>[];
  occluders: OccluderRect[];
}

const PRESETS: VaciePreset[] = [
  {
    id: 'bus-occlusion',
    label: 'Bus Occlusion',
    description: 'Stopped transit bus blocks line-of-sight between ego vehicle and fast approaching motorcycle.',
    calibrationValid: true,
    staleOffsetMs: 0,
    actors: [
      {
        actor_id: 'ego',
        type: 'vehicle',
        x: -18,
        y: -2.0,
        vx: 9.0,
        vy: 0,
        length_m: 4.2,
        width_m: 1.8,
        uncertainty_m: 0.35,
        history_count: 6,
        history_duration_s: 1.2,
      },
      {
        actor_id: 'moto-1',
        type: 'motorcycle',
        x: 1.8,
        y: 22.0,
        vx: 0,
        vy: -11.0,
        length_m: 2.1,
        width_m: 0.9,
        uncertainty_m: 0.4,
        history_count: 6,
        history_duration_s: 1.2,
      },
    ],
    occluders: [
      {
        label: 'Stopped Bus',
        polygon: [
          [-10.0, 6.0],
          [-5.0, 6.0],
          [-5.0, 12.0],
          [-10.0, 12.0],
        ],
      },
    ],
  },
  {
    id: 'visible-conflict',
    label: 'Visible Conflict',
    description: 'Clear line-of-sight cross-traffic conflict inside 2s TTC.',
    calibrationValid: true,
    staleOffsetMs: 0,
    actors: [
      {
        actor_id: 'ego',
        type: 'vehicle',
        x: -14,
        y: -1.8,
        vx: 10.0,
        vy: 0,
        length_m: 4.2,
        width_m: 1.8,
        uncertainty_m: 0.3,
        history_count: 6,
        history_duration_s: 1.2,
      },
      {
        actor_id: 'car-cross',
        type: 'vehicle',
        x: 1.5,
        y: -14.0,
        vx: 0,
        vy: 10.0,
        length_m: 4.2,
        width_m: 1.8,
        uncertainty_m: 0.35,
        history_count: 6,
        history_duration_s: 1.2,
      },
    ],
    occluders: [],
  },
  {
    id: 'harmless-timed',
    label: 'Harmless Timed Crossing',
    description: 'Paths cross spatially, but ego clears the junction well before the cyclist arrives.',
    calibrationValid: true,
    staleOffsetMs: 0,
    actors: [
      {
        actor_id: 'ego',
        type: 'vehicle',
        x: -10,
        y: -1.8,
        vx: 12.0,
        vy: 0,
        length_m: 4.2,
        width_m: 1.8,
        uncertainty_m: 0.3,
        history_count: 6,
        history_duration_s: 1.2,
      },
      {
        actor_id: 'cyclist-late',
        type: 'pedestrian',
        x: 2.0,
        y: 26.0,
        vx: 0,
        vy: -3.5,
        length_m: 1.6,
        width_m: 0.9,
        uncertainty_m: 0.35,
        history_count: 6,
        history_duration_s: 1.2,
      },
    ],
    occluders: [],
  },
  {
    id: 'uncalibrated',
    label: 'Uncalibrated Fault',
    description: 'Planar homography missing or invalid; VACIE refuses spatial math and reports UNAVAILABLE.',
    calibrationValid: false,
    staleOffsetMs: 0,
    actors: [
      {
        actor_id: 'ego',
        type: 'vehicle',
        x: -14,
        y: -1.8,
        vx: 9.0,
        vy: 0,
        length_m: 4.2,
        width_m: 1.8,
        uncertainty_m: 0.35,
        history_count: 6,
        history_duration_s: 1.2,
      },
      {
        actor_id: 'moto-1',
        type: 'motorcycle',
        x: 1.8,
        y: 16.0,
        vx: 0,
        vy: -9.0,
        length_m: 2.1,
        width_m: 0.9,
        uncertainty_m: 0.4,
        history_count: 6,
        history_duration_s: 1.2,
      },
    ],
    occluders: [],
  },
  {
    id: 'stale-tracks',
    label: 'Stale Tracks',
    description: 'Incoming track timestamps exceed 750 ms freshness threshold; VACIE clears safely.',
    calibrationValid: true,
    staleOffsetMs: 1400,
    actors: [
      {
        actor_id: 'ego',
        type: 'vehicle',
        x: -14,
        y: -1.8,
        vx: 9.0,
        vy: 0,
        length_m: 4.2,
        width_m: 1.8,
        uncertainty_m: 0.35,
        history_count: 6,
        history_duration_s: 1.2,
      },
      {
        actor_id: 'moto-1',
        type: 'motorcycle',
        x: 1.8,
        y: 16.0,
        vx: 0,
        vy: -9.0,
        length_m: 2.1,
        width_m: 0.9,
        uncertainty_m: 0.4,
        history_count: 6,
        history_duration_s: 1.2,
      },
    ],
    occluders: [],
  },
];

interface CandidateResult {
  pair: string;
  target_id: string;
  target_type?: string;
  ttc_s: number;
  overlap_ratio: number;
  visibility: 'clear' | 'obstructed' | 'unknown';
  components?: { T: number; O: number; V: number; U: number };
  rank: number;
  qualified: boolean;
  severity: string;
  overlap_zone?: Array<{ x: number; y: number }>;
  reason: string;
}

export function VaciePage() {
  const [presetId, setPresetId] = useState<string>('bus-occlusion');
  const [calibrationValid, setCalibrationValid] = useState<boolean>(true);
  const [staleOffsetMs, setStaleOffsetMs] = useState<number>(0);
  const [egoSpeedScale, setEgoSpeedScale] = useState<number>(1.0);
  const [targetSpeedScale, setTargetSpeedScale] = useState<number>(1.0);
  const [playing, setPlaying] = useState<boolean>(false);
  const [simElapsedS, setSimElapsedS] = useState<number>(0);
  const [actors, setActors] = useState<ActorState[]>(() => {
    const p = PRESETS[0];
    const now = Date.now();
    return p.actors.map((a) => ({ ...a, timestamp_ms: now }));
  });
  const [occluders, setOccluders] = useState<OccluderRect[]>(PRESETS[0].occluders);
  const [advisoryState, setAdvisoryState] = useState<AdvisoryState>('MONITORING');
  const [reasonCodes, setReasonCodes] = useState<string[]>([]);
  const [candidates, setCandidates] = useState<CandidateResult[]>([]);
  const [primaryCandidate, setPrimaryCandidate] = useState<CandidateResult | null>(null);
  const [predictedPaths, setPredictedPaths] = useState<Record<string, Array<{ t: number; x: number; y: number }>>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const timerRef = useRef<number | null>(null);

  const evaluateActors = useCallback(
    async (
      currentActors: ActorState[],
      calValid: boolean,
      occ: OccluderRect[],
      staleMs: number
    ) => {
      try {
        const now = Date.now();
        const payloadActors = currentActors.map((a, idx) => ({
          ...a,
          vx: idx === 0 ? a.vx * egoSpeedScale : a.vx * targetSpeedScale,
          vy: idx === 0 ? a.vy * egoSpeedScale : a.vy * targetSpeedScale,
          timestamp_ms: now - staleMs,
        }));
        const res = await v1Api.evaluateVacie({
          now_ms: now,
          calibration_valid: calValid,
          actors: payloadActors,
          occluders: occ.map((o) => ({ label: o.label, polygon: o.polygon })),
          policy_mode: 'VACIE',
          source_mode: 'SIMULATION',
        });
        setAdvisoryState(res.advisory_state);
        setReasonCodes(res.reason_codes);
        setCandidates(res.candidates as unknown as CandidateResult[]);
        setPrimaryCandidate(res.primary_candidate as unknown as CandidateResult | null);
        setPredictedPaths(res.predicted_paths ?? {});
        setErrorMsg(null);
      } catch (e) {
        setErrorMsg(e instanceof Error ? e.message : 'VACIE evaluation error');
      }
    },
    [egoSpeedScale, targetSpeedScale]
  );

  const loadPreset = useCallback(
    async (pid: string) => {
      const p = PRESETS.find((item) => item.id === pid) ?? PRESETS[0];
      setPlaying(false);
      setPresetId(p.id);
      setSimElapsedS(0);
      setCalibrationValid(p.calibrationValid);
      setStaleOffsetMs(p.staleOffsetMs);
      setEgoSpeedScale(1.0);
      setTargetSpeedScale(1.0);
      const now = Date.now();
      const initActors = p.actors.map((a) => ({ ...a, timestamp_ms: now }));
      setActors(initActors);
      setOccluders(p.occluders);
      await evaluateActors(initActors, p.calibrationValid, p.occluders, p.staleOffsetMs);
    },
    [evaluateActors]
  );

  useEffect(() => {
    let active = true;
    const p = PRESETS[0];
    const now = Date.now();
    const initActors = p.actors.map((a) => ({ ...a, timestamp_ms: now }));
    v1Api
      .evaluateVacie({
        now_ms: now,
        calibration_valid: p.calibrationValid,
        actors: initActors,
        occluders: p.occluders.map((o) => ({ label: o.label, polygon: o.polygon })),
        policy_mode: 'VACIE',
        source_mode: 'SIMULATION',
      })
      .then((res) => {
        if (!active) return;
        setAdvisoryState(res.advisory_state);
        setReasonCodes(res.reason_codes);
        setCandidates(res.candidates as unknown as CandidateResult[]);
        setPrimaryCandidate(res.primary_candidate as unknown as CandidateResult | null);
        setPredictedPaths(res.predicted_paths ?? {});
        setErrorMsg(null);
      })
      .catch((e) => {
        if (active) setErrorMsg(e instanceof Error ? e.message : 'VACIE evaluation error');
      });
    return () => {
      active = false;
    };
  }, []);

  const stepSimulation = useCallback(
    (dtS = 0.2) => {
      setActors((prev) => {
        const next = prev.map((a, idx) => {
          const scale = idx === 0 ? egoSpeedScale : targetSpeedScale;
          return {
            ...a,
            x: Number((a.x + a.vx * scale * dtS).toFixed(2)),
            y: Number((a.y + a.vy * scale * dtS).toFixed(2)),
            timestamp_ms: Date.now(),
          };
        });
        void evaluateActors(next, calibrationValid, occluders, staleOffsetMs);
        return next;
      });
      setSimElapsedS((t) => Number((t + dtS).toFixed(1)));
    },
    [calibrationValid, egoSpeedScale, evaluateActors, occluders, staleOffsetMs, targetSpeedScale]
  );

  useEffect(() => {
    if (!playing) {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      timerRef.current = null;
      return;
    }
    timerRef.current = window.setInterval(() => {
      stepSimulation(0.2);
    }, 250);
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    };
  }, [playing, stepSimulation]);

  // Coordinate mapping: [-30, 30] meters -> SVG 560x420
  const toSvgX = (xm: number) => 280 + xm * 8.5;
  const toSvgY = (ym: number) => 210 - ym * 6.5;

  const currentPreset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0];

  const badgeTone =
    advisoryState === 'URGENT_CONFLICT'
      ? 'bg-red-100 text-red-700 border-red-200'
      : advisoryState === 'CAUTION'
      ? 'bg-amber-100 text-amber-800 border-amber-200'
      : advisoryState === 'UNAVAILABLE'
      ? 'bg-slate-200 text-slate-700 border-slate-300'
      : 'bg-sky-50 text-sky-700 border-sky-200';

  return (
    <div className="space-y-4">
      {/* Controls & Presets */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-slate-800">
              VACIE — Visibility-Aware Conflict Intelligence
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
              SIMULATION
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">{currentPreset.description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => void loadPreset(p.id)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                presetId === p.id
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg text-xs">
          {errorMsg}
        </div>
      )}

      {/* 8 / 4 Split Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Top-down Junction Metric Plot */}
        <div className="xl:col-span-8 bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${badgeTone}`}>
                {advisoryState}
              </span>
              <span className="text-xs font-mono text-slate-500">t = {simElapsedS.toFixed(1)}s</span>
              <span className="text-xs text-slate-500">
                Horizon: 3.0s • Homography: {calibrationValid ? 'Valid' : 'Invalid'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setPlaying((p) => !p)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700"
              >
                {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {playing ? 'Pause' : 'Play'}
              </button>
              <button
                onClick={() => stepSimulation(0.2)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200"
              >
                <StepForward className="w-3.5 h-3.5" />
                Step
              </button>
              <button
                onClick={() => void loadPreset(presetId)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-950 overflow-hidden">
            <svg viewBox="0 0 560 420" className="w-full h-[360px]">
              {/* Metric Grid & Intersection Box */}
              <rect x="0" y="0" width="560" height="420" fill="#0f172a" />
              <rect x="0" y="175" width="560" height="70" fill="#1e293b" />
              <rect x="245" y="0" width="70" height="420" fill="#1e293b" />
              <line x1="0" y1="210" x2="560" y2="210" stroke="#475569" strokeDasharray="6 6" />
              <line x1="280" y1="0" x2="280" y2="420" stroke="#475569" strokeDasharray="6 6" />

              {/* Occluders */}
              {occluders.map((occ) => {
                const pts = occ.polygon
                  .map(([x, y]) => `${toSvgX(x)},${toSvgY(y)}`)
                  .join(' ');
                return (
                  <g key={occ.label}>
                    <polygon
                      points={pts}
                      fill="#f59e0b"
                      fillOpacity="0.28"
                      stroke="#f59e0b"
                      strokeWidth="1.5"
                    />
                    <text
                      x={toSvgX(occ.polygon[0][0])}
                      y={toSvgY(occ.polygon[0][1]) - 6}
                      fill="#fcd34d"
                      fontSize="10"
                      fontWeight="600"
                    >
                      {occ.label}
                    </text>
                  </g>
                );
              })}

              {/* Line of sight ray */}
              {actors.length >= 2 && (
                <line
                  x1={toSvgX(actors[0].x)}
                  y1={toSvgY(actors[0].y)}
                  x2={toSvgX(actors[1].x)}
                  y2={toSvgY(actors[1].y)}
                  stroke={
                    primaryCandidate?.visibility === 'obstructed' ? '#f97316' : '#38bdf8'
                  }
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                />
              )}

              {/* Predicted 3s Paths */}
              {Object.entries(predictedPaths).map(([actorId, pts]) => {
                const poly = pts.map((pt) => `${toSvgX(pt.x)},${toSvgY(pt.y)}`).join(' ');
                return (
                  <polyline
                    key={actorId}
                    points={poly}
                    fill="none"
                    stroke={actorId === 'ego' ? '#3b82f6' : '#ef4444'}
                    strokeWidth="2"
                    strokeDasharray="5 4"
                    opacity="0.85"
                  />
                );
              })}

              {/* Predicted Overlap Polygon */}
              {primaryCandidate?.overlap_zone && primaryCandidate.overlap_zone.length >= 3 && (
                <polygon
                  points={primaryCandidate.overlap_zone
                    .map((p) => `${toSvgX(p.x)},${toSvgY(p.y)}`)
                    .join(' ')}
                  fill="#ef4444"
                  fillOpacity="0.45"
                  stroke="#fca5a5"
                  strokeWidth="1.5"
                />
              )}

              {/* Actors */}
              {actors.map((a) => {
                const cx = toSvgX(a.x);
                const cy = toSvgY(a.y);
                const wPx = Math.max(12, a.length_m * 7);
                const hPx = Math.max(8, a.width_m * 7);
                const isEgo = a.actor_id === 'ego';
                return (
                  <g key={a.actor_id}>
                    <rect
                      x={cx - wPx / 2}
                      y={cy - hPx / 2}
                      width={wPx}
                      height={hPx}
                      rx="3"
                      fill={isEgo ? '#2563eb' : a.type === 'motorcycle' ? '#f97316' : '#ec4899'}
                      stroke="#ffffff"
                      strokeWidth="1.2"
                    />
                    <text
                      x={cx}
                      y={cy - hPx / 2 - 5}
                      textAnchor="middle"
                      fill="#e2e8f0"
                      fontSize="10"
                      fontWeight="600"
                    >
                      {a.actor_id} ({(Math.hypot(a.vx, a.vy) * (isEgo ? egoSpeedScale : targetSpeedScale)).toFixed(1)} m/s)
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Interactive Speed & Fault Sliders */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
            <label className="text-xs text-slate-600 flex flex-col gap-1">
              <span>Ego Speed Scale: {egoSpeedScale.toFixed(2)}×</span>
              <input
                type="range"
                min="0.4"
                max="1.6"
                step="0.05"
                value={egoSpeedScale}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setEgoSpeedScale(v);
                }}
                onMouseUp={() => void evaluateActors(actors, calibrationValid, occluders, staleOffsetMs)}
                className="accent-blue-600"
              />
            </label>
            <label className="text-xs text-slate-600 flex flex-col gap-1">
              <span>Target Speed Scale: {targetSpeedScale.toFixed(2)}×</span>
              <input
                type="range"
                min="0.4"
                max="1.6"
                step="0.05"
                value={targetSpeedScale}
                onChange={(e) => setTargetSpeedScale(Number(e.target.value))}
                onMouseUp={() => void evaluateActors(actors, calibrationValid, occluders, staleOffsetMs)}
                className="accent-blue-600"
              />
            </label>
            <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              <span className="text-xs font-medium text-slate-700">Planar Calibration</span>
              <button
                onClick={() => {
                  const nextCal = !calibrationValid;
                  setCalibrationValid(nextCal);
                  void evaluateActors(actors, nextCal, occluders, staleOffsetMs);
                }}
                className={`px-2 py-1 rounded text-xs font-semibold ${
                  calibrationValid
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-red-100 text-red-700'
                }`}
              >
                {calibrationValid ? 'Valid' : 'Invalid'}
              </button>
            </div>
          </div>
        </div>

        {/* Right Inspector: Ranked Pair Table & Equation Breakdown */}
        <div className="xl:col-span-4 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800">Conflict Pair Inspector</h3>
              <span className="text-[11px] font-mono text-slate-400">
                R = 0.45T + 0.25O + 0.20V + 0.10U
              </span>
            </div>

            {reasonCodes.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {reasonCodes.map((code) => (
                  <span
                    key={code}
                    className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-mono"
                  >
                    {code}
                  </span>
                ))}
              </div>
            )}

            {candidates.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 flex items-center gap-2">
                {advisoryState === 'UNAVAILABLE' ? (
                  <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
                <span>
                  {advisoryState === 'UNAVAILABLE'
                    ? 'Spatial prediction blocked (calibration invalid or stale tracks).'
                    : 'No simultaneous 3s occupancy overlap detected.'}
                </span>
              </div>
            ) : (
              <div className="space-y-2.5">
                {candidates.map((c) => (
                  <div
                    key={c.pair}
                    className={`rounded-lg border p-3 space-y-2 ${
                      c.severity === 'urgent'
                        ? 'border-red-200 bg-red-50/70'
                        : c.severity === 'caution'
                        ? 'border-amber-200 bg-amber-50/60'
                        : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800">{c.pair}</span>
                      <span className="text-xs font-bold font-mono text-slate-900">
                        Rank {c.rank.toFixed(3)}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-[11px]">
                      <div className="bg-white rounded border border-slate-200 p-1.5">
                        <div className="text-slate-400">TTC</div>
                        <div className="font-semibold text-slate-800">{c.ttc_s.toFixed(2)}s</div>
                      </div>
                      <div className="bg-white rounded border border-slate-200 p-1.5">
                        <div className="text-slate-400">Overlap</div>
                        <div className="font-semibold text-slate-800">
                          {Math.round(c.overlap_ratio * 100)}%
                        </div>
                      </div>
                      <div className="bg-white rounded border border-slate-200 p-1.5">
                        <div className="text-slate-400">LoS</div>
                        <div className="font-semibold text-slate-800 inline-flex items-center gap-1">
                          {c.visibility === 'obstructed' ? (
                            <EyeOff className="w-3 h-3 text-orange-600" />
                          ) : (
                            <Eye className="w-3 h-3 text-sky-600" />
                          )}
                          {c.visibility}
                        </div>
                      </div>
                    </div>
                    {c.components && (
                      <div className="grid grid-cols-4 gap-1 text-[10px] font-mono text-slate-600">
                        <span>T={c.components.T}</span>
                        <span>O={c.components.O}</span>
                        <span>V={c.components.V}</span>
                        <span>U={c.components.U}</span>
                      </div>
                    )}
                    <p className="text-[11px] text-slate-600">{c.reason}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
