import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  RefreshCw,
  ShieldAlert,
  WifiOff,
  XCircle,
} from 'lucide-react';
import {
  v1Api,
  type CapabilitiesResponse,
  type CapabilityItemData,
  type PrimaryAdvisoryData,
} from '../../shared/api/v1Client';

interface OverviewSensorsPageProps {
  mode: 'overview' | 'sensors';
  onCapabilityUpdate?: () => void;
}

const CAP_BADGE: Record<string, string> = {
  AVAILABLE: 'bg-[#E6F4F5] text-[#176B73] border-[#B6DFE2]',
  LIMITED: 'bg-amber-50 text-[#A8650B] border-amber-200',
  UNAVAILABLE: 'bg-slate-100 text-[#62727E] border-[#DCE3EA]',
};

const SRC_BADGE: Record<string, string> = {
  VALID: 'text-[#176B73]',
  LIMITED: 'text-[#A8650B]',
  UNAVAILABLE: 'text-[#62727E]',
  DISCONNECTED: 'text-[#C94343]',
};

export function OverviewSensorsPage({
  mode,
  onCapabilityUpdate,
}: OverviewSensorsPageProps) {
  const [data, setData] = useState<CapabilitiesResponse | null>(null);
  const [advisory, setAdvisory] = useState<PrimaryAdvisoryData | null>(null);
  const [selectedId, setSelectedId] = useState<string>('metric_vacie');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyFault, setBusyFault] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [cap, advRes] = await Promise.all([
        v1Api.getCapabilities(),
        v1Api.getAdvisories('recipient-B'),
      ]);
      setError(null);
      setData(cap);
      setAdvisory(advRes.primary_advisory);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load ARISE state');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const [cap, advRes] = await Promise.all([
          v1Api.getCapabilities(),
          v1Api.getAdvisories('recipient-B'),
        ]);
        if (!active) return;
        setError(null);
        setData(cap);
        setAdvisory(advRes.primary_advisory);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load ARISE state');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    const timer = window.setInterval(() => {
      void run();
    }, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);
  void loadAll;

  const triggerFault = async (body: Record<string, unknown>) => {
    setBusyFault(true);
    try {
      const updated = await v1Api.faultSource(body);
      setData(updated);
      const advRes = await v1Api.getAdvisories('recipient-B');
      setAdvisory(advRes.primary_advisory);
      onCapabilityUpdate?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fault update failed');
    } finally {
      setBusyFault(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="rounded-[16px] border border-[#DCE3EA] bg-white p-8 text-sm text-[#62727E]">
        Loading ARISE capability registry...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-[16px] border border-red-200 bg-red-50 p-6 text-sm text-[#C94343]">
        {error}
      </div>
    );
  }

  const capabilities = data?.capabilities ?? [];
  const selectedCap: CapabilityItemData | undefined =
    capabilities.find((c) => c.capability_id === selectedId) ?? capabilities[0];

  return (
    <div className="space-y-5">
      {/* Header Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[#DCE3EA] bg-white p-5">
        <div>
          <div className="flex items-center gap-2">
            <Cpu className="h-5 w-5 text-[#176B73]" />
            <h2 className="text-[18px] font-bold text-[#15232C]">
              {mode === 'overview'
                ? 'ARISE — Active Capabilities & System Overview'
                : 'ARISE — Sensor Health, Provenance & Fault Injection'}
            </h2>
          </div>
          <p className="mt-1 text-[13px] text-[#62727E]">
            Coexisting Lite, Vision, Connect, and Edge input families evaluated
            deterministically by freshness, consent, mount, and calibration.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#DCE3EA] bg-[#F3F5F9] px-3.5 py-2 text-xs font-semibold text-[#15232C] hover:bg-slate-200/70"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Recompute Gate
        </button>
      </div>

      {/* 4 Compact Source Tiles */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {(data?.sources ?? []).map((src) => (
          <div
            key={src.source_id}
            className="rounded-[14px] border border-[#DCE3EA] bg-white p-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#62727E] uppercase">
                {src.source_kind}
              </span>
              <span
                className={`text-xs font-bold ${SRC_BADGE[src.status] ?? 'text-[#62727E]'}`}
              >
                {src.status}
              </span>
            </div>
            <p className="mt-1 text-[14.5px] font-semibold text-[#15232C]">
              {src.label}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[#62727E]">
              <span>
                Freshness:{' '}
                {src.freshness_ms !== null ? `${src.freshness_ms} ms` : '—'}
              </span>
              <span>
                Cov:{' '}
                {src.coverage !== null
                  ? `${Math.round(src.coverage * 100)}%`
                  : '—'}
              </span>
              {src.accuracy_m !== null && (
                <span>Acc: ±{src.accuracy_m} m</span>
              )}
            </div>
            {src.reason_code && (
              <p className="mt-2 inline-block rounded bg-slate-100 px-2 py-0.5 font-mono text-[10.5px] text-[#15232C]">
                {src.reason_code}
              </p>
            )}
          </div>
        ))}
      </div>

      {/* Main 12-Col Grid: Capability Registry (8) + Reason Inspector (4) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-3 rounded-[16px] border border-[#DCE3EA] bg-white p-5 lg:col-span-8">
          <div className="flex items-center justify-between">
            <h3 className="text-[15.5px] font-bold text-[#15232C]">
              Capability Registry
            </h3>
            <span className="text-xs text-[#62727E]">
              Click any capability to inspect prerequisites & recovery
            </span>
          </div>

          <div className="divide-y divide-[#EAEFF6]">
            {capabilities.map((cap) => {
              const selected = cap.capability_id === selectedCap?.capability_id;
              return (
                <button
                  key={cap.capability_id}
                  type="button"
                  onClick={() => setSelectedId(cap.capability_id)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3.5 py-3 text-left transition-colors ${
                    selected ? 'bg-[#F3F7FF]' : 'hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-[#E6F4F5] px-2 py-0.5 text-[10.5px] font-bold text-[#176B73]">
                        {cap.input_family}
                      </span>
                      <span className="text-[14px] font-semibold text-[#15232C]">
                        {cap.name}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#62727E]">
                      {cap.reason_codes.length > 0
                        ? `Reasons: ${cap.reason_codes.join(', ')}`
                        : `Active inputs: ${cap.available_inputs.join(', ')}`}
                    </p>
                  </div>

                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-bold ${
                      CAP_BADGE[cap.status]
                    }`}
                  >
                    {cap.status === 'AVAILABLE' ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : cap.status === 'LIMITED' ? (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5" />
                    )}
                    {cap.status}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Interactive Source-Loss Controls */}
          <div className="mt-4 rounded-xl border border-[#DCE3EA] bg-[#F8FAFC] p-4">
            <p className="text-xs font-bold tracking-wide text-[#15232C] uppercase">
              Deterministic Source-Loss & Recovery Controls
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyFault}
                onClick={() =>
                  void triggerFault({
                    source_key: 'camera',
                    present: false,
                    calibration_valid: false,
                  })
                }
                className="cursor-pointer rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#C94343] hover:bg-red-50"
              >
                Remove Camera
              </button>
              <button
                type="button"
                disabled={busyFault}
                onClick={() =>
                  void triggerFault({
                    source_key: 'camera',
                    present: true,
                    calibration_valid: true,
                    coverage: 1.0,
                  })
                }
                className="cursor-pointer rounded-lg border border-[#B6DFE2] bg-[#E6F4F5] px-3 py-1.5 text-xs font-semibold text-[#176B73] hover:bg-[#d5ecee]"
              >
                Restore Calibrated Camera
              </button>
              <button
                type="button"
                disabled={busyFault}
                onClick={() =>
                  void triggerFault({ source_key: 'network', present: false })
                }
                className="cursor-pointer rounded-lg border border-amber-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#A8650B] hover:bg-amber-50"
              >
                Drop Network
              </button>
              <button
                type="button"
                disabled={busyFault}
                onClick={() =>
                  void triggerFault({ source_key: 'network', present: true })
                }
                className="cursor-pointer rounded-lg border border-[#DCE3EA] bg-white px-3 py-1.5 text-xs font-semibold text-[#15232C] hover:bg-slate-100"
              >
                Restore Network
              </button>
              <button
                type="button"
                disabled={busyFault}
                onClick={() =>
                  void triggerFault({
                    source_key: 'gps',
                    present: true,
                    accuracy_m: 45.0,
                  })
                }
                className="cursor-pointer rounded-lg border border-[#DCE3EA] bg-white px-3 py-1.5 text-xs font-semibold text-[#15232C] hover:bg-slate-100"
              >
                Degrade GPS (±45m)
              </button>
              <button
                type="button"
                disabled={busyFault}
                onClick={() =>
                  void triggerFault({
                    source_key: 'gps',
                    present: true,
                    accuracy_m: 6.0,
                  })
                }
                className="cursor-pointer rounded-lg border border-[#DCE3EA] bg-white px-3 py-1.5 text-xs font-semibold text-[#15232C] hover:bg-slate-100"
              >
                Restore GPS (±6m)
              </button>
            </div>
          </div>
        </div>

        {/* Right 4-Col Reason Inspector */}
        <aside className="rounded-[16px] border border-[#DCE3EA] bg-white p-5 lg:col-span-4">
          <h3 className="text-[15.5px] font-bold text-[#15232C]">
            Reason Inspector
          </h3>
          {selectedCap ? (
            <div className="mt-4 space-y-3.5 text-xs">
              <div>
                <p className="font-semibold text-[#62727E]">Capability</p>
                <p className="mt-0.5 text-sm font-bold text-[#15232C]">
                  {selectedCap.name}
                </p>
              </div>

              <div>
                <p className="font-semibold text-[#62727E]">Required Evidence</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[#15232C]">
                  {selectedCap.required_evidence.map((req) => (
                    <li key={req}>{req}</li>
                  ))}
                </ul>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-[#F8FAFC] p-2.5">
                  <p className="font-semibold text-[#176B73]">Available</p>
                  <p className="mt-1 text-[#15232C]">
                    {selectedCap.available_inputs.length > 0
                      ? selectedCap.available_inputs.join(', ')
                      : 'None'}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F8FAFC] p-2.5">
                  <p className="font-semibold text-[#C94343]">Missing</p>
                  <p className="mt-1 text-[#15232C]">
                    {selectedCap.missing_inputs.length > 0
                      ? selectedCap.missing_inputs.join(', ')
                      : 'None'}
                  </p>
                </div>
              </div>

              <div>
                <p className="font-semibold text-[#62727E]">Reason Codes</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {selectedCap.reason_codes.length > 0 ? (
                    selectedCap.reason_codes.map((code) => (
                      <span
                        key={code}
                        className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#15232C]"
                      >
                        {code}
                      </span>
                    ))
                  ) : (
                    <span className="text-[#176B73]">ALL_GATES_SATISFIED</span>
                  )}
                </div>
              </div>

              <div>
                <p className="font-semibold text-[#62727E]">Recovery Condition</p>
                <p className="mt-0.5 text-[#15232C]">
                  {selectedCap.recovery_condition}
                </p>
              </div>
            </div>
          ) : (
            <p className="mt-4 text-xs text-[#62727E]">Select a capability.</p>
          )}
        </aside>
      </div>

      {/* Lower Strip: Primary Advisory + Transitions + Scenario Lab Link */}
      <div className="grid grid-cols-1 gap-4 rounded-[16px] border border-[#DCE3EA] bg-white p-5 lg:grid-cols-12">
        <div className="flex items-start gap-3 lg:col-span-6">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E6F4F5] text-[#176B73]">
            {advisory?.state === 'CONNECTION_LOST' ? (
              <WifiOff className="h-5 w-5 text-[#C94343]" />
            ) : advisory?.state === 'CAUTION' ||
              advisory?.state === 'URGENT_CONFLICT' ? (
              <ShieldAlert className="h-5 w-5 text-[#A8650B]" />
            ) : (
              <Activity className="h-5 w-5" />
            )}
          </div>
          <div>
            <p className="text-xs font-semibold text-[#62727E] uppercase">
              Primary Arbitrated Advisory • {advisory?.state ?? 'MONITORING'}
            </p>
            <p className="mt-0.5 text-sm font-semibold text-[#15232C]">
              {advisory?.message ??
                'Monitoring active sources — no qualifying alert.'}
            </p>
          </div>
        </div>

        <div className="lg:col-span-4">
          <p className="text-xs font-semibold text-[#62727E] uppercase">
            Recent Transitions
          </p>
          {data && data.transitions.length > 0 ? (
            <div className="mt-1 space-y-1 font-mono text-[11px] text-[#15232C]">
              {data.transitions.slice(0, 2).map((tr, i) => (
                <p key={`${tr.capability_id}-${i}`}>
                  {tr.capability_id}: {tr.previous_status} → {tr.new_status}
                </p>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-xs text-[#62727E]">
              No transitions recorded yet in this session.
            </p>
          )}
        </div>

        <div className="flex items-center justify-end lg:col-span-2">
          <Link
            to="/app/scenario-lab"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1768EE] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1255D6]"
          >
            Scenario Lab
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
