export type SourceMode =
  | 'CONTROLLED_LIVE'
  | 'REPLAY'
  | 'HISTORICAL'
  | 'SIMULATION';

export type CapabilityStatus = 'AVAILABLE' | 'LIMITED' | 'UNAVAILABLE';

export type AdvisoryState =
  | 'MONITORING'
  | 'CAUTION'
  | 'URGENT_CONFLICT'
  | 'UNAVAILABLE'
  | 'CONNECTION_LOST';

export interface SourceTileData {
  source_id: string;
  source_kind: string;
  label: string;
  status: 'VALID' | 'LIMITED' | 'UNAVAILABLE' | 'DISCONNECTED';
  freshness_ms: number | null;
  coverage: number | null;
  accuracy_m: number | null;
  reason_code: string | null;
  last_seen_ms: number | null;
}

export interface CapabilityItemData {
  capability_id: string;
  name: string;
  input_family: 'Lite' | 'Vision' | 'Connect' | 'Edge';
  status: CapabilityStatus;
  required_evidence: string[];
  available_inputs: string[];
  missing_inputs: string[];
  reason_codes: string[];
  last_change_ms: number;
  previous_status: CapabilityStatus | null;
  recovery_condition: string;
}

export interface CapabilityTransitionData {
  capability_id: string;
  previous_status: CapabilityStatus;
  new_status: CapabilityStatus;
  reason_codes: string[];
  timestamp_ms: number;
}

export interface CapabilitiesResponse {
  evaluated_at_ms: number;
  sources: SourceTileData[];
  capabilities: CapabilityItemData[];
  transitions: CapabilityTransitionData[];
}

export interface RiskPassportData {
  passport_id: string;
  category: string;
  segment_id: string;
  direction: number;
  lat: number;
  lon: number;
  accuracy_m: number;
  source_mode: SourceMode;
  evidence_ids: string[];
  independent_source_count: number;
  confidence_rank: number;
  severity: 'info' | 'warning' | 'critical';
  status: 'CANDIDATE' | 'CORROBORATED' | 'DISPUTED' | 'EXPIRED' | 'RESOLVED';
  first_seen_ms: number;
  last_seen_ms: number;
  expires_at_ms: number;
  reason_codes: string[];
  revision: number;
  policy_version: string;
  run_id: string | null;
  disputed: boolean;
}

export interface PrimaryAdvisoryData {
  advisory_id: string;
  event_id: string;
  recipient_scope: string;
  state: AdvisoryState;
  severity: 'neutral' | 'caution' | 'urgent';
  message: string;
  issued_at_ms: number;
  expires_at_ms: number;
  source_mode: SourceMode;
  evidence_kind: string;
  evidence_ids: string[];
  reason_codes: string[];
  revision: number;
  policy_version: string;
  stale_cleared: boolean;
}

export interface V1EventSummary {
  event_id: string;
  module: string;
  category: string;
  severity: string;
  source_mode: SourceMode;
  run_id: string | null;
  observed_at_ms: number;
  expires_at_ms: number | null;
  expired: boolean;
  summary: string;
  reason_codes: string[];
  policy_version: string;
}

export interface ConsentItem {
  scope: string;
  granted: boolean;
  retention_hours: number;
  updated_at_ms: number;
}

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(text || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export const v1Api = {
  getCapabilities: (nowMs?: number) =>
    jsonFetch<CapabilitiesResponse>(
      nowMs !== undefined
        ? `/api/v1/capabilities?now_ms=${nowMs}`
        : '/api/v1/capabilities'
    ),

  faultSource: (body: Record<string, unknown>) =>
    jsonFetch<CapabilitiesResponse>('/api/v1/sensors/fault', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),

  processDriveSense: (body: Record<string, unknown>) =>
    jsonFetch<{
      source_id: string;
      source_mode: SourceMode;
      policy_version: string;
      event_count: number;
      events: Array<{
        event_id: string;
        category: string;
        start_ms: number;
        end_ms: number;
        peak_value: number;
        unit: string;
        quality_score: number;
        location_uncertainty_m: number | null;
        cause_label: string;
        suppressed: boolean;
        reason_codes: string[];
        passport_id: string | null;
      }>;
      passports: RiskPassportData[];
      series: Array<{
        timestamp_ms: number;
        ax_mps2: number | null;
        ay_mps2: number | null;
        vert_delta_mps2?: number;
        gz_rad?: number;
        speed_kmh: number | null;
        suppressed_reason?: string;
        rejected_reason?: string;
      }>;
    }>('/api/v1/drivesense/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),

  ingestObservationBatch: (observations: unknown[]) =>
    jsonFetch<{
      accepted_ids: string[];
      duplicate_ids: string[];
      rejected: Array<{ observation_id: string; reason: string }>;
      generated_event_ids: string[];
      updated_passport_ids: string[];
    }>('/api/v1/observations/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ observations }),
    }),

  getSegments: () =>
    jsonFetch<
      Array<{
        segment_id: string;
        name: string;
        direction_deg: number;
        start: [number, number];
        end: [number, number];
      }>
    >('/api/v1/segments'),

  getPassports: (params?: { nowMs?: number; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.nowMs !== undefined) qs.set('now_ms', String(params.nowMs));
    if (params?.status) qs.set('status', params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return jsonFetch<RiskPassportData[]>(`/api/v1/passports${suffix}`);
  },

  updateRecipientPosition: (
    recipientId: string,
    body: {
      recipient_id: string;
      lat: number;
      lon: number;
      heading_deg: number;
      accuracy_m: number;
      segment_id?: string;
      observed_at_utc_ms?: number;
    }
  ) =>
    jsonFetch<{
      recipient_id: string;
      segment_id: string | null;
      delivered: Array<Record<string, unknown>>;
      suppressed: Array<Record<string, unknown>>;
    }>(`/api/v1/recipients/${encodeURIComponent(recipientId)}/position`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),

  getAdvisories: (recipientId: string, nowMs?: number) => {
    const qs = new URLSearchParams({ recipient_id: recipientId });
    if (nowMs !== undefined) qs.set('now_ms', String(nowMs));
    return jsonFetch<{
      recipient_id: string;
      network_connected: boolean;
      evaluated_at_ms: number;
      primary_advisory: PrimaryAdvisoryData;
      delivered: Array<Record<string, unknown>>;
      suppressed: Array<Record<string, unknown>>;
      cache_state: 'FRESH' | 'CACHED' | 'EXPIRED';
    }>(`/api/v1/advisories?${qs.toString()}`);
  },

  evaluateVacie: (body: {
    now_ms?: number;
    calibration_valid: boolean;
    actors: Array<Record<string, unknown>>;
    occluders?: Array<Record<string, unknown>>;
    policy_mode?: string;
    source_mode?: SourceMode;
  }) =>
    jsonFetch<{
      evaluated_at_ms: number;
      status: string;
      advisory_state: AdvisoryState;
      reason_codes: string[];
      candidates: Array<Record<string, unknown>>;
      primary_candidate: Record<string, unknown> | null;
      predicted_paths: Record<string, Array<{ t: number; x: number; y: number }>>;
    }>('/api/v1/vacie/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),

  getEvents: (params?: { module?: string; sourceMode?: string; severity?: string }) => {
    const qs = new URLSearchParams();
    if (params?.module) qs.set('module', params.module);
    if (params?.sourceMode) qs.set('source_mode', params.sourceMode);
    if (params?.severity) qs.set('severity', params.severity);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return jsonFetch<V1EventSummary[]>(`/api/v1/events${suffix}`);
  },

  getEventDetail: (eventId: string) =>
    jsonFetch<Record<string, unknown>>(`/api/v1/events/${encodeURIComponent(eventId)}`),

  listScenarios: () =>
    jsonFetch<
      Array<{
        fixture_id: string;
        fixture_version: string;
        name: string;
        family: string;
        description: string;
        default_seed: number;
        duration_ms: number;
        step_ms: number;
        params: Record<string, unknown>;
      }>
    >('/api/v1/scenarios'),

  startRun: (body: {
    fixture_id: string;
    seed?: number;
    playback_rate?: number;
    params?: Record<string, unknown>;
  }) =>
    jsonFetch<Record<string, unknown>>('/api/v1/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),

  controlRun: (runId: string, action: string, params?: Record<string, unknown>) =>
    jsonFetch<Record<string, unknown>>(
      `/api/v1/runs/${encodeURIComponent(runId)}/control`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, params }),
      }
    ),

  listBenchmarks: () =>
    jsonFetch<Array<Record<string, unknown>>>('/api/v1/benchmarks'),

  runBenchmark: (body: {
    family: string;
    baseline?: string;
    seed_start?: number;
    case_limit?: number;
  }) =>
    jsonFetch<Record<string, unknown>>('/api/v1/benchmarks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),

  cancelBenchmark: (id: string) =>
    jsonFetch<Record<string, unknown>>(
      `/api/v1/benchmarks/${encodeURIComponent(id)}/cancel`,
      { method: 'POST' }
    ),

  getPolicy: () => jsonFetch<Record<string, unknown>>('/api/v1/policy'),

  getConsents: () => jsonFetch<ConsentItem[]>('/api/v1/consents'),

  updateConsent: (body: { scope: string; granted: boolean; retention_hours?: number }) =>
    jsonFetch<ConsentItem>('/api/v1/consents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),

  setupCalibration: (body: {
    source_id: string;
    source_kind: string;
    image_points: number[][];
    site_points: number[][];
    holdout_image_points?: number[][];
    holdout_site_points?: number[][];
  }) =>
    jsonFetch<Record<string, unknown>>('/api/v1/calibrations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),

  purgeDemoData: (runId?: string) =>
    jsonFetch<{ purged: boolean }>(
      runId ? `/api/v1/data/purge?run_id=${encodeURIComponent(runId)}` : '/api/v1/data/purge',
      { method: 'DELETE' }
    ),
};
