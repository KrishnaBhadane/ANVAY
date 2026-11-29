import { useCallback, useEffect, useState } from 'react';
import {
  Download,
  FlaskConical,
  Pause,
  Play,
  RotateCcw,
  Square,
  StepForward,
} from 'lucide-react';
import { v1Api, type AdvisoryState } from '../../shared/api/v1Client';

interface ScenarioFixture {
  fixture_id: string;
  fixture_version: string;
  name: string;
  family: string;
  description: string;
  default_seed: number;
  duration_ms: number;
  step_ms: number;
  params: Record<string, unknown>;
}

interface ScenarioSnapshot {
  run_id: string;
  fixture_id: string;
  fixture_version: string;
  name: string;
  seed: number;
  status: string;
  sim_time_ms: number;
  duration_ms: number;
  source_mode: string;
  policy_version: string;
  params: Record<string, unknown>;
  capabilities: Array<{
    capability_id: string;
    name: string;
    status: string;
    reason_codes: string[];
  }>;
  sources: Array<{
    source_id: string;
    label: string;
    status: string;
  }>;
  decision: {
    advisory_state: AdvisoryState;
    reason_codes: string[];
    primary_message?: string;
    recipient_b_delivered?: boolean;
    recipient_c_delivered?: boolean;
    cache_expired?: boolean;
  };
  truth: Array<Record<string, unknown>>;
  timeline: Array<{
    sim_time_ms: number;
    advisory_state: AdvisoryState;
    reason_codes: string[];
    source_mode: string;
    policy_version: string;
  }>;
}

export function ScenarioLabPage() {
  const [fixtures, setFixtures] = useState<ScenarioFixture[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [seedInput, setSeedInput] = useState<number>(101);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [networkOnline, setNetworkOnline] = useState<boolean>(true);
  const [cameraCalibrated, setCameraCalibrated] = useState<boolean>(true);
  const [runSnap, setRunSnap] = useState<ScenarioSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    v1Api
      .listScenarios()
      .then((list) => {
        setFixtures(list);
        if (list.length > 0) {
          setSelectedId(list[0].fixture_id);
          setSeedInput(list[0].default_seed);
          setNetworkOnline(list[0].params.network_online !== false);
          setCameraCalibrated(list[0].params.camera_calibrated !== false);
        }
      })
      .catch((e) => setErrorMsg(e instanceof Error ? e.message : 'Failed to load scenarios'));
  }, []);

  const selectFixture = (fx: ScenarioFixture) => {
    setSelectedId(fx.fixture_id);
    setSeedInput(fx.default_seed);
    setNetworkOnline(fx.params.network_online !== false);
    setCameraCalibrated(fx.params.camera_calibrated !== false);
  };

  const handleStart = async () => {
    if (!selectedId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const snap = (await v1Api.startRun({
        fixture_id: selectedId,
        seed: seedInput,
        playback_rate: playbackRate,
        params: {
          network_online: networkOnline,
          camera_calibrated: cameraCalibrated,
        },
      })) as unknown as ScenarioSnapshot;
      setRunSnap(snap);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to start run');
    } finally {
      setLoading(false);
    }
  };

  const handleControl = useCallback(
    async (action: 'pause' | 'resume' | 'step' | 'reset' | 'stop' | 'tick') => {
      if (!runSnap) return;
      try {
        const snap = (await v1Api.controlRun(runSnap.run_id, action, {
          network_online: networkOnline,
          camera_calibrated: cameraCalibrated,
        })) as unknown as ScenarioSnapshot;
        setRunSnap(snap);
      } catch (e) {
        setErrorMsg(e instanceof Error ? e.message : 'Control action failed');
      }
    },
    [cameraCalibrated, networkOnline, runSnap]
  );

  // Auto-tick while status === 'RUNNING'
  useEffect(() => {
    if (!runSnap || runSnap.status !== 'RUNNING') return;
    if (runSnap.sim_time_ms >= runSnap.duration_ms) return;
    const id = window.setInterval(() => {
      void handleControl('tick');
    }, Math.max(150, Math.round(450 / playbackRate)));
    return () => window.clearInterval(id);
  }, [handleControl, playbackRate, runSnap]);

  const currentFixture = fixtures.find((f) => f.fixture_id === selectedId) ?? null;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-bold text-slate-800">
              Scenario Lab — Deterministic Seeded Simulator
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
              SIMULATION
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Select a versioned fixture, inject source faults, and compare ground-truth expectations against system decisions.
          </p>
        </div>
        {runSnap && (
          <a
            href={`/api/v1/reports/${encodeURIComponent(runSnap.run_id)}/export?format=json`}
            download
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200"
          >
            <Download className="w-3.5 h-3.5" />
            Export Run JSON
          </a>
        )}
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg text-xs">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left: Fixtures & Controls */}
        <div className="xl:col-span-5 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Fixture Catalog ({fixtures.length})
            </h3>
            <div className="space-y-2">
              {fixtures.map((fx) => (
                <button
                  key={fx.fixture_id}
                  onClick={() => selectFixture(fx)}
                  className={`w-full text-left rounded-lg border p-3 transition-colors ${
                    selectedId === fx.fixture_id
                      ? 'border-blue-500 bg-blue-50/70'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800">{fx.name}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono">
                      v{fx.fixture_version}
                    </span>
                  </div>
                  <div className="text-[11px] text-blue-600 font-medium mt-0.5">{fx.family}</div>
                  <p className="text-xs text-slate-500 mt-1">{fx.description}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Parameters & Fault Injection
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-slate-600">
                Seed
                <input
                  type="number"
                  value={seedInput}
                  onChange={(e) => setSeedInput(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
                />
              </label>
              <label className="text-xs text-slate-600">
                Playback Rate
                <select
                  value={playbackRate}
                  onChange={(e) => setPlaybackRate(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800 bg-white"
                >
                  <option value={0.5}>0.5×</option>
                  <option value={1}>1.0×</option>
                  <option value={2}>2.0×</option>
                  <option value={4}>4.0×</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={networkOnline}
                  onChange={(e) => setNetworkOnline(e.target.checked)}
                  className="accent-blue-600"
                />
                Network Online
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={cameraCalibrated}
                  onChange={(e) => setCameraCalibrated(e.target.checked)}
                  className="accent-blue-600"
                />
                Camera Calibrated
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                disabled={loading || !currentFixture}
                onClick={() => void handleStart()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                Start Run
              </button>
              {runSnap && (
                <>
                  <button
                    onClick={() =>
                      void handleControl(runSnap.status === 'RUNNING' ? 'pause' : 'resume')
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200"
                  >
                    {runSnap.status === 'RUNNING' ? (
                      <>
                        <Pause className="w-3.5 h-3.5" /> Pause
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" /> Resume
                      </>
                    )}
                  </button>
                  <button
                    onClick={() => void handleControl('step')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200"
                  >
                    <StepForward className="w-3.5 h-3.5" /> Step
                  </button>
                  <button
                    onClick={() => void handleControl('reset')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset
                  </button>
                  <button
                    onClick={() => void handleControl('stop')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-red-50 text-red-700 hover:bg-red-100"
                  >
                    <Square className="w-3.5 h-3.5" /> Stop
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right: Run State, Capability Matrix & Timeline */}
        <div className="xl:col-span-7 space-y-4">
          {!runSnap ? (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-8 text-center text-xs text-slate-500">
              Select a scenario fixture and click <strong>Start Run</strong> to step through deterministic evaluation and ground-truth comparison.
            </div>
          ) : (
            <>
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-800">{runSnap.name}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      runId={runSnap.run_id} • seed={runSnap.seed} • status={runSnap.status}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                      runSnap.decision.advisory_state === 'URGENT_CONFLICT'
                        ? 'bg-red-100 text-red-700'
                        : runSnap.decision.advisory_state === 'CAUTION'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-sky-50 text-sky-700'
                    }`}
                  >
                    {runSnap.decision.advisory_state}
                  </span>
                </div>

                {/* Progress bar */}
                <div>
                  <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                    <span>Sim Time: {runSnap.sim_time_ms} ms</span>
                    <span>Duration: {runSnap.duration_ms} ms</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-blue-600 transition-all"
                      style={{
                        width: `${Math.min(100, Math.round((runSnap.sim_time_ms / Math.max(1, runSnap.duration_ms)) * 100))}%`,
                      }}
                    />
                  </div>
                </div>

                {/* Decision & Ground Truth Comparison */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[11px] font-bold uppercase text-slate-500 mb-1">
                      System Decision
                    </div>
                    <div className="text-xs font-semibold text-slate-800">
                      {runSnap.decision.primary_message ?? runSnap.decision.advisory_state}
                    </div>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {runSnap.decision.reason_codes.map((rc) => (
                        <span
                          key={rc}
                          className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-mono text-slate-600"
                        >
                          {rc}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[11px] font-bold uppercase text-slate-500 mb-1">
                      Fixture Ground Truth
                    </div>
                    {runSnap.truth.length === 0 ? (
                      <div className="text-xs text-slate-600">No true conflict expected (safe crossing).</div>
                    ) : (
                      <pre className="text-[11px] font-mono text-slate-700 whitespace-pre-wrap">
                        {JSON.stringify(runSnap.truth, null, 2)}
                      </pre>
                    )}
                  </div>
                </div>
              </div>

              {/* Capability Matrix Snapshot */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  ARISE Capability Snapshot
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {runSnap.capabilities.map((cap) => (
                    <div
                      key={cap.capability_id}
                      className="rounded-lg border border-slate-200 px-3 py-2 flex items-center justify-between"
                    >
                      <span className="text-xs font-medium text-slate-700">{cap.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          cap.status === 'AVAILABLE'
                            ? 'bg-emerald-100 text-emerald-700'
                            : cap.status === 'LIMITED'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {cap.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Decision Timeline */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Decision Timeline
                </h4>
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 text-xs">
                  {runSnap.timeline
                    .slice()
                    .reverse()
                    .map((row, idx) => (
                      <div key={`${row.sim_time_ms}-${idx}`} className="py-1.5 flex items-center justify-between gap-2">
                        <span className="font-mono text-slate-500">{row.sim_time_ms}ms</span>
                        <span className="font-semibold text-slate-800">{row.advisory_state}</span>
                        <span className="font-mono text-[11px] text-slate-500 truncate max-w-[260px]">
                          {row.reason_codes.join(', ')}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
