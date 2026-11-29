# ANVAY — Baseline Repository Audit (Gate G0)

**Audit date:** 2026-11-29  
**Host hardware:** MacBook Air Apple Silicon (`arm64`), macOS `26.6.2`, 16 GB RAM, 102 GiB free disk  
**Python runtime:** `Python 3.9.6` (`backend/.venv`)  
**Node runtime:** `Node v24.11.1`, `npm 11.6.2`

## 1. Existing Architecture Summary
* **Frontend (`frontend/`):** React `19.3.1`, TypeScript `6.0.3`, Vite `8.4.0`, Tailwind CSS `4.3.5`, `lucide-react`, `recharts`, `leaflet`. Currently uses local `activeTab` state (`drive`, `alerts`, `analytics`, `settings`) in `src/App.tsx` with `TripSetupScreen` gating initial render.
* **Backend (`backend/`):** FastAPI `0.128.8`, Uvicorn `0.39.0`, SQLAlchemy `2.0.58`, SQLite (`anvay.db`) with optional Supabase REST mirror (`supabase_sync.py`), ONNX Runtime `1.19.2` (`yolox_nano.onnx`), OpenCV `5.1.0`, MediaPipe `1.2.3` (`face_landmarker.task`).

## 2. Baseline Feature & Provider Classification

| Surface / Feature | Current Provider | Classification | Observed Gaps / Inconsistencies |
| :--- | :--- | :--- | :--- |
| `Live Road View` | Synthetic Canvas / `<video>` + `/api/analyze/road-frame` | `simulation-only` (default) / `working/unverified` (video/cam) | Default synthetic canvas shows `1080p • Live` instead of `SIMULATION`; default warning text says `"Motorcycle approaching from your right"` while canvas motorcycle is drawn at `w * 0.19` (left). |
| `Navigation` | Leaflet + `/api/map/tiles` + OSRM | `working/unverified` | Traffic reroute relies on simulated density (`>=70%`); needs explicit `SIMULATED` route/ETA badge when no live traffic feed exists. |
| `Driver Monitoring` | Canvas sim / Webcam / Video + `/api/analyze/driver-frame` | `working/unverified` | Optional P2 module; lacks explicit consent gate before camera capture. |
| `System Status` | `useMobilityEngine` polling `/api/mobility/state` | `simulation-only` / inconsistent | Shows green `Safe` simultaneously with `Risk Level: High` (`POTENTIAL COLLISION AHEAD`); mixes connection with road clearance. |
| `Live Stats` | Backend scenario defaults + sparkline SVG | `simulation-only` | Displays `62%`, `48 km/h`, `0` and synthetic sparklines without defined denominator/coverage or `—` when unmeasured. |
| `HeaderBar` | Local `new Date()` clock + `/api/health` | `working/unverified` | Displays wall-clock time instead of active `run_id`, `source_mode`, and `last_update`. |
| `Alerts` | SQLite `safety_warnings` via `/api/mobility/state` | `working/unverified` | Lacks `evidence_ids`, `expires_at`, `recipient_scope`, `policy_version`, `reason_codes`, expired history separation, and `/app/events/:id`. |
| `Analytics` | Recharts + client telemetry array | `working/unverified` | Lacks persisted event breakdowns, coverage metrics, and link to Benchmarks. |
| `Settings` | Local React state + `/api/mobility/scenario` | `working/unverified` | Lacks consent controls, policy config view, mount calibration, and explicit cache/data deletion. |
| `ARISE / Overview` (`/app/overview`, `/app/sensors`) | — | `missing` | To implement in Gate G1. |
| `DriveSense` (`/app/drivesense`) | — | `missing` | To implement in Gate G1. |
| `RoadMemory` (`/app/roadmemory`) | — | `missing` | To implement in Gate G1. |
| `Connect` (`/app/connect`, `/advisory/:recipientId`) | — | `missing` | To implement in Gate G1. |
| `VACIE` (`/app/intersection`) | — | `missing` | To implement in Gate G2. |
| `Scenario Lab` (`/app/scenario-lab`) | — | `missing` | To implement in Gate G4. |
| `Benchmarks` (`/app/benchmarks`) | — | `missing` | To implement in Gate G4. |
| Automated Test Suites (`pytest`, `vitest`) | — | `missing` | To implement across G1–G6. |

## 3. Baseline Endpoints & Contracts
* Legacy endpoints preserved via additive strategy: `GET /api/health`, `GET /api/mobility/state`, `POST /api/mobility/scenario`, `POST /api/mobility/alerts`, `POST /api/mobility/alerts/{id}/ack`, `POST /api/mobility/alerts/ack-all`, `POST /api/analyze/road-frame`, `POST /api/analyze/driver-frame`, `POST /api/road/reset`, `POST /api/driver/reset`, `GET /api/map/tiles/{z}/{x}/{y}.png`, `GET /api/map/geocode`, `WS /ws/mobility`.
* Canonical `/api/v1/*` and `/ws/v2/*` endpoints (`schema_version="2.0"`) will be added in `backend/app/` without breaking existing routes.

## 4. Baseline Build Verification
* `cd frontend && npm run lint && npm run build`: passes (`0` errors).
* `GET http://127.0.0.1:8000/api/health`: returns `200 OK` (`database: sqlite+supabase`).
