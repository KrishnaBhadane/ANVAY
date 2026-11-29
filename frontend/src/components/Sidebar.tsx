import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Cpu,
  FlaskConical,
  Gauge,
  Home,
  LayoutGrid,
  Map as MapIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Radar,
  Radio,
  Settings,
  TrendingUp,
  X,
} from 'lucide-react';

interface SidebarProps {
  unacknowledgedCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavGroup {
  group: string;
  items: {
    to: string;
    label: string;
    icon: typeof Home;
    badge?: number;
  }[];
}

export function Sidebar({
  unacknowledgedCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const [collapsed, setCollapsed] = useState(false);

  const groups: NavGroup[] = [
    {
      group: 'Workspace',
      items: [
        { to: '/app/overview', label: 'Overview', icon: LayoutGrid },
        { to: '/app/drive', label: 'Drive', icon: Home },
      ],
    },
    {
      group: 'Intelligence',
      items: [
        { to: '/app/drivesense', label: 'DriveSense', icon: Activity },
        { to: '/app/roadmemory', label: 'RoadMemory', icon: MapIcon },
        { to: '/app/intersection', label: 'VACIE', icon: Radar },
        { to: '/app/connect', label: 'Connect', icon: Radio },
      ],
    },
    {
      group: 'Evidence',
      items: [
        {
          to: '/app/alerts',
          label: 'Alerts',
          icon: AlertTriangle,
          badge: unacknowledgedCount,
        },
        { to: '/app/analytics', label: 'Analytics', icon: TrendingUp },
        { to: '/app/scenario-lab', label: 'Scenario Lab', icon: FlaskConical },
        { to: '/app/benchmarks', label: 'Benchmarks', icon: BarChart3 },
      ],
    },
    {
      group: 'System',
      items: [
        { to: '/app/sensors', label: 'ARISE / Sensors', icon: Cpu },
        { to: '/app/settings', label: 'Settings', icon: Settings },
      ],
    },
  ];

  const railContent = (
    <div className="flex h-full flex-col justify-between overflow-y-auto bg-white select-none">
      <div>
        {/* Brand Logo Header + Collapse Control */}
        <div className="flex items-center justify-between px-4 pt-5 pb-4">
          {!collapsed ? (
            <NavLink
              to="/app/drive"
              onClick={onCloseMobile}
              className="block w-[156px] focus:outline-none"
              title="ANVAY — Smarter Roads. Safer Tomorrow."
            >
              <img
                src="/anvay-logo.png"
                alt="ANVAY — Smarter Roads. Safer Tomorrow."
                className="h-auto w-full object-contain"
              />
            </NavLink>
          ) : (
            <NavLink
              to="/app/drive"
              onClick={onCloseMobile}
              className="mx-auto block focus:outline-none"
              title="ANVAY"
            >
              <img
                src="/anvay-favicon.jpg"
                alt="ANVAY"
                className="h-9 w-9 rounded-lg object-contain"
              />
            </NavLink>
          )}

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden cursor-pointer rounded-lg p-1.5 text-[#62727E] hover:bg-[#F3F5F9] hover:text-[#15232C] xl:inline-flex"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="inline-flex cursor-pointer rounded-lg p-1.5 text-[#62727E] hover:bg-[#F3F5F9] xl:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Grouped Navigation */}
        <nav className="space-y-4 px-3 pb-4" aria-label="Main navigation">
          {groups.map((grp) => (
            <div key={grp.group}>
              {!collapsed && (
                <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-[#62727E] uppercase">
                  {grp.group}
                </p>
              )}
              <div className="space-y-1">
                {grp.items.map(({ to, label, icon: Icon, badge }) => (
                  <NavLink
                    key={to}
                    to={to}
                    onClick={onCloseMobile}
                    title={collapsed ? label : undefined}
                    className={({ isActive }) =>
                      `flex items-center justify-between rounded-xl px-3 py-2.5 text-[14px] font-medium transition-all ${
                        isActive
                          ? 'bg-[#1768EE] text-white shadow-[0_6px_16px_-6px_rgba(23,104,238,0.5)]'
                          : 'text-[#15232C] hover:bg-[#F3F5F9]'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span className="flex min-w-0 items-center gap-3">
                          <Icon
                            className={`h-[17px] w-[17px] shrink-0 stroke-[2] ${
                              isActive ? 'text-white' : 'text-[#62727E]'
                            }`}
                          />
                          {!collapsed && (
                            <span className="truncate">{label}</span>
                          )}
                        </span>
                        {!collapsed && badge !== undefined && badge > 0 && (
                          <span
                            className={`ml-2 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              isActive
                                ? 'bg-white/20 text-white'
                                : 'bg-red-50 text-[#C94343]'
                            }`}
                          >
                            {badge}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
      </div>

      {/* Subtle City Skyline Footer */}
      {!collapsed && (
        <div className="pointer-events-none px-2 pt-2 pb-0 opacity-70">
          <div className="mb-1 flex items-center justify-center gap-1.5 text-[10.5px] font-medium text-[#62727E]">
            <Gauge className="h-3 w-3 text-[#176B73]" />
            <span>Controlled Prototype • Stationary Demo</span>
          </div>
          <svg
            viewBox="0 0 210 56"
            className="h-[46px] w-full text-[#94A3B8]"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.05"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M2 54H208" />
            <path d="M8 54V38H22V54M24 54V28H38V54M40 54V42H54V54M56 54V18L63 13L70 18V54M72 54V34H86V54M88 54V24H106V54M108 54V36H122V54M124 54V22H138V54M140 54V40H154V54M156 54V28H172V54M174 54V42H190V54M192 54V34H204V54" />
          </svg>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Rail */}
      <aside
        className={`hidden shrink-0 border-r border-[#DCE3EA] bg-white transition-all xl:block ${
          collapsed ? 'w-[74px]' : 'w-[232px]'
        }`}
      >
        {railContent}
      </aside>

      {/* Tablet / Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex xl:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 h-full w-[240px] border-r border-[#DCE3EA] bg-white shadow-xl">
            {railContent}
          </aside>
        </div>
      )}
    </>
  );
}
