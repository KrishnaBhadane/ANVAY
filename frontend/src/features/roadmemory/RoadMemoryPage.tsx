import { useCallback, useEffect, useState } from 'react';
import { Clock, Map as MapIcon, RefreshCw } from 'lucide-react';
import { v1Api, type RiskPassportData } from '../../shared/api/v1Client';

export function RoadMemoryPage() {
  const [passports, setPassports] = useState<RiskPassportData[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [clockOffsetS, setClockOffsetS] = useState<number>(0);
  const [baseNowMs, setBaseNowMs] = useState<number>(() => Date.now());
  const [loading, setLoading] = useState(true);

  const loadPassports = useCallback(async () => {
    setLoading(true);
    try {
      const now = Date.now();
      setBaseNowMs(now);
      const list = await v1Api.getPassports({ nowMs: now + clockOffsetS * 1000 });
      setPassports(list);
      if (list.length > 0 && !list.some((p) => p.passport_id === selectedId)) {
        setSelectedId(list[0].passport_id);
      }
    } finally {
      setLoading(false);
    }
  }, [clockOffsetS, selectedId]);

  useEffect(() => {
    let active = true;
    const now = Date.now();
    v1Api
      .getPassports({ nowMs: now + clockOffsetS * 1000 })
      .then((list) => {
        if (!active) return;
        setBaseNowMs(now);
        setPassports(list);
        if (list.length > 0 && !list.some((p) => p.passport_id === selectedId)) {
          setSelectedId(list[0].passport_id);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [clockOffsetS, selectedId]);

  const nowMs = baseNowMs + clockOffsetS * 1000;
  const activePassports = passports.filter(
    (p) => p.status !== 'EXPIRED' && p.status !== 'RESOLVED'
  );
  const filteredPassports =
    statusFilter === 'ALL'
      ? passports
      : passports.filter((p) => p.status === statusFilter);

  const selected =
    passports.find((p) => p.passport_id === selectedId) ?? passports[0] ?? null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[#DCE3EA] bg-white p-5">
        <div>
          <div className="flex items-center gap-2">
            <MapIcon className="h-5 w-5 text-[#176B73]" />
            <h2 className="text-[18px] font-bold text-[#15232C]">
              RoadMemory — Risk Passports & Directed Hazard Map
            </h2>
          </div>
          <p className="mt-1 text-[13px] text-[#62727E]">
            30m spatial clustering, ±45° heading tolerance, independent source
            deduplication, exponential decay, and automatic TTL expiry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setClockOffsetS((s) => s + 65)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-[#A8650B] hover:bg-amber-100"
          >
            <Clock className="h-3.5 w-3.5" />
            Advance Clock +65s (TTL Test)
          </button>
          {clockOffsetS > 0 && (
            <button
              type="button"
              onClick={() => setClockOffsetS(0)}
              className="cursor-pointer rounded-xl border border-[#DCE3EA] bg-white px-3 py-2 text-xs font-medium text-[#62727E]"
            >
              Reset Clock
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadPassports()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#1768EE] px-3.5 py-2 text-xs font-semibold text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Main Grid: Directed Segment SVG Map (7) + Risk Passport Inspector (5) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-[16px] border border-[#DCE3EA] bg-white p-5 lg:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[15.5px] font-bold text-[#15232C]">
              Offline Directed Segment Map ({activePassports.length} active)
            </h3>
            <div className="flex gap-1.5">
              {['ALL', 'CANDIDATE', 'CORROBORATED', 'DISPUTED', 'EXPIRED'].map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      statusFilter === st
                        ? 'bg-[#1768EE] text-white'
                        : 'bg-[#F3F5F9] text-[#62727E]'
                    }`}
                  >
                    {st}
                  </button>
                )
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-[#DCE3EA] bg-[#F8FAFC]">
            <svg viewBox="0 0 540 300" className="h-[290px] w-full">
              {/* Road Grid Corridors */}
              <rect width="540" height="300" fill="#F3F5F9" />
              {/* Northbound Lane SEG-NB-01 */}
              <path
                d="M220 275 L220 25"
                stroke="#FFFFFF"
                strokeWidth="28"
                strokeLinecap="round"
              />
              <path
                d="M220 265 L220 40"
                stroke="#1768EE"
                strokeWidth="3"
                strokeDasharray="6 5"
              />
              <polygon points="220,30 213,44 227,44" fill="#1768EE" />
              <text
                x="130"
                y="45"
                fontSize="11"
                fontWeight="600"
                fill="#15232C"
              >
                SEG-NB-01 (0° ↑)
              </text>

              {/* Southbound Opposite Lane SEG-SB-01 */}
              <path
                d="M310 25 L310 275"
                stroke="#FFFFFF"
                strokeWidth="28"
                strokeLinecap="round"
              />
              <path
                d="M310 35 L310 260"
                stroke="#64748B"
                strokeWidth="3"
                strokeDasharray="6 5"
              />
              <polygon points="310,272 303,258 317,258" fill="#64748B" />
              <text
                x="332"
                y="265"
                fontSize="11"
                fontWeight="600"
                fill="#62727E"
              >
                SEG-SB-01 (180° ↓)
              </text>

              {/* Eastbound Cross Corridor SEG-EB-02 */}
              <path
                d="M40 150 L500 150"
                stroke="#FFFFFF"
                strokeWidth="22"
                strokeLinecap="round"
              />
              <path
                d="M55 150 L480 150"
                stroke="#94A3B8"
                strokeWidth="2"
                strokeDasharray="5 5"
              />
              <polygon points="492,150 478,144 478,156" fill="#94A3B8" />

              {/* Active Unexpired Risk Passport Pins ONLY */}
              {activePassports.map((p, idx) => {
                const isNb = p.segment_id === 'SEG-NB-01';
                const isSb = p.segment_id === 'SEG-SB-01';
                const x = isNb ? 220 : isSb ? 310 : 370;
                const y = isNb ? 110 + (idx % 3) * 28 : isSb ? 170 : 150;
                const isSel = selected?.passport_id === p.passport_id;
                return (
                  <g
                    key={p.passport_id}
                    transform={`translate(${x}, ${y})`}
                    onClick={() => setSelectedId(p.passport_id)}
                    className="cursor-pointer"
                  >
                    <circle
                      r={isSel ? 18 : 13}
                      fill={
                        p.status === 'CORROBORATED' ? '#C94343' : '#A8650B'
                      }
                      opacity={0.22}
                    />
                    <circle
                      r={10}
                      fill={
                        p.status === 'CORROBORATED' ? '#C94343' : '#A8650B'
                      }
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                    <text
                      y="4"
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="700"
                      fill="#FFFFFF"
                    >
                      !
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
          <p className="mt-2 text-xs text-[#62727E]">
            Expired passports are removed from the active map layer and retained
            only in the historical audit table below.
          </p>
        </div>

        {/* Right 5-Col Selected Risk Passport */}
        <aside className="rounded-[16px] border border-[#DCE3EA] bg-white p-5 lg:col-span-5">
          <h3 className="text-[15.5px] font-bold text-[#15232C]">
            Selected Risk Passport
          </h3>
          {loading && !selected ? (
            <p className="mt-4 text-xs text-[#62727E]">Loading passports...</p>
          ) : selected ? (
            <div className="mt-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-[#15232C]">
                  {selected.passport_id}
                </span>
                <span className="rounded-full bg-[#E6F4F5] px-2.5 py-0.5 font-bold text-[#176B73]">
                  {selected.status}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-[#F8FAFC] p-2.5">
                  <p className="text-[#62727E]">Category</p>
                  <p className="mt-0.5 font-semibold text-[#15232C]">
                    {selected.category}
                  </p>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] p-2.5">
                  <p className="text-[#62727E]">Confidence Rank</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-[#15232C]">
                    {selected.confidence_rank.toFixed(2)} (not probability)
                  </p>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] p-2.5">
                  <p className="text-[#62727E]">Segment & Heading</p>
                  <p className="mt-0.5 font-mono text-[#15232C]">
                    {selected.segment_id} • {selected.direction}°
                  </p>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] p-2.5">
                  <p className="text-[#62727E]">Independent Groups</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-[#15232C]">
                    {selected.independent_source_count}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg bg-[#F8FAFC] p-2.5">
                <span className="text-[#62727E]">TTL Countdown</span>
                <span className="font-mono font-bold text-[#15232C]">
                  {Math.max(0, Math.round((selected.expires_at_ms - nowMs) / 1000))}
                  s remaining
                </span>
              </div>

              <div>
                <p className="font-semibold text-[#62727E]">
                  Evidence IDs ({selected.evidence_ids.length})
                </p>
                <p className="mt-1 font-mono text-[11px] text-[#15232C]">
                  {selected.evidence_ids.join(', ') || '—'}
                </p>
              </div>

              <div>
                <p className="font-semibold text-[#62727E]">
                  Policy & Provenance
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-[#62727E]">
                  {selected.source_mode} • rev {selected.revision} •{' '}
                  {selected.policy_version}
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-6 rounded-xl border border-[#DCE3EA] bg-[#F8FAFC] p-4 text-xs text-[#62727E]">
              No Risk Passports recorded yet. Run a DriveSense trace or Connect
              demo to generate candidate passports.
            </div>
          )}
        </aside>
      </div>

      {/* Bottom Passports Table */}
      <div className="overflow-x-auto rounded-[16px] border border-[#DCE3EA] bg-white p-5">
        <h3 className="mb-3 text-[15px] font-bold text-[#15232C]">
          Passport Ledger ({filteredPassports.length})
        </h3>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#DCE3EA] text-[#62727E]">
            <tr>
              <th className="py-2 pr-4">Passport ID</th>
              <th className="py-2 pr-4">Category</th>
              <th className="py-2 pr-4">Segment</th>
              <th className="py-2 pr-4">Status</th>
              <th className="py-2 pr-4">Sources</th>
              <th className="py-2 pr-4">Rank</th>
              <th className="py-2">TTL Left</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAEFF6]">
            {filteredPassports.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-4 text-center text-[#62727E]">
                  No Risk Passports match filter "{statusFilter}".
                </td>
              </tr>
            ) : (
              filteredPassports.map((p) => (
                <tr
                  key={p.passport_id}
                  onClick={() => setSelectedId(p.passport_id)}
                  className={`cursor-pointer hover:bg-[#F3F7FF] ${
                    p.status === 'EXPIRED' ? 'opacity-60' : ''
                  }`}
                >
                  <td className="py-2.5 pr-4 font-mono">{p.passport_id}</td>
                  <td className="py-2.5 pr-4">{p.category}</td>
                  <td className="py-2.5 pr-4 font-mono">
                    {p.segment_id} ({p.direction}°)
                  </td>
                  <td className="py-2.5 pr-4 font-semibold">{p.status}</td>
                  <td className="py-2.5 pr-4 font-mono">
                    {p.independent_source_count}
                  </td>
                  <td className="py-2.5 pr-4 font-mono">
                    {p.confidence_rank.toFixed(2)}
                  </td>
                  <td className="py-2.5 font-mono">
                    {Math.max(0, Math.round((p.expires_at_ms - nowMs) / 1000))}s
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
