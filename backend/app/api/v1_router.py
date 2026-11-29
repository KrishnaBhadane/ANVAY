import csv
import io
import json
import time
import uuid
from typing import Any, Dict, List, Optional, Set

from fastapi import APIRouter, Depends, HTTPException, Query, Response, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from sqlalchemy import desc
from sqlalchemy.orm import Session

from app.domain.arbitration import advisory_arbitrator
from app.domain.arise import arise_engine
from app.domain.contracts import (
    Advisory,
    DriveSenseProcessRequest,
    ObservationBatchRequest,
    ObservationBatchResponse,
    RecipientPositionUpdate,
    SourceMode,
)
from app.domain.drivesense import drivesense_processor
from app.domain.policy_config import (
    POLICY_VERSION,
    ROADMEMORY_CONFIG,
    SCHEMA_VERSION,
    TRANSPORT_CONFIG,
    get_policy_hash,
    get_policy_snapshot,
)
from app.domain.roadmemory import SYNTHETIC_SEGMENTS, roadmemory_engine
from app.domain.vacie import vacie_engine, validate_planar_homography
from app.evaluation.benchmarks import benchmark_runner
from app.simulation.scenario_lab import SCENARIO_CATALOG, scenario_lab
from app.storage.v1_models import (
    V1Advisory,
    V1BenchmarkRun,
    V1Calibration,
    V1Consent,
    V1Event,
    V1Observation,
    V1Passport,
    V1PassportEvidence,
    V1ScenarioRun,
    V1Trip,
)
from database import SessionLocal, get_db

router = APIRouter(prefix="/api/v1", tags=["ANVAY v1"])
ws_v2_router = APIRouter(tags=["ANVAY WS v2"])

# Active recipient positions & session state
RECIPIENT_POSITIONS: Dict[str, dict] = {
    "recipient-B": {
        "recipient_id": "recipient-B",
        "lat": 18.5214,
        "lon": 73.8560,
        "heading_deg": 0.0,
        "accuracy_m": 6.0,
        "segment_id": "SEG-NB-01",
    },
    "recipient-C": {
        "recipient_id": "recipient-C",
        "lat": 18.5214,
        "lon": 73.8563,
        "heading_deg": 180.0,
        "accuracy_m": 6.0,
        "segment_id": "SEG-SB-01",
    },
}
WS_STATE_CLIENTS: Set[WebSocket] = set()
WS_ADVISORY_CLIENTS: Dict[str, Set[WebSocket]] = {}


def _now_ms() -> int:
    return int(time.time() * 1000)


def _make_error(code: str, message: str, details: Optional[dict] = None) -> dict:
    return {
        "code": code,
        "message": message,
        "details": details or {},
        "correlation_id": f"corr-{uuid.uuid4().hex[:10]}",
    }


async def _broadcast_v2(event_type: str, payload: dict, run_id: Optional[str] = None, source_mode: str = "SIMULATION") -> None:
    envelope = {
        "type": event_type,
        "schema_version": SCHEMA_VERSION,
        "sequence": advisory_arbitrator.next_seq(),
        "run_id": run_id,
        "source_mode": source_mode,
        "issued_at_ms": _now_ms(),
        "payload": payload,
    }
    dead: List[WebSocket] = []
    for ws in list(WS_STATE_CLIENTS):
        try:
            await ws.send_json(envelope)
        except Exception:
            dead.append(ws)
    for ws in dead:
        WS_STATE_CLIENTS.discard(ws)


# --- Health & Capabilities (ARISE) ---


@router.get("/health")
def v1_health(db: Session = Depends(get_db)) -> dict:
    cap = arise_engine.evaluate()
    return {
        "status": "ok",
        "schema_version": SCHEMA_VERSION,
        "policy_version": POLICY_VERSION,
        "policy_hash": get_policy_hash(),
        "timestamp_ms": _now_ms(),
        "counts": {
            "trips": db.query(V1Trip).count(),
            "observations": db.query(V1Observation).count(),
            "passports": db.query(V1Passport).count(),
            "events": db.query(V1Event).count(),
            "advisories": db.query(V1Advisory).count(),
        },
        "capabilities": [c.model_dump() for c in cap["capabilities"]],
    }


@router.get("/capabilities")
def get_capabilities(now_ms: Optional[int] = None) -> dict:
    res = arise_engine.evaluate(now_ms=now_ms)
    return {
        "evaluated_at_ms": res["evaluated_at_ms"],
        "sources": [s.model_dump() for s in res["sources"]],
        "capabilities": [c.model_dump() for c in res["capabilities"]],
        "transitions": [t.model_dump() for t in res["transitions"]],
    }


@router.get("/sensors")
def get_sensors(now_ms: Optional[int] = None) -> dict:
    res = arise_engine.evaluate(now_ms=now_ms)
    return {
        "evaluated_at_ms": res["evaluated_at_ms"],
        "sources": [s.model_dump() for s in res["sources"]],
    }


class SensorFaultRequest(BaseModel):
    source_key: str  # imu, gps, camera, network
    present: Optional[bool] = None
    consent: Optional[bool] = None
    mount_valid: Optional[bool] = None
    calibration_valid: Optional[bool] = None
    accuracy_m: Optional[float] = None
    coverage: Optional[float] = None
    cache_valid: Optional[bool] = None
    timestamp_ms: Optional[int] = None


@router.post("/sensors/fault")
async def update_sensor_fault(payload: SensorFaultRequest) -> dict:
    if payload.source_key not in ("imu", "gps", "camera", "network"):
        raise HTTPException(
            status_code=422,
            detail=_make_error("INVALID_SOURCE", f"Unknown source key: {payload.source_key}"),
        )
    if payload.cache_valid is not None:
        arise_engine.cache_valid = payload.cache_valid
    arise_engine.update_source(
        payload.source_key,
        present=payload.present,
        consent=payload.consent,
        mount_valid=payload.mount_valid,
        calibration_valid=payload.calibration_valid,
        accuracy_m=payload.accuracy_m,
        coverage=payload.coverage,
        timestamp_ms=payload.timestamp_ms,
    )
    res = arise_engine.evaluate(now_ms=payload.timestamp_ms)
    # Expire unsupported spatial advisories immediately if VACIE degraded
    cap_map = {c.capability_id: c.status for c in res["capabilities"]}
    if cap_map.get("metric_vacie") == "UNAVAILABLE":
        advisory_arbitrator.expire_by_evidence_kind("VACIE_SPATIAL")
    await _broadcast_v2("CAPABILITY_UPDATE", {"capabilities": [c.model_dump() for c in res["capabilities"]]})
    return {
        "evaluated_at_ms": res["evaluated_at_ms"],
        "sources": [s.model_dump() for s in res["sources"]],
        "capabilities": [c.model_dump() for c in res["capabilities"]],
        "transitions": [t.model_dump() for t in res["transitions"]],
    }


# --- Trips & Policy & Consent ---


class TripCreateRequest(BaseModel):
    source_mode: SourceMode = "SIMULATION"
    origin_label: Optional[str] = None
    destination_label: Optional[str] = None
    run_id: Optional[str] = None


@router.post("/trips")
def create_trip(payload: TripCreateRequest, db: Session = Depends(get_db)) -> dict:
    tid = f"trip-{uuid.uuid4().hex[:8]}"
    now_ms = _now_ms()
    trip = V1Trip(
        trip_id=tid,
        run_id=payload.run_id,
        source_mode=payload.source_mode,
        origin_label=payload.origin_label,
        destination_label=payload.destination_label,
        status="ACTIVE",
        started_at_ms=now_ms,
    )
    db.add(trip)
    db.commit()
    return {
        "trip_id": tid,
        "run_id": payload.run_id,
        "source_mode": payload.source_mode,
        "status": "ACTIVE",
        "started_at_ms": now_ms,
    }


@router.post("/trips/{trip_id}/end")
def end_trip(trip_id: str, db: Session = Depends(get_db)) -> dict:
    trip = db.query(V1Trip).filter(V1Trip.trip_id == trip_id).first()
    if trip is None:
        raise HTTPException(status_code=404, detail=_make_error("TRIP_NOT_FOUND", "Trip not found"))
    trip.status = "ENDED"
    trip.ended_at_ms = _now_ms()
    db.commit()
    return {"trip_id": trip_id, "status": "ENDED", "ended_at_ms": trip.ended_at_ms}


@router.get("/policy")
def get_policy() -> dict:
    return {
        **get_policy_snapshot(),
        "policy_hash": get_policy_hash(),
    }


@router.get("/consents")
def list_consents(db: Session = Depends(get_db)) -> List[dict]:
    rows = db.query(V1Consent).all()
    return [
        {
            "scope": r.scope,
            "granted": bool(r.granted),
            "retention_hours": r.retention_hours,
            "updated_at_ms": r.updated_at_ms,
        }
        for r in rows
    ]


class ConsentUpdateRequest(BaseModel):
    scope: str
    granted: bool
    retention_hours: Optional[int] = Field(default=None, ge=1, le=720)


@router.post("/consents")
def update_consent(payload: ConsentUpdateRequest, db: Session = Depends(get_db)) -> dict:
    now_ms = _now_ms()
    row = db.query(V1Consent).filter(V1Consent.scope == payload.scope).first()
    if row is None:
        row = V1Consent(
            scope=payload.scope,
            granted=payload.granted,
            retention_hours=payload.retention_hours or 24,
            updated_at_ms=now_ms,
        )
        db.add(row)
    else:
        row.granted = payload.granted
        if payload.retention_hours is not None:
            row.retention_hours = payload.retention_hours
        row.updated_at_ms = now_ms
    db.commit()

    if payload.scope in ("imu", "motion"):
        arise_engine.update_source("imu", consent=payload.granted, timestamp_ms=now_ms)
    elif payload.scope in ("gps", "location"):
        arise_engine.update_source("gps", consent=payload.granted, timestamp_ms=now_ms)
    elif payload.scope == "camera":
        arise_engine.update_source("camera", consent=payload.granted, timestamp_ms=now_ms)

    return {
        "scope": row.scope,
        "granted": bool(row.granted),
        "retention_hours": row.retention_hours,
        "updated_at_ms": row.updated_at_ms,
    }


@router.delete("/data/purge")
def purge_demo_data(run_id: Optional[str] = None, db: Session = Depends(get_db)) -> dict:
    if run_id:
        db.query(V1Observation).filter(V1Observation.run_id == run_id).delete()
        db.query(V1Event).filter(V1Event.run_id == run_id).delete()
        db.query(V1Advisory).filter(V1Advisory.run_id == run_id).delete()
        db.query(V1Passport).filter(V1Passport.run_id == run_id).delete()
    else:
        db.query(V1PassportEvidence).delete()
        db.query(V1Passport).delete()
        db.query(V1Advisory).delete()
        db.query(V1Event).delete()
        db.query(V1Observation).delete()
        db.query(V1ScenarioRun).delete()
    db.commit()
    advisory_arbitrator.last_advisory_by_scope.clear()
    return {"purged": True, "run_id": run_id or "ALL"}


# --- Idempotent Observation Ingestion & DriveSense ---


@router.post("/observations/batch", response_model=ObservationBatchResponse)
async def ingest_observations_batch(
    batch: ObservationBatchRequest, db: Session = Depends(get_db)
) -> ObservationBatchResponse:
    if len(batch.observations) > int(TRANSPORT_CONFIG["max_observations_per_batch"]):
        raise HTTPException(
            status_code=422,
            detail=_make_error("BATCH_TOO_LARGE", "Exceeds max 100 observations per batch"),
        )

    accepted_ids: List[str] = []
    duplicate_ids: List[str] = []
    rejected: List[Dict[str, str]] = []
    generated_event_ids: List[str] = []
    updated_passport_ids: List[str] = []

    now_ms = _now_ms()

    for obs in batch.observations:
        existing = (
            db.query(V1Observation)
            .filter(V1Observation.observation_id == obs.observation_id)
            .first()
        )
        if existing is not None:
            duplicate_ids.append(obs.observation_id)
            continue

        # Reject transient observations already past category TTL when clock is wall-aligned
        cat = str(obs.payload.get("category", "POSSIBLE_SUDDEN_BRAKING_ZONE"))
        ttl_ms = roadmemory_engine.ttl_for_category(cat) * 1000
        if (
            obs.source_mode == "CONTROLLED_LIVE"
            and (now_ms - obs.observed_at_utc_ms) > ttl_ms
        ):
            rejected.append({"observation_id": obs.observation_id, "reason": "PAST_TTL"})
            continue

        db.add(
            V1Observation(
                observation_id=obs.observation_id,
                source_id=obs.source_id,
                trip_id=obs.trip_id,
                run_id=obs.provenance.run_id,
                source_mode=obs.source_mode,
                source_kind=obs.source_kind,
                observed_at_utc_ms=obs.observed_at_utc_ms,
                received_at_utc_ms=obs.received_at_utc_ms,
                sequence=obs.sequence,
                coordinate_frame=obs.coordinate_frame,
                quality_json=obs.quality.model_dump_json(),
                payload_json=json.dumps(obs.payload),
                provenance_json=obs.provenance.model_dump_json(),
            )
        )
        db.flush()
        accepted_ids.append(obs.observation_id)

        # Update ARISE source freshness
        src_key = (
            "imu"
            if obs.source_kind == "IMU"
            else "gps"
            if obs.source_kind == "GPS"
            else "camera"
            if obs.source_kind in ("CAMERA", "TRACK")
            else "network"
        )
        arise_engine.update_source(
            src_key,
            present=True,
            mount_valid=obs.quality.mount_valid,
            calibration_valid=obs.quality.calibration_valid,
            accuracy_m=obs.quality.accuracy_m,
            timestamp_ms=obs.observed_at_utc_ms,
        )
        if arise_engine.sources["network"]["present"]:
            arise_engine.touch_source("network", now_ms=obs.observed_at_utc_ms)

        # If observation carries a motion/hazard candidate report, create Event + RoadMemory Passport
        if obs.source_kind in ("REPORT", "IMU", "PEER") and "lat" in obs.payload and "lon" in obs.payload:
            ev_id = f"ev-{obs.observation_id[:12]}"
            db.add(
                V1Event(
                    event_id=ev_id,
                    module="DriveSense" if obs.source_kind == "IMU" else "RoadMemory",
                    category=cat,
                    severity="warning",
                    source_mode=obs.source_mode,
                    run_id=obs.provenance.run_id,
                    trip_id=obs.trip_id,
                    observed_at_ms=obs.observed_at_utc_ms,
                    expires_at_ms=obs.observed_at_utc_ms + ttl_ms,
                    summary=str(obs.payload.get("summary", f"{cat} observation")),
                    evidence_json=json.dumps(obs.payload),
                    reason_codes_json=json.dumps(["OBSERVATION_ACCEPTED"]),
                    policy_version=POLICY_VERSION,
                )
            )
            generated_event_ids.append(ev_id)

            passport, _ = roadmemory_engine.ingest_observation(
                db,
                evidence_id=obs.observation_id,
                category=cat,
                lat=float(obs.payload["lat"]),
                lon=float(obs.payload["lon"]),
                heading_deg=float(obs.payload.get("heading_deg", 0.0)),
                accuracy_m=float(obs.quality.accuracy_m or 6.0),
                source_group=obs.provenance.source_group or obs.source_id,
                source_mode=obs.source_mode,
                observed_at_ms=obs.observed_at_utc_ms,
                source_quality=float(obs.payload.get("source_quality", 0.85)),
                segment_id=obs.payload.get("segment_id"),
                run_id=obs.provenance.run_id,
                disputed=bool(obs.payload.get("disputed", False)),
            )
            if passport:
                updated_passport_ids.append(passport.passport_id)

    db.commit()
    await _broadcast_v2(
        "OBSERVATION_BATCH",
        {"accepted": accepted_ids, "passports": updated_passport_ids},
    )
    return ObservationBatchResponse(
        accepted_ids=accepted_ids,
        duplicate_ids=duplicate_ids,
        rejected=rejected,
        generated_event_ids=generated_event_ids,
        updated_passport_ids=updated_passport_ids,
    )


@router.post("/drivesense/process")
async def process_drivesense_trace(
    req: DriveSenseProcessRequest, db: Session = Depends(get_db)
) -> dict:
    if not req.samples:
        raise HTTPException(
            status_code=422,
            detail=_make_error("EMPTY_TRACE", "At least one IMU sample is required"),
        )

    last_sample = req.samples[-1]
    arise_ts = _now_ms() if req.source_mode != "CONTROLLED_LIVE" else last_sample.timestamp_ms
    arise_engine.update_source(
        "imu",
        present=True,
        mount_valid=last_sample.mount_valid,
        calibration_valid=req.calibrated,
        timestamp_ms=arise_ts,
    )
    if last_sample.lat is not None and last_sample.lon is not None:
        arise_engine.update_source(
            "gps",
            present=True,
            accuracy_m=last_sample.accuracy_m or 6.0,
            timestamp_ms=arise_ts,
        )

    events, series = drivesense_processor.process_trace(
        req.samples, calibrated=req.calibrated, reset_cooldown=True
    )

    created_passports: List[dict] = []
    for ev in events:
        existing_ev = db.query(V1Event).filter(V1Event.event_id == ev.event_id).first()
        if existing_ev is None:
            ttl_s = roadmemory_engine.ttl_for_category(ev.category)
            db.add(
                V1Event(
                    event_id=ev.event_id,
                    module="DriveSense",
                    category=ev.category,
                    severity="info" if ev.suppressed else "warning",
                    source_mode=req.source_mode,
                    run_id=req.run_id,
                    trip_id=req.trip_id,
                    observed_at_ms=ev.end_ms,
                    expires_at_ms=ev.end_ms + ttl_s * 1000,
                    summary=ev.cause_label,
                    evidence_json=ev.model_dump_json(),
                    reason_codes_json=json.dumps(ev.reason_codes),
                    policy_version=POLICY_VERSION,
                )
            )
            db.commit()

        if (
            req.feed_roadmemory
            and not ev.suppressed
            and ev.lat is not None
            and ev.lon is not None
        ):
            passport, _ = roadmemory_engine.ingest_observation(
                db,
                evidence_id=ev.event_id,
                category=ev.category,
                lat=ev.lat,
                lon=ev.lon,
                heading_deg=ev.heading_deg or 0.0,
                accuracy_m=ev.location_uncertainty_m or 6.0,
                source_group=req.source_group,
                source_mode=req.source_mode,
                observed_at_ms=ev.end_ms,
                run_id=req.run_id,
            )
            if passport:
                ev.passport_id = passport.passport_id
                created_passports.append(passport.model_dump())

    await _broadcast_v2(
        "DRIVESENSE_PROCESSED",
        {"events": [e.model_dump() for e in events], "passports": created_passports},
        run_id=req.run_id,
        source_mode=req.source_mode,
    )
    return {
        "source_id": req.source_id,
        "source_mode": req.source_mode,
        "run_id": req.run_id,
        "policy_version": POLICY_VERSION,
        "event_count": len([e for e in events if not e.suppressed]),
        "events": [e.model_dump() for e in events],
        "passports": created_passports,
        "series": series,
    }


# --- RoadMemory Passports, Segments & Connect Recipient Advisories ---


@router.get("/segments")
def get_segments() -> List[dict]:
    return SYNTHETIC_SEGMENTS


@router.get("/passports")
def list_passports(
    category: Optional[str] = None,
    status: Optional[str] = None,
    segment_id: Optional[str] = None,
    now_ms: Optional[int] = None,
    db: Session = Depends(get_db),
) -> List[dict]:
    ts = now_ms if now_ms is not None else _now_ms()
    query = db.query(V1Passport).order_by(desc(V1Passport.last_seen_ms))
    if category:
        query = query.filter(V1Passport.category == category)
    if segment_id:
        query = query.filter(V1Passport.segment_id == segment_id)
    rows = query.limit(100).all()

    out: List[dict] = []
    for p in rows:
        if ts >= p.expires_at_ms and p.status != "EXPIRED":
            p.status = "EXPIRED"
            db.add(p)
        if status and p.status != status:
            continue
        out.append(roadmemory_engine.to_schema(db, p).model_dump())
    db.commit()
    return out


@router.get("/passports/{passport_id}")
def get_passport_detail(passport_id: str, db: Session = Depends(get_db)) -> dict:
    row = db.query(V1Passport).filter(V1Passport.passport_id == passport_id).first()
    if row is None:
        raise HTTPException(status_code=404, detail=_make_error("PASSPORT_NOT_FOUND", "Risk Passport not found"))
    ev_rows = (
        db.query(V1PassportEvidence)
        .filter(V1PassportEvidence.passport_id == passport_id)
        .all()
    )
    return {
        "passport": roadmemory_engine.to_schema(db, row).model_dump(),
        "evidence_links": [
            {
                "evidence_id": e.evidence_id,
                "source_group": e.source_group,
                "weight": e.weight,
                "observed_at_ms": e.observed_at_ms,
            }
            for e in ev_rows
        ],
    }


@router.post("/recipients/{recipient_id}/position")
async def update_recipient_position(
    recipient_id: str,
    pos: RecipientPositionUpdate,
    db: Session = Depends(get_db),
) -> dict:
    ts = pos.observed_at_utc_ms or _now_ms()
    if arise_engine.sources["network"]["present"]:
        arise_engine.touch_source("network", now_ms=ts)
    RECIPIENT_POSITIONS[recipient_id] = {
        "recipient_id": recipient_id,
        "lat": pos.lat,
        "lon": pos.lon,
        "heading_deg": pos.heading_deg,
        "accuracy_m": pos.accuracy_m,
        "segment_id": pos.segment_id,
        "observed_at_utc_ms": ts,
        "run_id": pos.run_id,
    }
    rel = roadmemory_engine.evaluate_recipient_relevance(
        db,
        recipient_id=recipient_id,
        lat=pos.lat,
        lon=pos.lon,
        heading_deg=pos.heading_deg,
        accuracy_m=pos.accuracy_m,
        now_ms=ts,
        segment_id=pos.segment_id,
        run_id=pos.run_id,
    )
    return rel


@router.get("/advisories")
def get_advisories(
    recipient_id: str = Query(default="recipient-B"),
    now_ms: Optional[int] = None,
    network_connected: Optional[bool] = None,
    db: Session = Depends(get_db),
) -> dict:
    ts = now_ms if now_ms is not None else _now_ms()
    cap = arise_engine.evaluate(now_ms=ts)
    net_tile = next((s for s in cap["sources"] if s.source_kind == "PEER"), None)
    net_ok = (
        network_connected
        if network_connected is not None
        else (net_tile is not None and net_tile.status == "VALID")
    )

    pos = RECIPIENT_POSITIONS.get(
        recipient_id,
        {
            "recipient_id": recipient_id,
            "lat": 18.5214,
            "lon": 73.8560,
            "heading_deg": 0.0,
            "accuracy_m": 6.0,
        },
    )

    relevance = roadmemory_engine.evaluate_recipient_relevance(
        db,
        recipient_id=recipient_id,
        lat=float(pos["lat"]),
        lon=float(pos["lon"]),
        heading_deg=float(pos["heading_deg"]),
        accuracy_m=float(pos.get("accuracy_m", 6.0)),
        now_ms=ts,
        segment_id=pos.get("segment_id"),
        run_id=pos.get("run_id"),
    )

    candidates: List[Advisory] = []
    for d in relevance["delivered"]:
        candidates.append(
            Advisory(
                advisory_id=f"adv-{d['passport_id']}-{recipient_id}",
                event_id=d["passport_id"],
                recipient_scope=recipient_id,
                state="CAUTION",
                severity="caution",
                message=d["message"],
                issued_at_ms=ts,
                expires_at_ms=int(d["expires_at_ms"]),
                source_mode=d["source_mode"],
                evidence_kind="ROADMEMORY_PASSPORT",
                evidence_ids=[d["passport_id"]],
                reason_codes=[d["status"], "DIRECTION_MATCHED"],
                policy_version=POLICY_VERSION,
            )
        )

    primary = advisory_arbitrator.arbitrate(
        db,
        recipient_scope=recipient_id,
        candidates=candidates,
        network_connected=net_ok,
        now_ms=ts,
    )

    return {
        "recipient_id": recipient_id,
        "network_connected": net_ok,
        "evaluated_at_ms": ts,
        "primary_advisory": primary.model_dump(),
        "delivered": relevance["delivered"],
        "suppressed": relevance["suppressed"],
        "cache_state": "FRESH" if net_ok else ("CACHED" if relevance["delivered"] else "EXPIRED"),
    }


# --- Events & Evidence Inspector ---


@router.get("/events")
def list_events(
    module: Optional[str] = None,
    source_mode: Optional[str] = None,
    severity: Optional[str] = None,
    db: Session = Depends(get_db),
) -> List[dict]:
    query = db.query(V1Event).order_by(desc(V1Event.observed_at_ms))
    if module:
        query = query.filter(V1Event.module == module)
    if source_mode:
        query = query.filter(V1Event.source_mode == source_mode)
    if severity:
        query = query.filter(V1Event.severity == severity)
    rows = query.limit(100).all()
    now_ms = _now_ms()
    return [
        {
            "event_id": r.event_id,
            "module": r.module,
            "category": r.category,
            "severity": r.severity,
            "source_mode": r.source_mode,
            "run_id": r.run_id,
            "observed_at_ms": r.observed_at_ms,
            "expires_at_ms": r.expires_at_ms,
            "expired": bool(r.expires_at_ms and now_ms >= r.expires_at_ms),
            "summary": r.summary,
            "reason_codes": json.loads(r.reason_codes_json or "[]"),
            "policy_version": r.policy_version,
        }
        for r in rows
    ]


@router.get("/events/{event_id}")
def get_event_detail(event_id: str, db: Session = Depends(get_db)) -> dict:
    row = db.query(V1Event).filter(V1Event.event_id == event_id).first()
    if row is None:
        raise HTTPException(status_code=404, detail=_make_error("EVENT_NOT_FOUND", "Event not found"))
    return {
        "event_id": row.event_id,
        "module": row.module,
        "category": row.category,
        "severity": row.severity,
        "source_mode": row.source_mode,
        "run_id": row.run_id,
        "trip_id": row.trip_id,
        "observed_at_ms": row.observed_at_ms,
        "expires_at_ms": row.expires_at_ms,
        "summary": row.summary,
        "evidence": json.loads(row.evidence_json or "{}"),
        "reason_codes": json.loads(row.reason_codes_json or "[]"),
        "policy_version": row.policy_version,
    }


# --- VACIE & Calibration ---


class CalibrationRequest(BaseModel):
    source_id: str = "vision-cam-01"
    source_kind: str = "CAMERA"
    image_points: List[List[float]]
    site_points: List[List[float]]
    holdout_image_points: Optional[List[List[float]]] = None
    holdout_site_points: Optional[List[List[float]]] = None


@router.post("/calibrations")
def setup_calibration(payload: CalibrationRequest, db: Session = Depends(get_db)) -> dict:
    img_pts = [(p[0], p[1]) for p in payload.image_points]
    site_pts = [(p[0], p[1]) for p in payload.site_points]
    h_img = [(p[0], p[1]) for p in payload.holdout_image_points] if payload.holdout_image_points else None
    h_site = [(p[0], p[1]) for p in payload.holdout_site_points] if payload.holdout_site_points else None

    res = validate_planar_homography(img_pts, site_pts, h_img, h_site)
    now_ms = _now_ms()
    cid = f"cal-{uuid.uuid4().hex[:8]}"
    db.add(
        V1Calibration(
            calibration_id=cid,
            source_id=payload.source_id,
            source_kind=payload.source_kind,
            valid=bool(res["valid"]),
            holdout_error_m=res.get("holdout_error_m"),
            config_json=json.dumps(res),
            updated_at_ms=now_ms,
        )
    )
    db.commit()
    arise_engine.update_source(
        "camera",
        present=True,
        calibration_valid=bool(res["valid"]),
        timestamp_ms=now_ms,
    )
    return {"calibration_id": cid, **res}


class VacieEvaluateRequest(BaseModel):
    now_ms: Optional[int] = None
    calibration_valid: bool = True
    actors: List[dict]
    occluders: Optional[List[dict]] = None
    policy_mode: str = "VACIE"
    source_mode: SourceMode = "SIMULATION"
    run_id: Optional[str] = None


@router.post("/vacie/evaluate")
def evaluate_vacie(payload: VacieEvaluateRequest, db: Session = Depends(get_db)) -> dict:
    ts = payload.now_ms if payload.now_ms is not None else _now_ms()
    res = vacie_engine.evaluate(
        now_ms=ts,
        calibration_valid=payload.calibration_valid,
        actors=payload.actors,
        occluders=payload.occluders,
        policy_mode=payload.policy_mode,
    )
    prim = res.get("primary_candidate")
    if prim and prim.get("qualified"):
        ev_id = f"ev-vacie-{ts}"
        if db.query(V1Event).filter(V1Event.event_id == ev_id).first() is None:
            db.add(
                V1Event(
                    event_id=ev_id,
                    module="VACIE",
                    category="SPATIAL_CONFLICT",
                    severity="critical" if prim["severity"] == "urgent" else "warning",
                    source_mode=payload.source_mode,
                    run_id=payload.run_id,
                    observed_at_ms=ts,
                    expires_at_ms=ts + 8000,
                    summary=prim["reason"],
                    evidence_json=json.dumps(prim),
                    reason_codes_json=json.dumps(res["reason_codes"]),
                    policy_version=POLICY_VERSION,
                )
            )
            db.commit()
    return {
        "evaluated_at_ms": ts,
        "source_mode": payload.source_mode,
        "policy_version": POLICY_VERSION,
        **res,
    }


# --- Scenario Lab ---


@router.get("/scenarios")
def list_scenarios() -> List[dict]:
    return SCENARIO_CATALOG


class StartRunRequest(BaseModel):
    fixture_id: str
    seed: Optional[int] = None
    playback_rate: float = Field(default=1.0, ge=0.25, le=4.0)
    params: Optional[dict] = None


@router.post("/runs")
def start_scenario_run(payload: StartRunRequest, db: Session = Depends(get_db)) -> dict:
    try:
        run = scenario_lab.start_run(
            fixture_id=payload.fixture_id,
            seed=payload.seed,
            playback_rate=payload.playback_rate,
            params=payload.params,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=_make_error("FIXTURE_NOT_FOUND", str(exc)))

    db.add(
        V1ScenarioRun(
            run_id=run.run_id,
            fixture_id=run.fixture["fixture_id"],
            fixture_version=run.fixture["fixture_version"],
            seed=run.seed,
            status=run.status,
            sim_time_ms=run.sim_time_ms,
            config_json=json.dumps(run.params),
            result_json=json.dumps(run.current_snapshot.get("decision", {})),
            created_at_ms=_now_ms(),
        )
    )
    db.commit()
    return run.current_snapshot


class ControlRunRequest(BaseModel):
    action: str  # pause, resume, reset, stop, step, tick
    params: Optional[dict] = None


@router.get("/runs/{run_id}")
def get_scenario_run(run_id: str) -> dict:
    if run_id not in scenario_lab.runs:
        raise HTTPException(status_code=404, detail=_make_error("RUN_NOT_FOUND", "Scenario run not found"))
    return scenario_lab.runs[run_id].current_snapshot


@router.post("/runs/{run_id}/control")
def control_scenario_run(
    run_id: str, payload: ControlRunRequest, db: Session = Depends(get_db)
) -> dict:
    try:
        snap = scenario_lab.control_run(run_id, payload.action, params=payload.params)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=_make_error("RUN_NOT_FOUND", str(exc)))

    row = db.query(V1ScenarioRun).filter(V1ScenarioRun.run_id == run_id).first()
    if row:
        row.status = snap["status"]
        row.sim_time_ms = snap["sim_time_ms"]
        row.result_json = json.dumps(snap.get("decision", {}))
        db.commit()
    return snap


# --- Benchmarks ---


class RunBenchmarkRequest(BaseModel):
    family: str  # VACIE, DriveSense, RoadMemory, ARISE
    baseline: str = "PRIMARY"
    seed_start: int = 1000
    case_limit: Optional[int] = Field(default=None, ge=1, le=200)


@router.get("/benchmarks")
def list_benchmarks() -> List[dict]:
    return list(benchmark_runner.jobs.values())


@router.post("/benchmarks")
def start_benchmark(payload: RunBenchmarkRequest, db: Session = Depends(get_db)) -> dict:
    job = benchmark_runner.run_benchmark(
        family=payload.family,
        baseline=payload.baseline,
        seed_start=payload.seed_start,
        case_limit=payload.case_limit,
    )
    db.add(
        V1BenchmarkRun(
            benchmark_id=job["benchmark_id"],
            family=job["family"],
            fixture_version=job["fixture_version"],
            seed_range=job["seed_range"],
            policy_hash=job["policy_hash"],
            status=job["status"],
            source_mode=job["source_mode"],
            result_json=json.dumps(job),
            created_at_ms=job["created_at_ms"],
            completed_at_ms=job.get("completed_at_ms"),
        )
    )
    db.commit()
    return job


@router.get("/benchmarks/{benchmark_id}")
def get_benchmark(benchmark_id: str) -> dict:
    job = benchmark_runner.jobs.get(benchmark_id)
    if not job:
        raise HTTPException(status_code=404, detail=_make_error("BENCHMARK_NOT_FOUND", "Benchmark job not found"))
    return job


@router.post("/benchmarks/{benchmark_id}/cancel")
def cancel_benchmark(benchmark_id: str) -> dict:
    job = benchmark_runner.cancel_job(benchmark_id)
    if not job:
        raise HTTPException(status_code=404, detail=_make_error("BENCHMARK_NOT_FOUND", "Benchmark job not found"))
    return job


# --- Reports Export (CSV / JSON) ---


@router.get("/reports/{item_id}/export")
def export_report(
    item_id: str,
    format: str = Query(default="json"),
    db: Session = Depends(get_db),
) -> Response:
    payload: Optional[dict] = None
    if item_id in benchmark_runner.jobs:
        payload = benchmark_runner.jobs[item_id]
    elif item_id in scenario_lab.runs:
        payload = scenario_lab.runs[item_id].current_snapshot
    elif item_id == "latest-summary":
        payload = {
            "exported_at_ms": _now_ms(),
            "policy_version": POLICY_VERSION,
            "events_count": db.query(V1Event).count(),
            "passports_count": db.query(V1Passport).count(),
            "benchmarks": list(benchmark_runner.jobs.values()),
        }

    if payload is None:
        raise HTTPException(status_code=404, detail=_make_error("REPORT_NOT_FOUND", f"No report for {item_id}"))

    if format.lower() == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        if "baselines" in payload:
            writer.writerow(["policy", "tp", "fp", "fn", "precision", "recall", "f1"])
            for b in payload["baselines"]:
                writer.writerow([b["policy"], b["tp"], b["fp"], b["fn"], b["precision"], b["recall"], b["f1"]])
        elif "timeline" in payload:
            writer.writerow(["sim_time_ms", "advisory_state", "reason_codes", "source_mode", "policy_version"])
            for row in payload["timeline"]:
                writer.writerow([row["sim_time_ms"], row["advisory_state"], "|".join(row["reason_codes"]), row["source_mode"], row["policy_version"]])
        else:
            writer.writerow(["key", "value"])
            for k, v in payload.items():
                writer.writerow([k, json.dumps(v) if isinstance(v, (dict, list)) else v])
        return Response(
            content=buf.getvalue(),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="anvay-{item_id}.csv"'},
        )

    return Response(
        content=json.dumps(payload, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="anvay-{item_id}.json"'},
    )


# --- WebSocket v2 Endpoints ---


@ws_v2_router.websocket("/ws/v2/state")
async def ws_v2_state(
    websocket: WebSocket,
    session_id: str = Query(default="default"),
    token: Optional[str] = Query(default=None),
) -> None:
    if token == "invalid":
        await websocket.close(code=4403)
        return
    await websocket.accept()
    WS_STATE_CLIENTS.add(websocket)
    try:
        cap = arise_engine.evaluate()
        await websocket.send_json(
            {
                "type": "SNAPSHOT",
                "schema_version": SCHEMA_VERSION,
                "sequence": advisory_arbitrator.next_seq(),
                "run_id": session_id,
                "source_mode": "SIMULATION",
                "issued_at_ms": _now_ms(),
                "payload": {
                    "capabilities": [c.model_dump() for c in cap["capabilities"]],
                    "sources": [s.model_dump() for s in cap["sources"]],
                },
            }
        )
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_json(
                    {
                        "type": "HEARTBEAT",
                        "schema_version": SCHEMA_VERSION,
                        "sequence": advisory_arbitrator.next_seq(),
                        "run_id": session_id,
                        "source_mode": "SIMULATION",
                        "issued_at_ms": _now_ms(),
                        "payload": {"alive": True},
                    }
                )
    except WebSocketDisconnect:
        WS_STATE_CLIENTS.discard(websocket)


@ws_v2_router.websocket("/ws/v2/advisories")
async def ws_v2_advisories(
    websocket: WebSocket,
    recipient_id: str = Query(default="recipient-B"),
) -> None:
    await websocket.accept()
    WS_ADVISORY_CLIENTS.setdefault(recipient_id, set()).add(websocket)
    db = SessionLocal()
    try:
        snap = get_advisories(recipient_id=recipient_id, db=db)
        await websocket.send_json(
            {
                "type": "ADVISORY_SNAPSHOT",
                "schema_version": SCHEMA_VERSION,
                "sequence": advisory_arbitrator.next_seq(),
                "run_id": None,
                "source_mode": snap["primary_advisory"]["source_mode"],
                "issued_at_ms": _now_ms(),
                "payload": snap,
            }
        )
        while True:
            _ = await websocket.receive_text()
            latest = get_advisories(recipient_id=recipient_id, db=db)
            await websocket.send_json(
                {
                    "type": "ADVISORY_DELTA",
                    "schema_version": SCHEMA_VERSION,
                    "sequence": advisory_arbitrator.next_seq(),
                    "run_id": None,
                    "source_mode": latest["primary_advisory"]["source_mode"],
                    "issued_at_ms": _now_ms(),
                    "payload": latest,
                }
            )
    except WebSocketDisconnect:
        WS_ADVISORY_CLIENTS.get(recipient_id, set()).discard(websocket)
    finally:
        db.close()
