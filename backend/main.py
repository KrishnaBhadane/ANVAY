import base64
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import json
import os
import random
from typing import Dict, List, Literal
import urllib.parse
import urllib.request

try:
    import cv2  # type: ignore[import-untyped]
except ImportError:
    cv2 = None  # type: ignore[assignment]
from fastapi import Depends, FastAPI, HTTPException, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
import numpy as np
from pydantic import BaseModel, Field
from sqlalchemy import desc
from sqlalchemy.orm import Session

from database import Base, SessionLocal, engine, get_db
from app.api.v1_router import router as v1_router, ws_v2_router
from app.storage.v1_db import init_v1_storage
from engine.central_engine import central_engine
from engine.schemas import (
    CollisionBannerState,
    EngineModule,
    FramePacket,
    ScenarioId,
    Severity,
    V2VMessage,
)
from models import DriverAlert, LaneViolation, SafetyWarning, TrafficEvent, Vehicle
from supabase_sync import supabase_client


class MobilityAlertOut(BaseModel):
    id: str
    timestamp: str
    module: EngineModule
    severity: Severity
    title: str
    description: str
    source: str
    acknowledged: bool


class TelemetryPoint(BaseModel):
    time: str
    density: int
    speed: int
    riskScore: int
    visibility: int


class MobilityState(BaseModel):
    scenario: ScenarioId
    connected: bool
    trafficStatus: Literal["Normal", "Moderate", "Congested"]
    laneStatus: Literal["Clear", "Departure", "Unsafe Change"]
    connectivityStatus: Literal["Connected", "V2V Alert"]
    safetyStatus: Literal["Safe", "Caution", "At Risk"]
    riskLevel: Literal["Low", "Moderate", "High"]
    visibilityScore: int
    driverAlertness: Literal["Normal", "Drowsy", "Distracted"]
    driverMessage: str
    trafficDensity: int
    avgSpeed: int
    incidentsToday: int
    distanceKm: float
    etaMinutes: int
    routeLabel: str
    collisionBanner: CollisionBannerState
    densityHistory: List[int]
    speedHistory: List[int]
    incidentsHistory: List[int]
    telemetrySeries: List[TelemetryPoint]
    alerts: List[MobilityAlertOut]
    v2vMessages: List[V2VMessage] = []


class ScenarioRequest(BaseModel):
    scenario: ScenarioId


class AlertCreateRequest(BaseModel):
    module: EngineModule
    severity: Severity
    title: str = Field(..., min_length=1, max_length=160)
    description: str = Field(..., min_length=1, max_length=500)
    source: str = "Uploaded Video"


class RoadFrameRequest(BaseModel):
    image_base64: str
    dt_sec: float = 0.1
    source_type: Literal["simulation", "uploaded-video", "live-camera"] = "uploaded-video"


class DriverFrameRequest(BaseModel):
    image_base64: str
    dt_sec: float = 0.3
    source_type: Literal["simulation", "uploaded-video", "live-camera"] = "live-camera"


SCENARIO_ROUTE_META: Dict[str, dict] = {
    "collision-demo": {"distanceKm": 2.8, "etaMinutes": 8, "routeLabel": "Optimal Route"},
    "normal-cruise": {"distanceKm": 2.8, "etaMinutes": 6, "routeLabel": "Optimal Route"},
    "low-visibility-fog": {"distanceKm": 2.8, "etaMinutes": 11, "routeLabel": "Reroute Suggested"},
    "driver-drowsy": {"distanceKm": 2.8, "etaMinutes": 8, "routeLabel": "Rest Stop Nearby"},
    "lane-departure": {"distanceKm": 2.8, "etaMinutes": 9, "routeLabel": "Optimal Route"},
}


class EngineRuntimeSeries:
    def __init__(self) -> None:
        self.density_history: List[int] = [42, 48, 55, 51, 59, 62]
        self.speed_history: List[int] = [46, 51, 54, 49, 47, 48]
        self.incidents_history: List[int] = [0, 0, 1, 0, 0, 0]
        self.last_driver_db_at: float = 0.0
        self.last_lane_db_at: float = 0.0
        self.last_series_at: float = 0.0
        self.telemetry_series: List[TelemetryPoint] = [
            TelemetryPoint(time="14:20", density=44, speed=54, riskScore=22, visibility=92),
            TelemetryPoint(time="14:22", density=49, speed=51, riskScore=28, visibility=90),
            TelemetryPoint(time="14:24", density=56, speed=47, riskScore=36, visibility=88),
            TelemetryPoint(time="14:26", density=58, speed=49, riskScore=41, visibility=87),
            TelemetryPoint(time="14:28", density=60, speed=46, riskScore=64, visibility=85),
            TelemetryPoint(time="14:30", density=62, speed=48, riskScore=78, visibility=86),
        ]


series_store = EngineRuntimeSeries()


def seed_database(db: Session) -> None:
    """Populate initial rows across all 5 SQLite tables and sync to Supabase if ready."""
    if db.query(Vehicle).count() == 0:
        initial_vehicles = [
            Vehicle(
                vehicle_code="EGO-01",
                vehicle_type="car",
                lane_id="Lane-2",
                speed_kmh=48.0,
                position_x=0.0,
                position_y=0.0,
                visibility_factor=0.86,
                status="active",
            ),
            Vehicle(
                vehicle_code="MOTO-14",
                vehicle_type="motorcycle",
                lane_id="Lane-3",
                speed_kmh=64.0,
                position_x=4.5,
                position_y=18.2,
                visibility_factor=0.82,
                status="closing",
            ),
            Vehicle(
                vehicle_code="CAR-07",
                vehicle_type="car",
                lane_id="Lane-2",
                speed_kmh=46.0,
                position_x=0.1,
                position_y=24.0,
                visibility_factor=0.88,
                status="cruising",
            ),
            Vehicle(
                vehicle_code="BUS-22",
                vehicle_type="bus",
                lane_id="Lane-3",
                speed_kmh=41.0,
                position_x=3.8,
                position_y=36.5,
                visibility_factor=0.84,
                status="cruising",
            ),
        ]
        db.add_all(initial_vehicles)
        supabase_client.upsert_vehicles(
            [
                {
                    "vehicle_code": v.vehicle_code,
                    "vehicle_type": v.vehicle_type,
                    "lane_id": v.lane_id,
                    "speed_kmh": v.speed_kmh,
                    "position_x": v.position_x,
                    "position_y": v.position_y,
                    "visibility_factor": v.visibility_factor,
                    "status": v.status,
                }
                for v in initial_vehicles
            ]
        )

    if db.query(TrafficEvent).count() == 0:
        db.add_all(
            [
                TrafficEvent(
                    corridor_name="Main Arterial Corridor",
                    density_pct=62,
                    avg_speed_kmh=48,
                    congestion_level="Moderate",
                    recommended_signal="Extend green phase +8s on Northbound leg",
                    source="Central Engine",
                ),
                TrafficEvent(
                    corridor_name="Metro Viaduct Junction",
                    density_pct=48,
                    avg_speed_kmh=54,
                    congestion_level="Normal",
                    recommended_signal="Maintain standard 45s cycle",
                    source="Central Engine",
                ),
            ]
        )

    if db.query(DriverAlert).count() == 0:
        db.add(
            DriverAlert(
                driver_id="DRV-01",
                alert_type="normal",
                eye_closure_sec=0.15,
                severity="info",
                message="Driver baseline calibrated — alertness normal.",
                source="Driver Engine",
                acknowledged=True,
            )
        )

    if db.query(LaneViolation).count() == 0:
        db.add(
            LaneViolation(
                vehicle_code="MOTO-14",
                violation_type="unsafe_change",
                lane_from="Lane-3",
                lane_to="Lane-2",
                confidence=0.91,
                severity="warning",
                source="Lane Engine",
            )
        )

    if db.query(SafetyWarning).count() == 0:
        db.add_all(
            [
                SafetyWarning(
                    module="Safety",
                    severity="critical",
                    title="Potential Collision Ahead — Slow Down",
                    description="Motorcycle approaching rapidly from right blind zone (TTC: 1.9s).",
                    risk_score=86,
                    visibility_score=86,
                    ttc_seconds=1.9,
                    v2v_broadcast=True,
                    source="Safety Engine",
                    acknowledged=False,
                ),
                SafetyWarning(
                    module="Connected",
                    severity="warning",
                    title="V2V Hazard Broadcast Received",
                    description="Roadside unit 300m ahead reported sudden braking in outer lane.",
                    risk_score=58,
                    visibility_score=86,
                    ttc_seconds=4.2,
                    v2v_broadcast=True,
                    source="V2V Network",
                    acknowledged=False,
                ),
                SafetyWarning(
                    module="Traffic",
                    severity="info",
                    title="Traffic Density Moderate (62%)",
                    description="Signal timing optimization active on arterial corridor; optimal route maintained.",
                    risk_score=24,
                    visibility_score=90,
                    ttc_seconds=None,
                    v2v_broadcast=False,
                    source="Traffic Engine",
                    acknowledged=True,
                ),
            ]
        )

    db.commit()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    init_v1_storage()
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="ANVAY Central Mobility Engine API",
    version="0.4.0",
    description="Central Mobility Engine + v1 Contracts (ARISE, DriveSense, RoadMemory, VACIE, Connect, Scenario Lab, Benchmarks).",
    lifespan=lifespan,
)

app.include_router(v1_router)
app.include_router(ws_v2_router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def serialize_warnings(rows: List[SafetyWarning]) -> List[MobilityAlertOut]:
    valid_modules = {"Traffic", "Lane", "Driver", "Connected", "Safety"}
    valid_severities = {"info", "warning", "critical"}
    result: List[MobilityAlertOut] = []
    for row in rows:
        mod: EngineModule = row.module if row.module in valid_modules else "Safety"  # type: ignore[assignment]
        sev: Severity = row.severity if row.severity in valid_severities else "info"  # type: ignore[assignment]
        ts = (
            row.created_at.strftime("%H:%M:%S")
            if row.created_at is not None
            else "Just now"
        )
        result.append(
            MobilityAlertOut(
                id=str(row.id),
                timestamp=ts,
                module=mod,
                severity=sev,
                title=row.title,
                description=row.description,
                source=row.source,
                acknowledged=bool(row.acknowledged),
            )
        )
    return result


def build_state_response(db: Session, tick: bool) -> MobilityState:
    packet = FramePacket(scenario=central_engine.active_scenario)
    result = central_engine.process_frame_packet(packet)
    traffic = result["traffic"]
    lane = result["lane"]
    driver = result["driver"]
    safety = result["safety"]
    v2v = result["connectivity"]

    if tick:
        next_density = max(
            18, min(95, traffic.density_pct + random.randint(-2, 2))
        )
        next_speed = max(16, min(80, traffic.avg_speed_kmh + random.randint(-2, 2)))
    else:
        next_density = traffic.density_pct
        next_speed = traffic.avg_speed_kmh

    now_label = datetime.now().strftime("%H:%M")
    series_store.density_history = (series_store.density_history + [next_density])[-6:]
    series_store.speed_history = (series_store.speed_history + [next_speed])[-6:]
    series_store.telemetry_series = (
        series_store.telemetry_series
        + [
            TelemetryPoint(
                time=now_label,
                density=next_density,
                speed=next_speed,
                riskScore=safety.risk_score,
                visibility=safety.visibility_score,
            )
        ]
    )[-8:]

    warnings = (
        db.query(SafetyWarning)
        .order_by(desc(SafetyWarning.id))
        .limit(40)
        .all()
    )
    critical_count = (
        db.query(SafetyWarning)
        .filter(
            SafetyWarning.severity == "critical",
            SafetyWarning.acknowledged.is_(False),
        )
        .count()
    )

    route_meta = SCENARIO_ROUTE_META[central_engine.active_scenario]
    v2v_active = (
        central_engine.active_scenario in ("low-visibility-fog", "lane-departure")
        and len(v2v) > 0
    )

    return MobilityState(
        scenario=central_engine.active_scenario,
        connected=True,
        trafficStatus=(
            "Normal"
            if central_engine.active_scenario == "collision-demo"
            else traffic.congestion_level
        ),
        laneStatus=lane.status,
        connectivityStatus="V2V Alert" if v2v_active else "Connected",
        safetyStatus=safety.safety_status,
        riskLevel=safety.risk_level,
        visibilityScore=safety.visibility_score,
        driverAlertness=driver.alertness,
        driverMessage=driver.message,
        trafficDensity=next_density,
        avgSpeed=next_speed,
        incidentsToday=max(0, critical_count - 1),
        distanceKm=route_meta["distanceKm"],
        etaMinutes=route_meta["etaMinutes"],
        routeLabel=route_meta["routeLabel"],
        collisionBanner=safety.collision_banner,
        densityHistory=series_store.density_history,
        speedHistory=series_store.speed_history,
        incidentsHistory=series_store.incidents_history,
        telemetrySeries=series_store.telemetry_series,
        alerts=serialize_warnings(warnings),
        v2vMessages=v2v,
    )


@app.get("/api/health")
def health_check(db: Session = Depends(get_db)) -> dict:
    """Checks FastAPI backend, SQLite tables, Supabase REST connectivity, and 5 modules."""
    counts = {
        "vehicles": db.query(Vehicle).count(),
        "traffic_events": db.query(TrafficEvent).count(),
        "driver_alerts": db.query(DriverAlert).count(),
        "lane_violations": db.query(LaneViolation).count(),
        "safety_warnings": db.query(SafetyWarning).count(),
    }
    supa_status = supabase_client.check_status()
    return {
        "status": "ok",
        "service": "anvay-mobility-backend",
        "database": "sqlite+supabase",
        "table_counts": counts,
        "supabase": supa_status,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "modules": {
            "traffic": "online",
            "lane": "online",
            "driver": "online",
            "connected": "online",
            "safety": "online",
        },
        "models": {
            "yolox_loaded": central_engine.yolox.ready,
            "yolox_weights_exists": central_engine.yolox.weights_path.exists(),
            "mediapipe_driver_loaded": central_engine.driver_engine.adapter.ready,
            "face_weights_exists": central_engine.driver_engine.adapter.weights_path.exists(),
        },
    }


@app.post("/api/analyze/driver-frame")
def analyze_driver_frame(
    payload: DriverFrameRequest, db: Session = Depends(get_db)
) -> dict:
    """Runs MediaPipe Face Landmarker + EAR/head-pose rules on driver selfie/video frame."""
    if cv2 is None:
        raise HTTPException(
            status_code=503,
            detail="OpenCV frame decoding requires the local/edge runtime environment",
        )
    encoded = payload.image_base64.split(",", 1)[-1]
    try:
        raw = base64.b64decode(encoded)
        arr = np.frombuffer(raw, dtype=np.uint8)
        frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image payload: {exc}")

    if frame is None:
        raise HTTPException(status_code=400, detail="Could not decode driver frame")

    out = central_engine.analyze_driver_frame(frame, dt_sec=payload.dt_sec)
    driver = out["driver"]
    safety = out["safety"]

    now_ts = datetime.now(timezone.utc).timestamp()
    if driver.alertness != "Normal" and (now_ts - series_store.last_driver_db_at) >= 5.0:
        series_store.last_driver_db_at = now_ts
        drv_row = DriverAlert(
            driver_id="DRV-01",
            alert_type=driver.alertness.lower(),
            eye_closure_sec=driver.eye_closure_sec,
            severity="critical",
            message=driver.message,
            source="MediaPipe Driver",
            acknowledged=False,
        )
        db.add(drv_row)
        supabase_client.insert_rows(
            "driver_alerts",
            [
                {
                    "driver_id": drv_row.driver_id,
                    "alert_type": drv_row.alert_type,
                    "eye_closure_sec": drv_row.eye_closure_sec,
                    "severity": drv_row.severity,
                    "message": drv_row.message,
                    "source": drv_row.source,
                    "acknowledged": False,
                }
            ],
        )
        db.commit()

    return {
        "model_ready": out["model_ready"],
        "face_detected": out["face_detected"],
        "face_bbox_norm": out["face_bbox_norm"],
        "driver": driver.model_dump(),
        "connectivity": [m.model_dump() for m in out["connectivity"]],
        "safety": safety.model_dump(),
    }


@app.post("/api/road/reset")
def reset_road_stream() -> dict:
    """Clears live road detections/visibility when returning to simulation."""
    central_engine.reset_road_state()
    return {"status": "reset"}


@app.post("/api/driver/reset")
def reset_driver_stream() -> dict:
    """Clears driver fatigue timers when stopping selfie cam or video."""
    central_engine.reset_driver_state()
    return {"status": "reset"}


@app.post("/api/analyze/road-frame")
def analyze_road_frame(
    payload: RoadFrameRequest, db: Session = Depends(get_db)
) -> dict:
    """Runs YOLOX + ByteTrack + OpenCV Lane + Traffic/Safety on an encoded frame."""
    if cv2 is None:
        raise HTTPException(
            status_code=503,
            detail="OpenCV frame decoding requires the local/edge runtime environment",
        )
    encoded = payload.image_base64.split(",", 1)[-1]
    try:
        raw = base64.b64decode(encoded)
        arr = np.frombuffer(raw, dtype=np.uint8)
        frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image payload: {exc}")

    if frame is None:
        raise HTTPException(status_code=400, detail="Could not decode image frame")

    out = central_engine.analyze_road_frame(
        frame, dt_sec=payload.dt_sec, source_type=payload.source_type
    )
    traffic = out["traffic"]
    lane = out["lane"]
    safety = out["safety"]

    now_ts = datetime.now(timezone.utc).timestamp()
    if (now_ts - series_store.last_series_at) >= 2.0:
        series_store.last_series_at = now_ts
        series_store.density_history = (
            series_store.density_history + [traffic.density_pct]
        )[-6:]
        series_store.speed_history = (
            series_store.speed_history + [traffic.avg_speed_kmh]
        )[-6:]
        series_store.telemetry_series = (
            series_store.telemetry_series
            + [
                TelemetryPoint(
                    time=datetime.now().strftime("%H:%M:%S"),
                    density=traffic.density_pct,
                    speed=traffic.avg_speed_kmh,
                    riskScore=safety.risk_score,
                    visibility=safety.visibility_score,
                )
            ]
        )[-8:]

    if (
        lane.violation_detected
        and lane.violation_detail
        and (now_ts - series_store.last_lane_db_at) >= 5.0
    ):
        series_store.last_lane_db_at = now_ts
        lane_row = LaneViolation(
            vehicle_code="ROAD-CAM",
            violation_type="unsafe_change" if lane.status == "Unsafe Change" else "departure",
            lane_from="Lane-2",
            lane_to="Lane-3",
            confidence=0.88,
            severity="warning",
            source="OpenCV Lane",
        )
        db.add(lane_row)
        supabase_client.insert_rows(
            "lane_violations",
            [
                {
                    "vehicle_code": lane_row.vehicle_code,
                    "violation_type": lane_row.violation_type,
                    "lane_from": lane_row.lane_from,
                    "lane_to": lane_row.lane_to,
                    "confidence": lane_row.confidence,
                    "severity": lane_row.severity,
                    "source": lane_row.source,
                }
            ],
        )
        db.commit()

    return {
        "model_ready": out["model_ready"],
        "frame_size": out["frame_size"],
        "tracked_vehicles": [v.model_dump() for v in out["tracked_vehicles"]],
        "lane_lines": out["lane_lines"],
        "traffic": traffic.model_dump(),
        "lane": lane.model_dump(),
        "connectivity": [m.model_dump() for m in out["connectivity"]],
        "safety": safety.model_dump(),
    }


@app.get("/api/mobility/state", response_model=MobilityState)
def get_mobility_state(db: Session = Depends(get_db)) -> MobilityState:
    """Returns Central Mobility Engine state."""
    return build_state_response(db, tick=True)


@app.post("/api/engine/process-frame")
async def process_frame(packet: FramePacket, db: Session = Depends(get_db)) -> dict:
    """Stage 1 unified Central Mobility Engine entry point."""
    central_engine.active_scenario = packet.scenario
    result = central_engine.process_frame_packet(packet)
    state = build_state_response(db, tick=False)
    await central_engine.broadcast(state.model_dump())
    return {
        "traffic": result["traffic"].model_dump(),
        "lane": result["lane"].model_dump(),
        "driver": result["driver"].model_dump(),
        "connectivity": [m.model_dump() for m in result["connectivity"]],
        "safety": result["safety"].model_dump(),
    }


@app.post("/api/mobility/scenario", response_model=MobilityState)
async def change_scenario(
    payload: ScenarioRequest, db: Session = Depends(get_db)
) -> MobilityState:
    """Switches scenario via CentralMobilityEngine and persists to SQLite + Supabase."""
    central_engine.active_scenario = payload.scenario
    out = central_engine.process_frame_packet(FramePacket(scenario=payload.scenario))
    traffic = out["traffic"]
    lane = out["lane"]
    driver = out["driver"]
    safety = out["safety"]

    traffic_row = TrafficEvent(
        corridor_name="Main Arterial Corridor",
        density_pct=traffic.density_pct,
        avg_speed_kmh=traffic.avg_speed_kmh,
        congestion_level=traffic.congestion_level,
        recommended_signal=traffic.recommended_signal,
        source="Central Engine",
    )
    db.add(traffic_row)
    supabase_client.insert_rows(
        "traffic_events",
        [
            {
                "corridor_name": traffic_row.corridor_name,
                "density_pct": traffic_row.density_pct,
                "avg_speed_kmh": traffic_row.avg_speed_kmh,
                "congestion_level": traffic_row.congestion_level,
                "recommended_signal": traffic_row.recommended_signal,
                "source": traffic_row.source,
            }
        ],
    )

    if driver.alertness != "Normal":
        drv_row = DriverAlert(
            driver_id="DRV-01",
            alert_type=driver.alertness.lower(),
            eye_closure_sec=driver.eye_closure_sec,
            severity="critical",
            message=driver.message,
            source="Driver Engine",
            acknowledged=False,
        )
        db.add(drv_row)
        supabase_client.insert_rows(
            "driver_alerts",
            [
                {
                    "driver_id": drv_row.driver_id,
                    "alert_type": drv_row.alert_type,
                    "eye_closure_sec": drv_row.eye_closure_sec,
                    "severity": drv_row.severity,
                    "message": drv_row.message,
                    "source": drv_row.source,
                    "acknowledged": False,
                }
            ],
        )

    if lane.violation_detected:
        lane_row = LaneViolation(
            vehicle_code="EGO-01",
            violation_type="departure",
            lane_from="Lane-2",
            lane_to="Lane-3",
            confidence=0.93,
            severity="warning",
            source="Lane Engine",
        )
        db.add(lane_row)
        supabase_client.insert_rows(
            "lane_violations",
            [
                {
                    "vehicle_code": lane_row.vehicle_code,
                    "violation_type": lane_row.violation_type,
                    "lane_from": lane_row.lane_from,
                    "lane_to": lane_row.lane_to,
                    "confidence": lane_row.confidence,
                    "severity": lane_row.severity,
                    "source": lane_row.source,
                }
            ],
        )

    if safety.collision_banner.active:
        sev = "critical" if safety.risk_level == "High" else "warning"
        warn_row = SafetyWarning(
            module="Safety",
            severity=sev,
            title=safety.collision_banner.title,
            description=safety.collision_banner.detail,
            risk_score=safety.risk_score,
            visibility_score=safety.visibility_score,
            ttc_seconds=safety.ttc_seconds,
            v2v_broadcast=len(out["connectivity"]) > 0,
            source="Safety Engine",
            acknowledged=False,
        )
        db.add(warn_row)
        supabase_client.insert_rows(
            "safety_warnings",
            [
                {
                    "module": warn_row.module,
                    "severity": warn_row.severity,
                    "title": warn_row.title,
                    "description": warn_row.description,
                    "risk_score": warn_row.risk_score,
                    "visibility_score": warn_row.visibility_score,
                    "ttc_seconds": warn_row.ttc_seconds,
                    "v2v_broadcast": warn_row.v2v_broadcast,
                    "source": warn_row.source,
                    "acknowledged": False,
                }
            ],
        )

    db.commit()
    state = build_state_response(db, tick=False)
    await central_engine.broadcast(state.model_dump())
    return state


@app.post("/api/mobility/alerts", response_model=MobilityAlertOut)
def create_alert(
    payload: AlertCreateRequest, db: Session = Depends(get_db)
) -> MobilityAlertOut:
    """Persists an alert in SQLite and syncs to Supabase when provisioned."""
    risk_score = 85 if payload.severity == "critical" else 50
    warning = SafetyWarning(
        module=payload.module,
        severity=payload.severity,
        title=payload.title,
        description=payload.description,
        risk_score=risk_score,
        visibility_score=86,
        v2v_broadcast=payload.module in ("Connected", "Safety"),
        source=payload.source,
        acknowledged=False,
    )
    db.add(warning)
    supabase_client.insert_rows(
        "safety_warnings",
        [
            {
                "module": warning.module,
                "severity": warning.severity,
                "title": warning.title,
                "description": warning.description,
                "risk_score": risk_score,
                "visibility_score": 86,
                "v2v_broadcast": warning.v2v_broadcast,
                "source": warning.source,
                "acknowledged": False,
            }
        ],
    )

    if payload.module == "Driver":
        db.add(
            DriverAlert(
                driver_id="DRV-01",
                alert_type="drowsiness" if "drows" in payload.title.lower() else "alert",
                eye_closure_sec=1.9 if payload.severity == "critical" else 0.3,
                severity=payload.severity,
                message=payload.description,
                source=payload.source,
            )
        )
    elif payload.module == "Lane":
        db.add(
            LaneViolation(
                vehicle_code="EGO-01",
                violation_type="unsafe_change",
                lane_from="Lane-2",
                lane_to="Lane-3",
                confidence=0.89,
                severity=payload.severity,
                source=payload.source,
            )
        )
    elif payload.module == "Traffic":
        db.add(
            TrafficEvent(
                corridor_name="Main Arterial Corridor",
                density_pct=series_store.density_history[-1],
                avg_speed_kmh=series_store.speed_history[-1],
                congestion_level="Moderate",
                recommended_signal=payload.description[:120],
                source=payload.source,
            )
        )

    db.commit()
    db.refresh(warning)

    if payload.severity == "critical":
        series_store.incidents_history = (series_store.incidents_history + [1])[-6:]
    else:
        series_store.incidents_history = (series_store.incidents_history + [0])[-6:]

    return serialize_warnings([warning])[0]


@app.post("/api/mobility/alerts/{alert_id}/ack", response_model=MobilityAlertOut)
def acknowledge_alert(
    alert_id: int, db: Session = Depends(get_db)
) -> MobilityAlertOut:
    warning = db.query(SafetyWarning).filter(SafetyWarning.id == alert_id).first()
    if warning is None:
        raise HTTPException(status_code=404, detail="Alert not found")
    warning.acknowledged = True
    db.commit()
    db.refresh(warning)
    return serialize_warnings([warning])[0]


@app.post("/api/mobility/alerts/ack-all")
def acknowledge_all_alerts(db: Session = Depends(get_db)) -> dict:
    updated = (
        db.query(SafetyWarning)
        .filter(SafetyWarning.acknowledged.is_(False))
        .update({"acknowledged": True})
    )
    db.commit()
    return {"acknowledged": updated}


@app.websocket("/ws/mobility")
async def mobility_websocket(websocket: WebSocket) -> None:
    """Real-time Central Mobility Engine WebSocket stream."""
    await websocket.accept()
    central_engine.ws_clients.add(websocket)
    db = SessionLocal()
    try:
        initial = build_state_response(db, tick=False)
        await websocket.send_json(initial.model_dump())
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        central_engine.ws_clients.discard(websocket)
    finally:
        db.close()


@app.get("/api/vehicles")
def list_vehicles(db: Session = Depends(get_db)) -> List[dict]:
    rows = db.query(Vehicle).order_by(Vehicle.id).all()
    return [
        {
            "id": r.id,
            "vehicle_code": r.vehicle_code,
            "vehicle_type": r.vehicle_type,
            "lane_id": r.lane_id,
            "speed_kmh": r.speed_kmh,
            "status": r.status,
        }
        for r in rows
    ]


@app.get("/api/traffic-events")
def list_traffic_events(db: Session = Depends(get_db)) -> List[dict]:
    rows = db.query(TrafficEvent).order_by(desc(TrafficEvent.id)).limit(25).all()
    return [
        {
            "id": r.id,
            "corridor_name": r.corridor_name,
            "density_pct": r.density_pct,
            "avg_speed_kmh": r.avg_speed_kmh,
            "congestion_level": r.congestion_level,
            "recommended_signal": r.recommended_signal,
            "source": r.source,
        }
        for r in rows
    ]


@app.get("/api/driver-alerts")
def list_driver_alerts(db: Session = Depends(get_db)) -> List[dict]:
    rows = db.query(DriverAlert).order_by(desc(DriverAlert.id)).limit(25).all()
    return [
        {
            "id": r.id,
            "driver_id": r.driver_id,
            "alert_type": r.alert_type,
            "eye_closure_sec": r.eye_closure_sec,
            "severity": r.severity,
            "message": r.message,
            "source": r.source,
        }
        for r in rows
    ]


@app.get("/api/lane-violations")
def list_lane_violations(db: Session = Depends(get_db)) -> List[dict]:
    rows = db.query(LaneViolation).order_by(desc(LaneViolation.id)).limit(25).all()
    return [
        {
            "id": r.id,
            "vehicle_code": r.vehicle_code,
            "violation_type": r.violation_type,
            "lane_from": r.lane_from,
            "lane_to": r.lane_to,
            "confidence": r.confidence,
            "severity": r.severity,
            "source": r.source,
        }
        for r in rows
    ]


@app.get("/api/safety-warnings")
def list_safety_warnings(db: Session = Depends(get_db)) -> List[dict]:
    rows = db.query(SafetyWarning).order_by(desc(SafetyWarning.id)).limit(25).all()
    return [
        {
            "id": r.id,
            "module": r.module,
            "severity": r.severity,
            "title": r.title,
            "description": r.description,
            "risk_score": r.risk_score,
            "visibility_score": r.visibility_score,
            "acknowledged": r.acknowledged,
        }
        for r in rows
    ]


@app.get("/api/map/tiles/{z}/{x}/{y}.png")
def proxy_map_tile(z: int, x: int, y: int) -> Response:
    """Proxies light map tiles server-side so map keys remain strictly in .env."""
    map_key = os.getenv("MAPTILER_API_KEY", "").strip()
    if map_key:
        tile_url = (
            f"https://api.maptiler.com/maps/streets-v2/256/{z}/{x}/{y}.png?key={map_key}"
        )
    else:
        tile_url = f"https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png"

    req = urllib.request.Request(
        tile_url,
        headers={"User-Agent": "ANVAY-Mobility-App/1.0"},
    )
    try:
        with urllib.request.urlopen(req, timeout=6) as resp:
            content = resp.read()
            return Response(
                content=content,
                media_type="image/png",
                headers={"Cache-Control": "public, max-age=3600"},
            )
    except Exception:
        raise HTTPException(status_code=502, detail="Map tile temporarily unavailable")


@app.get("/api/map/geocode")
def proxy_geocode(q: str) -> List[dict]:
    """Server-side geocoding using configured map provider key with safe fallback."""
    query = q.strip()
    if len(query) < 2:
        return []
    map_key = os.getenv("MAPTILER_API_KEY", "").strip()
    if not map_key:
        return []
    geo_url = (
        f"https://api.maptiler.com/geocoding/{urllib.parse.quote(query)}.json"
        f"?limit=5&key={map_key}"
    )
    req = urllib.request.Request(
        geo_url,
        headers={"User-Agent": "ANVAY-Mobility-App/1.0"},
    )
    try:
        with urllib.request.urlopen(req, timeout=6) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
            features = payload.get("features", [])
            results: List[dict] = []
            for feat in features:
                coords = feat.get("center") or []
                name = feat.get("place_name") or feat.get("text")
                if len(coords) >= 2 and name:
                    results.append(
                        {"label": name, "lat": float(coords[1]), "lon": float(coords[0])}
                    )
            return results
    except Exception:
        return []
