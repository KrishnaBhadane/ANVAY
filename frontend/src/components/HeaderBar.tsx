import { Menu, Volume2, VolumeX, Settings2 } from 'lucide-react';
import type { SourceMode } from '../shared/api/v1Client';

interface HeaderBarProps {
  pageTitle: string;
  sourceMode: SourceMode;
  runId: string | null;
  lastUpdateMs: number | null;
  connected: boolean;
  sirenMuted: boolean;
  onToggleSirenMute: () => void;
  onOpenSettings: () => void;
  onOpenMobileMenu: () => void;
}

const MODE_STYLE: Record<SourceMode, string> = {
  CONTROLLED_LIVE: 'bg-[#E6F4F5] text-[#176B73] border-[#B6DFE2]',
  REPLAY: 'bg-[#EDF4FF] text-[#1768EE] border-[#C9DDFD]',
  HISTORICAL: 'bg-slate-100 text-[#15232C] border-[#DCE3EA]',
  SIMULATION: 'bg-amber-50 text-[#A8650B] border-amber-200',
};

function formatLastUpdate(ms: number | null): string {
  if (!ms) return 'No update yet';
  return new Date(ms).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function HeaderBar({
  pageTitle,
  sourceMode,
  runId,
  lastUpdateMs,
  connected,
  sirenMuted,
  onToggleSirenMute,
  onOpenSettings,
  onOpenMobileMenu,
}: HeaderBarProps) {
  return (
    <header className="flex min-h-[60px] shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#DCE3EA] bg-white/80 px-4 py-2 backdrop-blur-xs sm:px-6">
      {/* Left: Mobile Menu + Page Title + Provenance Chips */}
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-[#DCE3EA] bg-white text-[#15232C] hover:bg-[#F3F5F9] xl:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <h1 className="truncate text-[18px] font-bold tracking-tight text-[#15232C] sm:text-[20px]">
          {pageTitle}
        </h1>

        <span
          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${MODE_STYLE[sourceMode]}`}
        >
          {sourceMode.replace('_', ' ')}
        </span>

        {runId && (
          <span className="hidden rounded-full border border-[#DCE3EA] bg-[#F3F5F9] px-2.5 py-0.5 font-mono text-[11px] text-[#62727E] sm:inline-flex">
            {runId}
          </span>
        )}
      </div>

      {/* Right: Last Update, Backend Connection, Siren, Settings */}
      <div className="flex items-center gap-2.5 sm:gap-3">
        <span className="hidden text-[12px] font-medium text-[#62727E] md:inline">
          Last update:{' '}
          <span className="font-mono text-[#15232C]">
            {formatLastUpdate(lastUpdateMs)}
          </span>
        </span>

        <span className="hidden h-4 w-[1px] bg-[#DCE3EA] md:inline" />

        <div
          title={
            connected
              ? 'Backend reachable (valid connection, not road clearance)'
              : 'Backend connection lost'
          }
          className="inline-flex items-center gap-2 rounded-full border border-[#DCE3EA] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#15232C]"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              connected ? 'bg-[#176B73]' : 'bg-[#C94343]'
            }`}
          />
          <span>{connected ? 'Backend Online' : 'Disconnected'}</span>
        </div>

        <button
          type="button"
          onClick={onToggleSirenMute}
          title={sirenMuted ? 'Unmute warning audio' : 'Mute warning audio'}
          className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border transition-colors ${
            sirenMuted
              ? 'border-[#DCE3EA] bg-white text-[#62727E] hover:text-[#15232C]'
              : 'border-[#C9DDFD] bg-[#EDF4FF] text-[#1768EE]'
          }`}
        >
          {sirenMuted ? (
            <VolumeX className="h-4 w-4" />
          ) : (
            <Volume2 className="h-4 w-4" />
          )}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Settings & Consents"
          className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-[#DCE3EA] bg-white text-[#15232C] hover:bg-[#F3F5F9]"
        >
          <Settings2 className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
