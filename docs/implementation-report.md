# ANVAY Implementation Report

## 1. Summary of Additive Extension

ANVAY was extended additively in `/Users/krishnabhadane/Documents/ANVAY` while preserving the existing ANVAY brand identity, white-and-blue cockpit design, interactive Drive dashboard, MapTiler/OSRM navigation card, and legacy `/api/*` + `/ws/mobility` endpoints.

### Implemented Architecture & Modules

- **Contracts, Policy & Persistence (`G1`):**
  - [policy_config.py](file:///Users/krishnabhadane/Documents/ANVAY/backend/app/domain/policy_config.py): Versioned `POLICY_VERSION = "anvay-policy-v1.0.0"`, `SCHEMA_VERSION = "2.0"`, and threshold tables (`MOTION_CONFIG`, `ROADMEMORY_CONFIG`, `VACIE_CONFIG`, `TRANSPORT_CONFIG`, `ADVISORY_CONFIG`).
  - [contracts.py](file:///Users/krishnabhadane/Documents/ANVAY/backend/app/domain/contracts.py): Pydantic v2 envelopes, observations, passports, capabilities, and advisories.
  - [v1_models.py](file:///Users/krishnabhadane/Documents/ANVAY/backend/app/storage/v1_models.py) & [v1_db.py](file:///Users/krishnabhadane/Documents/ANVAY/backend/app/storage/v1_db.py): SQLite WAL persistence with foreign keys (`v1_trips`, `v1_consents`, `v1_calibrations`, `v1_observations`, `v1_passports`, `v1_passport_evidence`, `v1_events`, `v1_advisories`, `v1_scenario_runs`, `v1_benchmarks`).
- **Core Intelligence Engines (`G1–G2`):**
  - [arise.py](file:///Users/krishnabhadane/Documents/ANVAY/backend/app/domain/arise.py): Deterministic source freshness/consent/mount/calibration gate across 5 capabilities with transition tracking.
  - [drivesense.py](file:///Users/krishnabhadane/Documents/ANVAY/backend/app/domain/drivesense.py): 0.3s smoothing, non-finite/gap/mount rejection, sustained braking/accel/cornering/surface/overspeed detection, 3s cooldown, explicit physical-cause boundaries, zero fabricated speeds.
  - [roadmemory.py](file:///Users/krishnabhadane/Documents/ANVAY/backend/app/domain/roadmemory.py): Synthetic directed road segments, spatial/heading/time clustering, unique `(passport_id, source_group)` corroboration, exponential decay ranking, TTL expiry, and strict directional/GPS-accuracy suppression (`OPPOSITE_DIRECTION`, `POSITION_INACCURATE`, `EXPIRED`).
  - [arbitration.py](file:///Users/krishnabhadane/Documents/ANVAY/backend/app/domain/arbitration.py): Single-primary advisory arbitration prioritizing safety urgency over routine status.
  - [vacie.py](file:///Users/krishnabhadane/Documents/ANVAY/backend/app/domain/vacie.py): 4+ point planar homography check via `cv2.findHomography`, 3.0s swept occupancy overlap via Sutherland-Hodgman polygon clipping, 2D line-of-sight occlusion ray intersection, ranking equation $R = 0.45T + 0.25O + 0.20V + 0.10U$, and consecutive-sample qualification with urgent bypass.
- **Scenario Lab & Benchmarks (`G4`):**
  - [catalog.json](file:///Users/krishnabhadane/Documents/ANVAY/fixtures/catalog.json) & [scenario_lab.py](file:///Users/krishnabhadane/Documents/ANVAY/backend/app/simulation/scenario_lab.py): 5 versioned deterministic fixtures with run/pause/resume/step/tick/reset/stop controls.
  - [benchmarks.py](file:///Users/krishnabhadane/Documents/ANVAY/backend/app/evaluation/benchmarks.py): Holdout-seed evaluation across `VACIE`, `DriveSense`, `RoadMemory`, and `ARISE` computing TP/FP/FN, Precision/Recall/F1, lead times, P95 latencies, and CSV/JSON exports.
- **Frontend Cockpit & Additive Routes (`G3`):**
  - Routes implemented in [App.tsx](file:///Users/krishnabhadane/Documents/ANVAY/frontend/src/App.tsx) and [Sidebar.tsx](file:///Users/krishnabhadane/Documents/ANVAY/frontend/src/components/Sidebar.tsx): `/app/overview`, `/app/drive`, `/app/drivesense`, `/app/roadmemory`, `/app/mobility-map`, `/app/intersection`, `/app/connect`, `/app/alerts`, `/app/events/:id`, `/app/analytics`, `/app/reports`, `/app/scenario-lab`, `/app/benchmarks`, `/app/sensors`, `/app/settings`, and distraction-free `/advisory/:recipientId`.
  - Fixed Drive UI inconsistencies: aligned `SIMULATION` vs `REPLAY` vs `CONTROLLED LIVE` labels in [LiveRoadView.tsx](file:///Users/krishnabhadane/Documents/ANVAY/frontend/src/components/LiveRoadView.tsx), placed simulated motorcycle on right lane matching its text advisory, removed conflicting green `Safe` label during hazard alerts in [SystemStatusCard.tsx](file:///Users/krishnabhadane/Documents/ANVAY/frontend/src/components/SystemStatusCard.tsx), removed unmeasured fake sparklines in [LiveStatsCard.tsx](file:///Users/krishnabhadane/Documents/ANVAY/frontend/src/components/LiveStatsCard.tsx), added explicit consent gate for driver camera in [DriverMonitoringCard.tsx](file:///Users/krishnabhadane/Documents/ANVAY/frontend/src/components/DriverMonitoringCard.tsx), and made route labels honest in [NavigationCard.tsx](file:///Users/krishnabhadane/Documents/ANVAY/frontend/src/components/NavigationCard.tsx).

## 2. Verification Results

Executed via [test.sh](file:///Users/krishnabhadane/Documents/ANVAY/scripts/test.sh) after the final code edit:

- **Backend `pytest` (`/Users/krishnabhadane/Documents/ANVAY/tests`):** `7 passed, 0 failed` (`4.55s`) covering unit and integration tests for acceptance flows `A02–A16`.
- **Frontend `vitest` (`frontend/src/App.test.tsx`):** `4 passed, 0 failed` (`1.12s`).
- **Frontend Lint & Build:** `npm run lint` (ESLint) exited `0`; `npm run build` (`tsc -b && vite build`) exited `0`.
- **Visual Screenshot Verification (`1440×900` headless Chrome):** Real rendered captures verified in `docs/evidence/` (`SS01_drive.png`, `SS02_drivesense.png`, `SS03_connect.png`, `SS04_vacie.png`, `SS05_benchmarks.png`, `SS06_arise_sensors.png`).

## 3. Repository Docs & Operational Scripts

- [current-state.md](file:///Users/krishnabhadane/Documents/ANVAY/docs/current-state.md)
- [implementation-decisions.md](file:///Users/krishnabhadane/Documents/ANVAY/docs/implementation-decisions.md)
- [api-contracts.md](file:///Users/krishnabhadane/Documents/ANVAY/docs/api-contracts.md)
- [demo-guide.md](file:///Users/krishnabhadane/Documents/ANVAY/docs/demo-guide.md)
- [limitations.md](file:///Users/krishnabhadane/Documents/ANVAY/docs/limitations.md)
- [dataset-licenses.md](file:///Users/krishnabhadane/Documents/ANVAY/docs/dataset-licenses.md)
- Operational scripts: [start.sh](file:///Users/krishnabhadane/Documents/ANVAY/scripts/start.sh), [stop.sh](file:///Users/krishnabhadane/Documents/ANVAY/scripts/stop.sh), [test.sh](file:///Users/krishnabhadane/Documents/ANVAY/scripts/test.sh).
