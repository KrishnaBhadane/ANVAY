import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCheck,
  FileSearch,
  Info,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { EngineModule, MobilityAlert } from '../types/mobility';
import { v1Api, type V1EventSummary } from '../shared/api/v1Client';

interface AlertsViewProps {
  alerts: MobilityAlert[];
  onAcknowledge: (id: string) => void;
  onAcknowledgeAll: () => void;
  selectedEventId?: string;
}

const FILTERS: ('All' | EngineModule)[] = [
  'All',
  'Safety',
  'Lane',
  'Driver',
  'Connected',
  'Traffic',
];

const V1_MODULES = ['ALL', 'DriveSense', 'RoadMemory', 'VACIE', 'ARISE'] as const;

export function AlertsView({
  alerts,
  onAcknowledge,
  onAcknowledgeAll,
  selectedEventId,
}: AlertsViewProps) {
  const [filter, setFilter] = useState<'All' | EngineModule>('All');
  const [v1Module, setV1Module] = useState<string>('ALL');
  const [v1SourceMode, setV1SourceMode] = useState<string>('ALL');
  const [v1Events, setV1Events] = useState<V1EventSummary[]>([]);
  const [showExpired, setShowExpired] = useState<boolean>(false);
  const [drawerDetail, setDrawerDetail] = useState<Record<string, unknown> | null>(null);

  const loadV1Events = async (mod: string, mode: string) => {
    try {
      const list = await v1Api.getEvents({
        module: mod !== 'ALL' ? mod : undefined,
        sourceMode: mode !== 'ALL' ? mode : undefined,
      });
      setV1Events(list);
    } catch {
      // Keep UI usable offline
    }
  };

  useEffect(() => {
    let active = true;
    v1Api
      .getEvents({
        module: v1Module !== 'ALL' ? v1Module : undefined,
        sourceMode: v1SourceMode !== 'ALL' ? v1SourceMode : undefined,
      })
      .then((list) => {
        if (active) setV1Events(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [v1Module, v1SourceMode]);

  useEffect(() => {
    if (!selectedEventId) return;
    v1Api
      .getEventDetail(selectedEventId)
      .then((detail) => setDrawerDetail(detail))
      .catch(() => setDrawerDetail({ event_id: selectedEventId, error: 'Event not found' }));
  }, [selectedEventId]);

  void loadV1Events;

  const openEvidence = async (eventId: string) => {
    try {
      const detail = await v1Api.getEventDetail(eventId);
      setDrawerDetail(detail);
    } catch {
      setDrawerDetail({ event_id: eventId, error: 'Unable to load evidence' });
    }
  };

  const visibleAlerts =
    filter === 'All' ? alerts : alerts.filter((a) => a.module === filter);
  const unreadCount = alerts.filter((a) => !a.acknowledged).length;

  const activeV1 = v1Events.filter((e) => !e.expired);
  const expiredV1 = v1Events.filter((e) => e.expired);
  const shownV1 = showExpired ? v1Events : activeV1;

  return (
    <div className="space-y-4">
      {/* Top Card */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-[#EAEFF6] bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
        <div>
          <h1 className="text-[20px] font-bold text-[#111827]">
            Unified Mobility & Evidence Alerts
          </h1>
          <p className="mt-0.5 text-[13px] text-[#6B7280]">
            Real-time events across Traffic, Lane, Driver, Connect, DriveSense, RoadMemory, and VACIE engines.
          </p>
        </div>

        <button
          type="button"
          onClick={onAcknowledgeAll}
          disabled={unreadCount === 0}
          className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#DCE6FA] bg-[#F4F8FF] px-4 py-2 text-[13px] font-semibold text-[#1668FF] transition-colors hover:bg-[#E7F0FF] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <CheckCheck className="h-4 w-4" />
          Mark all acknowledged ({unreadCount})
        </button>
      </div>

      {/* Persisted v1 Ledger Events */}
      <div className="rounded-[20px] border border-[#EAEFF6] bg-white p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold text-[#111827]">
              Persisted Engine Event Ledger ({activeV1.length} active / {expiredV1.length} expired)
            </h2>
            <p className="text-xs text-[#6B7280]">
              Click Inspect Evidence on any persisted event to view timestamps, provenance, reason codes, and TTL.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={v1Module}
              onChange={(e) => setV1Module(e.target.value)}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white text-slate-700"
            >
              {V1_MODULES.map((m) => (
                <option key={m} value={m}>
                  Module: {m}
                </option>
              ))}
            </select>
            <select
              value={v1SourceMode}
              onChange={(e) => setV1SourceMode(e.target.value)}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white text-slate-700"
            >
              <option value="ALL">Source: ALL</option>
              <option value="CONTROLLED_LIVE">CONTROLLED_LIVE</option>
              <option value="REPLAY">REPLAY</option>
              <option value="SIMULATION">SIMULATION</option>
              <option value="HISTORICAL">HISTORICAL</option>
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={showExpired}
                onChange={(e) => setShowExpired(e.target.checked)}
                className="accent-blue-600"
              />
              Show Expired History
            </label>
          </div>
        </div>

        {shownV1.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
            No persisted v1 events match the current filter. Trigger DriveSense, RoadMemory, or VACIE evaluations to record inspectable evidence.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {shownV1.slice(0, 20).map((ev) => (
              <div key={ev.event_id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold">
                      {ev.module}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">
                      {ev.source_mode}
                    </span>
                    {ev.expired && (
                      <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-600 font-semibold">
                        EXPIRED
                      </span>
                    )}
                    <span className="text-slate-400 font-mono">{ev.event_id}</span>
                  </div>
                  <div className="text-xs font-semibold text-slate-800">{ev.summary}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void openEvidence(ev.event_id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  <FileSearch className="w-3.5 h-3.5 text-blue-600" />
                  Inspect Evidence
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((item) => {
          const active = filter === item;
          return (
            <button
              key={item}
              type="button"
              onClick={() => setFilter(item)}
              className={`cursor-pointer rounded-full px-4 py-1.5 text-[13px] font-medium transition-colors ${
                active
                  ? 'bg-[#1668FF] text-white shadow-sm'
                  : 'border border-[#E5ECF6] bg-white text-[#4B5563] hover:bg-[#F9FAFB]'
              }`}
            >
              {item}
            </button>
          );
        })}
      </div>

      {/* Legacy Drive Alerts */}
      <div className="space-y-2.5">
        {visibleAlerts.length === 0 ? (
          <div className="rounded-[20px] border border-[#EAEFF6] bg-white p-10 text-center text-sm text-[#6B7280]">
            No live Drive alerts recorded for this module yet.
          </div>
        ) : (
          visibleAlerts.map((alert) => {
            const isCritical = alert.severity === 'critical';
            const isWarning = alert.severity === 'warning';
            return (
              <div
                key={alert.id}
                className={`flex items-start justify-between gap-4 rounded-[18px] border bg-white p-4 shadow-[0_1px_6px_rgba(15,23,42,0.03)] ${
                  alert.acknowledged
                    ? 'border-[#EAEFF6] opacity-75'
                    : isCritical
                      ? 'border-red-200'
                      : isWarning
                        ? 'border-amber-200'
                        : 'border-[#EAEFF6]'
                }`}
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                      isCritical
                        ? 'bg-red-50 text-red-600'
                        : isWarning
                          ? 'bg-amber-50 text-amber-600'
                          : 'bg-blue-50 text-[#1668FF]'
                    }`}
                  >
                    {isCritical ? (
                      <ShieldAlert className="h-5 w-5" />
                    ) : isWarning ? (
                      <AlertTriangle className="h-5 w-5" />
                    ) : (
                      <Info className="h-5 w-5" />
                    )}
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-[#F3F6FB] px-2 py-0.5 text-[11px] font-semibold text-[#374151]">
                        {alert.module}
                      </span>
                      <span className="rounded-md bg-[#EDF4FF] px-2 py-0.5 text-[11px] font-medium text-[#1668FF]">
                        {alert.source}
                      </span>
                      <span className="text-[11.5px] text-[#9CA3AF]">
                        {alert.timestamp}
                      </span>
                    </div>
                    <h3 className="mt-1 text-[14.5px] font-semibold text-[#111827]">
                      {alert.title}
                    </h3>
                    <p className="mt-0.5 text-[13px] text-[#4B5563]">
                      {alert.description}
                    </p>
                  </div>
                </div>

                {!alert.acknowledged && (
                  <button
                    type="button"
                    onClick={() => onAcknowledge(alert.id)}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-[#E5ECF6] bg-[#F8FAFC] px-3 py-1.5 text-[12px] font-medium text-[#374151] hover:bg-[#EEF2F7]"
                  >
                    <Check className="h-3.5 w-3.5 text-[#10B981]" />
                    Acknowledge
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Right Evidence Drawer */}
      {drawerDetail && (
        <div
          role="dialog"
          aria-label="Event Evidence Inspector"
          className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-white border-l border-slate-200 shadow-2xl p-5 overflow-y-auto space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-800">Event Evidence Inspector</h3>
            <button
              type="button"
              onClick={() => setDrawerDetail(null)}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <pre className="text-xs font-mono text-slate-700 bg-slate-50 rounded-xl border border-slate-200 p-3 whitespace-pre-wrap break-all">
            {JSON.stringify(drawerDetail, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}
