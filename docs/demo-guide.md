# ANVAY Demo & Verification Guide

This guide walks through the prioritized live-verification flows in ANVAY without fabricating telemetry or disabling safety gates.

## 1. Starting and Testing Locally

```bash
# Run automated backend (pytest) + frontend (vitest, eslint, tsc/vite build)
./scripts/test.sh

# Or launch backend (127.0.0.1:8000) + frontend (127.0.0.1:5173)
./scripts/start.sh
# ...
./scripts/stop.sh
```

## 2. Primary Demo Flow: No-Camera Cooperative Exchange (`/app/connect` + `/advisory/recipient-B`)

1. Open `/app/connect` in Chrome and open `/advisory/recipient-B` in a second tab or narrow mobile-sized window.
2. In **Client A (Sender)**, click **Simulate No-Camera Harsh Braking (Client A)** or **Simulate Pothole / Surface Anomaly**.
   - **DriveSense** validates mount/timestamp continuity and suppresses single-sample spikes.
   - **RoadMemory** mints or updates a `CANDIDATE` Risk Passport (`SEG-NB-01`, `0°` heading, `60s` braking TTL) and persists it in SQLite WAL.
3. Observe **Client B (`recipient-B`, heading `0°`, GPS accuracy `6m`)** transitions to `CAUTION` on both `/app/connect` and `/advisory/recipient-B`.
4. Test **Resubmission Idempotency**: re-submit the same `observation_id` UUID (`POST /api/v1/observations/batch`) and confirm duplicate count rises without creating a duplicate Risk Passport or inflating `independent_source_count`.
5. Test **Direction & GPS Accuracy Suppression**: switch recipient selector to `recipient-C` (heading `180°`, opposite lane) — advisory clears to `MONITORING` with suppression reason `OPPOSITE_DIRECTION`. Increase GPS accuracy uncertainty `> 20m` and confirm `POSITION_INACCURATE` suppression.
6. Test **Expiry Clearing**: advance clock offset beyond `60s` and verify expired advisories automatically clear (`EXPIRED`).

## 3. Secondary Demo Flow: VACIE Spatial Conflict (`/app/intersection`)

1. Open `/app/intersection`. Select **Bus Occlusion** preset (`Stopped Bus` blocking line-of-sight to fast oncoming `moto-1`).
2. Step or play the simulation; observe 3.0s predicted paths, red overlap polygon, `obstructed` LoS indicator, and experimental rank `R = 0.45T + 0.25O + 0.20V + 0.10U`.
3. Switch to **Harmless Timed Crossing** and verify no false conflict qualifies.
4. Switch to **Uncalibrated Fault** or **Stale Tracks** (`> 750ms`) and verify VACIE safely refuses prediction (`UNAVAILABLE`).

## 4. Adaptive Capability Gate (`/app/sensors` & `/app/scenario-lab`)

1. Open `/app/sensors` (**ARISE / Sensors**): fault the roadside `Camera` source and observe `Metric VACIE` immediately transitions to `UNAVAILABLE`, while `Motion Events (DriveSense)` stays `AVAILABLE`. Fault `Network` and verify cached alerts indicate offline cache state.
2. Open `/app/benchmarks`: confirm initial `Not run` state (no hardcoded metrics), then execute a `VACIE`, `DriveSense`, `RoadMemory`, or `ARISE` evaluation against holdout seeds and export CSV/JSON reports.
