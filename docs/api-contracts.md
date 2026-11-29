# ANVAY Canonical API & WebSocket Contracts (`v1` / `ws/v2`)

All additive endpoints live under `/api/v1/*` and `/ws/v2/*` in [v1_router.py](file:///Users/krishnabhadane/Documents/ANVAY/backend/app/api/v1_router.py), with Pydantic v2 request/response schemas defined in [contracts.py](file:///Users/krishnabhadane/Documents/ANVAY/backend/app/domain/contracts.py) and policy constants in [policy_config.py](file:///Users/krishnabhadane/Documents/ANVAY/backend/app/domain/policy_config.py). Legacy `/api/*` and `/ws/mobility` endpoints remain preserved for backward compatibility.

## Shared Provenance & Schema Metadata

- `schema_version`: `"2.0"`
- `policy_version`: `"anvay-policy-v1.0.0"` (`POLICY_VERSION`)
- `source_mode`: `"CONTROLLED_LIVE" | "REPLAY" | "HISTORICAL" | "SIMULATION"`
- `advisory_state`: `"MONITORING" | "CAUTION" | "URGENT_CONFLICT" | "UNAVAILABLE" | "CONNECTION_LOST"`

## REST Endpoints (`/api/v1/*`)

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Health check returning `policy_version`, `schema_version`, and timestamp |
| `GET` | `/api/v1/capabilities` | Current ARISE 5-capability matrix, source health tiles, and transition log |
| `POST` | `/api/v1/sensors/fault` | Inject or recover camera/GPS/IMU/network source state and re-evaluate ARISE |
| `POST` | `/api/v1/trips/start`, `/api/v1/trips/{trip_id}/end` | Start/end persisted SQLite trip records (`v1_trips`) |
| `GET` | `/api/v1/policy` | Read-only policy snapshot + SHA-256 `policy_hash` |
| `GET` / `POST` | `/api/v1/consents` | View and toggle explicit per-scope consent (`motion`, `location`, `camera`) and retention hours |
| `DELETE` | `/api/v1/data/purge` | Remove synthetic observations, events, passports, and advisories (optionally scoped by `run_id`) |
| `POST` | `/api/v1/observations/batch` | Idempotent ingestion (`max_observations_per_batch=100`, deduplicated by `observation_id`) |
| `POST` | `/api/v1/drivesense/process` | Sustained motion event detection (0.3s smoothing, braking/accel/cornering/surface/overspeed) |
| `GET` | `/api/v1/segments` | Registered synthetic road segments (`SEG-NB-01`, `SEG-SB-01`, `SEG-EB-02`) |
| `GET` | `/api/v1/passports`, `/api/v1/passports/{passport_id}` | List Risk Passports (`CANDIDATE`, `CORROBORATED`, `DISPUTED`, `EXPIRED`, `RESOLVED`) and dispute |
| `POST` | `/api/v1/recipients/{recipient_id}/position` | Update recipient coordinates/heading/GPS accuracy and compute directional delivery |
| `GET` | `/api/v1/advisories` | Arbitrated primary advisory, delivered alerts, suppression reasons, and cache state |
| `GET` | `/api/v1/events`, `/api/v1/events/{event_id}` | Filterable persisted events and evidence inspector details |
| `POST` | `/api/v1/calibrations` | Validate 4+ point planar homography and optional holdout error (`max_holdout_error_m=0.80`) |
| `POST` | `/api/v1/vacie/evaluate` | Evaluate junction actors & occluders over 3.0s horizon (`R = 0.45T + 0.25O + 0.20V + 0.10U`) |
| `GET` | `/api/v1/scenarios` | Load catalog of versioned simulation fixtures (`fixtures/catalog.json`) |
| `POST` | `/api/v1/runs`, `/api/v1/runs/{run_id}/control` | Start deterministic seeded runs and control `pause`, `resume`, `step`, `tick`, `reset`, `stop` |
| `GET` / `POST` | `/api/v1/benchmarks`, `/api/v1/benchmarks/{id}/cancel` | List/execute/cancel real holdout-seed evaluations (`VACIE`, `DriveSense`, `RoadMemory`, `ARISE`) |
| `GET` | `/api/v1/reports/{item_id}/export` | Download JSON or CSV report exports (`benchmark_id`, `run_id`, or `latest-summary`) |

## WebSocket Envelopes (`/ws/v2/*`)

- `WS /ws/v2/state?session_id=...&token=...`: closes with code `4403` when `token=invalid`; sends initial `type: "SNAPSHOT"` containing `schema_version: "2.0"`, `sequence`, `capabilities`, and `sources`, and responds to `"ping"` with `type: "HEARTBEAT"`.
- `WS /ws/v2/advisories?recipient_id=...`: sends initial `type: "ADVISORY_SNAPSHOT"` and streams `ADVISORY_DELTA` updates when signaled.
