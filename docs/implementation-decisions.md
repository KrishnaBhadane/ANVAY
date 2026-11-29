# ANVAY — Implementation Decisions & Deviations

1. **Additive Extension Over Existing Monolith:**
   * Preserved `backend/main.py`, `backend/engine/`, `frontend/src/components/` (`Drive`, `Alerts`, `Analytics`, `Settings`), ANVAY logo, and favicon.
   * Added `backend/app/` for canonical `/api/v1/*` and `/ws/v2/*` domain services (`ARISE`, `DriveSense`, `RoadMemory`, `Connect`, `VACIE`, `Scenario Lab`, `Benchmarks`, `Unified Advisory Arbitration`) mounted directly into the existing FastAPI app in `backend/main.py`.
2. **Python 3.9 Compatibility:**
   * Host macOS uses Apple system `Python 3.9.6` cleanly with `FastAPI`, `SQLAlchemy 2`, `NumPy`, `OpenCV`, `ONNX Runtime`, and `MediaPipe` already installed. All new backend modules avoid Python 3.10+ `X | Y` union syntax (`from typing import Optional, Union`) to maintain 100% Python 3.9.6 compatibility without reinstalling a duplicate Python toolchain.
3. **Storage & Persistence:**
   * Primary prototype persistence uses local SQLite with **WAL mode** (`PRAGMA journal_mode=WAL`) and foreign keys enabled (`backend/anvay.db`) while retaining optional Supabase REST mirroring (`supabase_sync.py`) for legacy tables. Synthetic runs are strictly namespaced by `run_id` and `source_mode`.
4. **Routing & Legacy Aliases:**
   * Added `react-router-dom` with canonical `/app/*` routes (`/app/overview`, `/app/drive`, `/app/drivesense`, `/app/roadmemory`, `/app/intersection`, `/app/connect`, `/app/alerts`, `/app/analytics`, `/app/scenario-lab`, `/app/benchmarks`, `/app/sensors`, `/app/settings`, `/app/events/:id`, `/app/reports`, `/advisory/:recipientId`).
   * Preserved `/` (redirects/aliases to `/app/drive` so Drive remains the familiar default without blocking entry behind `TripSetupScreen`, which is accessible as a quick modal/trip drawer from Navigation).
5. **Deferrals (Per Spec Gate Priorities):**
   * `/app/traffic` signal control, direct automotive DSRC/C-V2X hardware, native Android Kotlin companion app, and SUMO simulation are deferred beyond P0.
   * Existing `Driver Monitoring` is labelled `DEMO / OPTIONAL P2` with explicit consent toggle before camera capture.
