import { useEffect, useState } from 'react';
import { BarChart3, Download, Play, RefreshCw, XCircle } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { v1Api } from '../../shared/api/v1Client';

interface BaselineRow {
  policy: string;
  tp: number;
  fp: number;
  fn: number;
  precision: number | null;
  recall: number | null;
  f1: number | null;
  p95_latency_ms?: number | null;
  median_lead_time_s?: number | null;
  p95_downgrade_ms?: number | null;
}

interface BenchmarkJob {
  benchmark_id: string;
  family: string;
  baseline: string;
  fixture_version: string;
  seed_range: string;
  policy_hash: string;
  status: string;
  source_mode: string;
  hardware: string;
  created_at_ms: number;
  completed_at_ms: number | null;
  runtime_ms?: number;
  metrics: BaselineRow | null;
  baselines: BaselineRow[];
  failure_cases: Array<Record<string, unknown>>;
}

const FAMILIES = ['VACIE', 'DriveSense', 'RoadMemory', 'ARISE'] as const;

export function BenchmarksPage() {
  const [family, setFamily] = useState<(typeof FAMILIES)[number]>('VACIE');
  const [seedStart, setSeedStart] = useState<number>(1000);
  const [caseLimit, setCaseLimit] = useState<number>(100);
  const [jobs, setJobs] = useState<BenchmarkJob[]>([]);
  const [activeJob, setActiveJob] = useState<BenchmarkJob | null>(null);
  const [running, setRunning] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadJobs = async () => {
    try {
      const list = (await v1Api.listBenchmarks()) as unknown as BenchmarkJob[];
      setJobs(list);
      if (list.length > 0 && !activeJob) {
        setActiveJob(list[list.length - 1]);
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to load benchmarks');
    }
  };

  useEffect(() => {
    let active = true;
    v1Api
      .listBenchmarks()
      .then((raw) => {
        if (!active) return;
        const list = raw as unknown as BenchmarkJob[];
        setJobs(list);
        if (list.length > 0) setActiveJob(list[list.length - 1]);
      })
      .catch((e) => {
        if (active) setErrorMsg(e instanceof Error ? e.message : 'Failed to load benchmarks');
      });
    return () => {
      active = false;
    };
  }, []);

  const handleRun = async () => {
    setRunning(true);
    setErrorMsg(null);
    try {
      const job = (await v1Api.runBenchmark({
        family,
        seed_start: seedStart,
        case_limit: caseLimit,
      })) as unknown as BenchmarkJob;
      setActiveJob(job);
      await loadJobs();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Benchmark execution failed');
    } finally {
      setRunning(false);
    }
  };

  const handleCancel = async (id: string) => {
    try {
      const res = (await v1Api.cancelBenchmark(id)) as unknown as BenchmarkJob;
      setActiveJob(res);
      await loadJobs();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Cancel failed');
    }
  };

  const chartData =
    activeJob?.baselines.map((b) => ({
      policy: b.policy,
      Precision: b.precision !== null ? Math.round(b.precision * 100) : 0,
      Recall: b.recall !== null ? Math.round(b.recall * 100) : 0,
      F1: b.f1 !== null ? Math.round(b.f1 * 100) : 0,
    })) ?? [];

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-bold text-slate-800">
              Benchmarks & Ablation Evaluation
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
              SIMULATION
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Runs fixed holdout seeds through real domain engines. Shows Not run until evaluated; never fabricates metrics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={family}
            onChange={(e) => setFamily(e.target.value as (typeof FAMILIES)[number])}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white text-slate-800"
          >
            {FAMILIES.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
          <input
            type="number"
            value={seedStart}
            onChange={(e) => setSeedStart(Number(e.target.value))}
            aria-label="Seed start"
            className="w-24 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
          />
          <input
            type="number"
            min={4}
            max={200}
            value={caseLimit}
            onChange={(e) => setCaseLimit(Number(e.target.value))}
            aria-label="Case limit"
            className="w-20 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
          />
          <button
            disabled={running}
            onClick={() => void handleRun()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {running ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            Run Evaluation
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg text-xs">
          {errorMsg}
        </div>
      )}

      {!activeJob ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-8 text-center space-y-2">
          <div className="inline-flex px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-bold">
            Not run
          </div>
          <p className="text-xs text-slate-500">
            No benchmark results cached yet. Select a family and click <strong>Run Evaluation</strong> to compute measured TP/FP/FN, P95 latency, and baseline ablations.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Summary KPI & Provenance */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-800">
                  {activeJob.family} ({activeJob.benchmark_id})
                </span>
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[11px] font-bold">
                  {activeJob.status}
                </span>
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                seeds={activeJob.seed_range} • policy={activeJob.policy_hash} • hw={activeJob.hardware}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {activeJob.status === 'RUNNING' && (
                <button
                  onClick={() => void handleCancel(activeJob.benchmark_id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-red-50 text-red-700 hover:bg-red-100"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Cancel
                </button>
              )}
              <a
                href={`/api/v1/reports/${encodeURIComponent(activeJob.benchmark_id)}/export?format=csv`}
                download
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </a>
              <a
                href={`/api/v1/reports/${encodeURIComponent(activeJob.benchmark_id)}/export?format=json`}
                download
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200"
              >
                <Download className="w-3.5 h-3.5" />
                JSON
              </a>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            {/* Baseline Table */}
            <div className="xl:col-span-7 bg-white rounded-xl border border-slate-200 shadow-sm p-4 overflow-x-auto">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                Policy vs Baseline Metrics
              </h3>
              <table className="w-full text-xs text-left">
                <thead className="text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2 pr-3">Policy</th>
                    <th className="py-2 px-2">TP</th>
                    <th className="py-2 px-2">FP</th>
                    <th className="py-2 px-2">FN</th>
                    <th className="py-2 px-2">Precision</th>
                    <th className="py-2 px-2">Recall</th>
                    <th className="py-2 px-2">F1</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeJob.baselines.map((b) => (
                    <tr key={b.policy}>
                      <td className="py-2 pr-3 font-semibold text-slate-800">{b.policy}</td>
                      <td className="py-2 px-2 font-mono">{b.tp}</td>
                      <td className="py-2 px-2 font-mono">{b.fp}</td>
                      <td className="py-2 px-2 font-mono">{b.fn}</td>
                      <td className="py-2 px-2 font-mono">
                        {b.precision !== null ? `${(b.precision * 100).toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2 px-2 font-mono">
                        {b.recall !== null ? `${(b.recall * 100).toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2 px-2 font-mono font-bold text-blue-700">
                        {b.f1 !== null ? `${(b.f1 * 100).toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Chart */}
            <div className="xl:col-span-5 bg-white rounded-xl border border-slate-200 shadow-sm p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                Comparison (%)
              </h3>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="policy" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="Precision" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Recall" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="F1" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Failure Cases & History */}
          {activeJob.failure_cases.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Failure Cases ({activeJob.failure_cases.length})
              </h3>
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 text-xs">
                {activeJob.failure_cases.map((fc, idx) => (
                  <div key={idx} className="py-1.5 font-mono text-slate-700">
                    {JSON.stringify(fc)}
                  </div>
                ))}
              </div>
            </div>
          )}

          {jobs.length > 1 && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Previous Benchmark Runs ({jobs.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {jobs.map((j) => (
                  <button
                    key={j.benchmark_id}
                    onClick={() => setActiveJob(j)}
                    className={`px-2.5 py-1 rounded-lg text-xs border ${
                      activeJob.benchmark_id === j.benchmark_id
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    {j.benchmark_id} ({j.family})
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
