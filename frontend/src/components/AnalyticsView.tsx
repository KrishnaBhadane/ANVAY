import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Download,
  Eye,
  FileSpreadsheet,
  Gauge,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { MobilityEngineState } from '../types/mobility';
import { v1Api } from '../shared/api/v1Client';

interface AnalyticsViewProps {
  engine: MobilityEngineState;
}

export function AnalyticsView({ engine }: AnalyticsViewProps) {
  const [v1Counts, setV1Counts] = useState<{ events: number; passports: number }>({
    events: 0,
    passports: 0,
  });

  useEffect(() => {
    Promise.all([v1Api.getEvents(), v1Api.getPassports()])
      .then(([evs, pps]) => {
        setV1Counts({ events: evs.length, passports: pps.length });
      })
      .catch(() => {});
  }, []);
  const handleExportReport = () => {
    const report = {
      generatedAt: new Date().toISOString(),
      scenario: engine.scenario,
      visibilityScore: engine.visibilityScore,
      riskLevel: engine.riskLevel,
      trafficDensity: engine.trafficDensity,
      avgSpeedKmh: engine.avgSpeed,
      incidentsToday: engine.incidentsToday,
      telemetrySeries: engine.telemetrySeries,
      alerts: engine.alerts,
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `anvay-safety-report-${Date.now()}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const header = ['timestamp', 'module', 'severity', 'title', 'source', 'acknowledged'];
    const rows = engine.alerts.map((a) => [
      a.timestamp,
      a.module,
      a.severity,
      `"${a.title.replace(/"/g, '""')}"`,
      a.source,
      String(a.acknowledged),
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `anvay-alerts-${Date.now()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-[#EAEFF6] bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
        <div>
          <h1 className="text-[20px] font-bold text-[#111827]">
            Mobility & Safety Analytics
          </h1>
          <p className="mt-0.5 text-[13px] text-[#6B7280]">
            Corridor traffic flow, visibility-aware risk scoring, and safety
            reports across all 5 ANVAY engines.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#DCE6FA] bg-[#F4F8FF] px-3.5 py-2 text-[12.5px] font-semibold text-[#1668FF] hover:bg-[#E7F0FF]"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#E5ECF6] bg-white px-3.5 py-2 text-[12.5px] font-semibold text-[#374151] hover:bg-[#F9FAFB]"
          >
            <Printer className="h-4 w-4" />
            Print Report
          </button>

          <button
            type="button"
            onClick={handleExportReport}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#1668FF] px-4 py-2 text-[12.5px] font-semibold text-white shadow-sm hover:bg-[#1255D6]"
          >
            <Download className="h-4 w-4" />
            Export JSON
          </button>
        </div>
      </div>

      {/* Top KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[20px] border border-[#EAEFF6] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6B7280]">
            <span>Visibility Score</span>
            <Eye className="h-4 w-4 text-[#1668FF]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#111827]">
            {engine.visibilityScore}%
          </p>
          <p className="mt-1 text-xs text-[#6B7280]">
            {engine.visibilityScore < 55
              ? 'Degraded visibility compensation active'
              : 'Clear optical conditions'}
          </p>
        </div>

        <div className="rounded-[20px] border border-[#EAEFF6] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6B7280]">
            <span>Traffic Density</span>
            <Activity className="h-4 w-4 text-[#1668FF]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#111827]">
            {engine.trafficDensity}%
          </p>
          <p className="mt-1 text-xs text-[#6B7280]">
            Corridor state: {engine.trafficStatus}
          </p>
        </div>

        <div className="rounded-[20px] border border-[#EAEFF6] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6B7280]">
            <span>Average Speed</span>
            <Gauge className="h-4 w-4 text-[#1668FF]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#111827]">
            {engine.avgSpeed} km/h
          </p>
          <p className="mt-1 text-xs text-[#6B7280]">
            Optimal target: 45–60 km/h
          </p>
        </div>

        <div className="rounded-[20px] border border-[#EAEFF6] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6B7280]">
            <span>Safety Risk Level</span>
            <ShieldCheck className="h-4 w-4 text-[#1668FF]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#111827]">
            {engine.riskLevel}
          </p>
          <p className="mt-1 text-xs text-[#6B7280]">
            Incidents logged: {engine.incidentsToday}
          </p>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-[20px] border border-[#EAEFF6] bg-white p-5">
          <h2 className="text-[15.5px] font-semibold text-[#111827]">
            Traffic Density (%) & Speed (km/h)
          </h2>
          <p className="mb-4 text-xs text-[#6B7280]">
            Rolling corridor metrics from Traffic Management engine
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={engine.telemetrySeries}>
                <defs>
                  <linearGradient id="densityFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1668FF" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#1668FF" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#EEF2F7" />
                <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#6B7280' }} />
                <YAxis tick={{ fontSize: 11, fill: '#6B7280' }} />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="density"
                  name="Density %"
                  stroke="#1668FF"
                  strokeWidth={2}
                  fill="url(#densityFill)"
                />
                <Area
                  type="monotone"
                  dataKey="speed"
                  name="Speed km/h"
                  stroke="#10B981"
                  strokeWidth={2}
                  fillOpacity={0}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-[20px] border border-[#EAEFF6] bg-white p-5">
          <h2 className="text-[15.5px] font-semibold text-[#111827]">
            Visibility-Aware Risk Index
          </h2>
          <p className="mb-4 text-xs text-[#6B7280]">
            ANVAY Safety Intelligence fusion of road visibility and conflict
            proximity
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={engine.telemetrySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EEF2F7" />
                <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#6B7280' }} />
                <YAxis tick={{ fontSize: 11, fill: '#6B7280' }} />
                <Tooltip />
                <Bar
                  dataKey="riskScore"
                  name="Risk Score"
                  fill="#EF4444"
                  radius={[6, 6, 0, 0]}
                />
                <Bar
                  dataKey="visibility"
                  name="Visibility %"
                  fill="#60A5FA"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Persisted Ledger Coverage & Benchmark Link */}
      <div className="rounded-[20px] border border-[#EAEFF6] bg-white p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[#111827]">
            Persisted Evidence & Evaluation Coverage
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            SQLite WAL Ledger: {v1Counts.events} recorded v1 events • {v1Counts.passports} active/historical Risk Passports.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/api/v1/reports/latest-summary/export?format=json"
            download
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE6FA] bg-[#F4F8FF] px-3.5 py-2 text-xs font-semibold text-[#1668FF] hover:bg-[#E7F0FF]"
          >
            <Download className="h-3.5 w-3.5" />
            Export Ledger JSON
          </a>
          <Link
            to="/app/benchmarks"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1668FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1255D6]"
          >
            Open Benchmarks
          </Link>
        </div>
      </div>
    </div>
  );
}
