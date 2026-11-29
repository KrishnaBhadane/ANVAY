import { CarFront, ShieldAlert, Wifi } from 'lucide-react';
import type { AdvisoryState } from '../shared/api/v1Client';

interface SystemStatusCardProps {
  trafficStatus: 'Normal' | 'Moderate' | 'Congested';
  laneStatus: 'Clear' | 'Departure' | 'Unsafe Change';
  connected: boolean;
  connectivityStatus: 'Connected' | 'V2V Alert';
  advisoryState: AdvisoryState;
}

function getTrafficDot(status: string): string {
  if (status === 'Normal') return 'bg-[#176B73]';
  if (status === 'Moderate') return 'bg-[#A8650B]';
  return 'bg-[#C94343]';
}

function getLaneDot(status: string): string {
  if (status === 'Clear') return 'bg-[#176B73]';
  return 'bg-[#A8650B]';
}

function getAdvisoryBadge(state: AdvisoryState): {
  label: string;
  dot: string;
  bg: string;
} {
  switch (state) {
    case 'URGENT_CONFLICT':
      return {
        label: 'Urgent Conflict',
        dot: 'bg-[#C94343]',
        bg: 'bg-red-50 text-[#C94343]',
      };
    case 'CAUTION':
      return {
        label: 'Caution',
        dot: 'bg-[#A8650B]',
        bg: 'bg-amber-50 text-[#A8650B]',
      };
    case 'UNAVAILABLE':
      return {
        label: 'Unavailable',
        dot: 'bg-slate-400',
        bg: 'bg-slate-100 text-[#62727E]',
      };
    case 'CONNECTION_LOST':
      return {
        label: 'Conn. Lost',
        dot: 'bg-[#C94343]',
        bg: 'bg-red-50 text-[#C94343]',
      };
    default:
      return {
        label: 'Monitoring',
        dot: 'bg-[#176B73]',
        bg: 'bg-[#E6F4F5] text-[#176B73]',
      };
  }
}

export function SystemStatusCard({
  trafficStatus,
  laneStatus,
  connected,
  connectivityStatus,
  advisoryState,
}: SystemStatusCardProps) {
  const adv = getAdvisoryBadge(advisoryState);

  return (
    <section className="flex h-full flex-col justify-between rounded-[16px] border border-[#DCE3EA] bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
      <div className="mb-3 flex items-center justify-between px-0.5">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-[18px] w-[18px] text-[#15232C]" />
          <h2 className="text-[15.5px] font-semibold tracking-[-0.01em] text-[#15232C]">
            Capability & Advisory
          </h2>
        </div>
        <span className="text-[11px] font-medium text-[#62727E]">
          Unified State
        </span>
      </div>

      {/* 4 Capability & Connection Indicators (No misleading global Safe label) */}
      <div className="grid flex-1 grid-cols-4 items-center gap-2 pt-1 text-center">
        <div className="flex flex-col items-center">
          <div className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-[#F3F5F9]">
            <CarFront className="h-5 w-5 text-[#15232C]" />
          </div>
          <span className="mt-2 text-[12px] font-semibold text-[#15232C]">
            Traffic
          </span>
          <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#62727E]">
            <span
              className={`h-2 w-2 rounded-full ${getTrafficDot(trafficStatus)}`}
            />
            {trafficStatus}
          </span>
        </div>

        <div className="flex flex-col items-center">
          <div className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-[#F3F5F9]">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5 text-[#15232C]"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M5 19L8.5 5" />
              <path d="M19 19L15.5 5" />
              <path d="M12 6V9" />
              <path d="M12 13V16" />
            </svg>
          </div>
          <span className="mt-2 text-[12px] font-semibold text-[#15232C]">
            Lane
          </span>
          <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#62727E]">
            <span
              className={`h-2 w-2 rounded-full ${getLaneDot(laneStatus)}`}
            />
            {laneStatus === 'Unsafe Change' ? 'Drift' : laneStatus}
          </span>
        </div>

        <div className="flex flex-col items-center">
          <div className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-[#E6F4F5]">
            <Wifi className="h-5 w-5 text-[#176B73]" />
          </div>
          <span className="mt-2 text-[12px] font-semibold text-[#15232C]">
            Link
          </span>
          <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#62727E]">
            <span
              className={`h-2 w-2 rounded-full ${
                !connected
                  ? 'bg-[#C94343]'
                  : connectivityStatus === 'V2V Alert'
                    ? 'bg-[#A8650B]'
                    : 'bg-[#176B73]'
              }`}
            />
            {!connected
              ? 'Lost'
              : connectivityStatus === 'V2V Alert'
                ? 'Sharing'
                : 'Linked'}
          </span>
        </div>

        <div className="flex flex-col items-center">
          <div
            className={`flex h-[52px] w-[52px] items-center justify-center rounded-full ${adv.bg}`}
          >
            <ShieldAlert className="h-5 w-5" />
          </div>
          <span className="mt-2 text-[12px] font-semibold text-[#15232C]">
            Advisory
          </span>
          <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#62727E]">
            <span className={`h-2 w-2 rounded-full ${adv.dot}`} />
            {adv.label}
          </span>
        </div>
      </div>
    </section>
  );
}
