import time
from typing import Dict, List, Optional

from app.domain.contracts import (
    CapabilityItem,
    CapabilityLevel,
    CapabilityTransition,
    SourceKind,
    SourceStatusTile,
)


class AriseCapabilityEngine:
    """
    ARISE deterministic capability & source-loss gate.
    Evaluates IMU, GPS, Camera/Tracks, and Connect/Network coexisting families
    and records explicit transitions and machine-readable reason codes.
    """

    def __init__(self) -> None:
        now_ms = int(time.time() * 1000)
        self.sources: Dict[str, dict] = {
            "imu": {
                "source_id": "lite-imu-01",
                "source_kind": "IMU",
                "label": "Phone / Vehicle IMU",
                "present": True,
                "consent": True,
                "mount_valid": True,
                "calibration_valid": True,
                "last_seen_ms": now_ms,
                "max_fresh_ms": 1500,
                "coverage": 1.0,
                "accuracy_m": None,
                "simulated": True,
            },
            "gps": {
                "source_id": "lite-gps-01",
                "source_kind": "GPS",
                "label": "GPS Positioning",
                "present": True,
                "consent": True,
                "mount_valid": True,
                "calibration_valid": True,
                "last_seen_ms": now_ms,
                "max_fresh_ms": 5000,
                "coverage": 1.0,
                "accuracy_m": 6.0,
                "simulated": True,
            },
            "camera": {
                "source_id": "vision-cam-01",
                "source_kind": "CAMERA",
                "label": "Road Camera / Tracks",
                "present": False,
                "consent": True,
                "mount_valid": True,
                "calibration_valid": False,
                "last_seen_ms": 0,
                "max_fresh_ms": 500,
                "coverage": 0.0,
                "accuracy_m": None,
                "simulated": False,
            },
            "network": {
                "source_id": "connect-lan-01",
                "source_kind": "PEER",
                "label": "Cooperative Link",
                "present": True,
                "consent": True,
                "mount_valid": True,
                "calibration_valid": True,
                "last_seen_ms": now_ms,
                "max_fresh_ms": 15000,
                "coverage": 1.0,
                "accuracy_m": None,
                "simulated": True,
            },
        }
        self.cache_valid = True
        self.previous_statuses: Dict[str, CapabilityLevel] = {}
        self.transitions: List[CapabilityTransition] = []

    def update_source(
        self,
        key: str,
        *,
        present: Optional[bool] = None,
        consent: Optional[bool] = None,
        mount_valid: Optional[bool] = None,
        calibration_valid: Optional[bool] = None,
        accuracy_m: Optional[float] = None,
        coverage: Optional[float] = None,
        timestamp_ms: Optional[int] = None,
        simulated: Optional[bool] = None,
    ) -> None:
        if key not in self.sources:
            return
        src = self.sources[key]
        now_ms = timestamp_ms if timestamp_ms is not None else int(time.time() * 1000)
        if present is not None:
            src["present"] = present
        if consent is not None:
            src["consent"] = consent
        if mount_valid is not None:
            src["mount_valid"] = mount_valid
        if calibration_valid is not None:
            src["calibration_valid"] = calibration_valid
        if accuracy_m is not None:
            src["accuracy_m"] = accuracy_m
        if coverage is not None:
            src["coverage"] = coverage
        if simulated is not None:
            src["simulated"] = simulated
        if present is True or (present is None and src["present"]):
            src["last_seen_ms"] = now_ms

    def touch_source(self, key: str, now_ms: Optional[int] = None) -> None:
        if key in self.sources and self.sources[key]["present"]:
            self.sources[key]["last_seen_ms"] = (
                now_ms if now_ms is not None else int(time.time() * 1000)
            )

    def _source_health(self, key: str, now_ms: int) -> SourceStatusTile:
        src = self.sources[key]
        kind: SourceKind = src["source_kind"]
        if not src["consent"]:
            return SourceStatusTile(
                source_id=src["source_id"],
                source_kind=kind,
                label=src["label"],
                status="UNAVAILABLE",
                reason_code="CONSENT_REQUIRED",
                last_seen_ms=src["last_seen_ms"] or None,
            )
        if not src["present"] or src["last_seen_ms"] <= 0:
            code = (
                "NETWORK_LOST"
                if key == "network"
                else "CAMERA_MISSING"
                if key == "camera"
                else "GPS_MISSING"
                if key == "gps"
                else "IMU_MISSING"
            )
            return SourceStatusTile(
                source_id=src["source_id"],
                source_kind=kind,
                label=src["label"],
                status="DISCONNECTED" if key == "network" else "UNAVAILABLE",
                coverage=0.0,
                reason_code=code,
                last_seen_ms=src["last_seen_ms"] or None,
            )

        freshness_ms = max(0, now_ms - int(src["last_seen_ms"]))
        if freshness_ms > int(src["max_fresh_ms"]):
            code = (
                "NETWORK_LOST"
                if key == "network"
                else "CAMERA_STALE"
                if key == "camera"
                else "GPS_STALE"
                if key == "gps"
                else "IMU_STALE"
            )
            return SourceStatusTile(
                source_id=src["source_id"],
                source_kind=kind,
                label=src["label"],
                status="UNAVAILABLE",
                freshness_ms=freshness_ms,
                coverage=0.0,
                accuracy_m=src["accuracy_m"],
                reason_code=code,
                last_seen_ms=src["last_seen_ms"],
            )

        if not src["mount_valid"]:
            return SourceStatusTile(
                source_id=src["source_id"],
                source_kind=kind,
                label=src["label"],
                status="LIMITED",
                freshness_ms=freshness_ms,
                coverage=float(src["coverage"]),
                accuracy_m=src["accuracy_m"],
                reason_code="MOUNT_INVALID",
                last_seen_ms=src["last_seen_ms"],
            )

        if key == "gps" and src["accuracy_m"] is not None and src["accuracy_m"] > 20.0:
            return SourceStatusTile(
                source_id=src["source_id"],
                source_kind=kind,
                label=src["label"],
                status="LIMITED",
                freshness_ms=freshness_ms,
                coverage=float(src["coverage"]),
                accuracy_m=src["accuracy_m"],
                reason_code="GPS_APPROXIMATE",
                last_seen_ms=src["last_seen_ms"],
            )

        if key == "camera" and not src["calibration_valid"]:
            return SourceStatusTile(
                source_id=src["source_id"],
                source_kind=kind,
                label=src["label"],
                status="LIMITED",
                freshness_ms=freshness_ms,
                coverage=float(src["coverage"]),
                reason_code="CALIBRATION_INVALID",
                last_seen_ms=src["last_seen_ms"],
            )

        return SourceStatusTile(
            source_id=src["source_id"],
            source_kind=kind,
            label=src["label"],
            status="VALID",
            freshness_ms=freshness_ms,
            coverage=float(src["coverage"]),
            accuracy_m=src["accuracy_m"],
            last_seen_ms=src["last_seen_ms"],
        )

    def evaluate(self, now_ms: Optional[int] = None) -> dict:
        ts = now_ms if now_ms is not None else int(time.time() * 1000)
        tiles = {k: self._source_health(k, ts) for k in ("imu", "gps", "camera", "network")}

        capabilities: List[CapabilityItem] = []

        # 1. Motion events (DriveSense - Lite)
        imu_t = tiles["imu"]
        if imu_t.status == "VALID":
            m_status: CapabilityLevel = "AVAILABLE"
            m_reasons: List[str] = []
            m_avail = ["IMU"]
            m_miss: List[str] = []
        elif imu_t.status == "LIMITED":
            m_status = "LIMITED"
            m_reasons = [imu_t.reason_code or "MOUNT_INVALID"]
            m_avail = ["IMU (uncalibrated axis)"]
            m_miss = ["VALID_MOUNT"]
        else:
            m_status = "UNAVAILABLE"
            m_reasons = [imu_t.reason_code or "IMU_MISSING"]
            m_avail = []
            m_miss = ["IMU"]

        capabilities.append(
            CapabilityItem(
                capability_id="motion_events",
                name="DriveSense Motion Events",
                input_family="Lite",
                status=m_status,
                required_evidence=["Consented mounted IMU", "Monotonic timing"],
                available_inputs=m_avail,
                missing_inputs=m_miss,
                reason_codes=m_reasons,
                last_change_ms=ts,
                previous_status=self.previous_statuses.get("motion_events"),
                recovery_condition="Provide fresh consented mounted IMU stream",
            )
        )

        # 2. Directional cache (RoadMemory local cache - Lite)
        gps_t = tiles["gps"]
        if gps_t.status == "VALID" and self.cache_valid:
            dc_status: CapabilityLevel = "AVAILABLE"
            dc_reasons: List[str] = []
            dc_avail = ["GPS", "Local Risk Cache"]
            dc_miss: List[str] = []
        elif self.cache_valid and gps_t.status == "LIMITED":
            dc_status = "LIMITED"
            dc_reasons = [gps_t.reason_code or "GPS_APPROXIMATE"]
            dc_avail = ["Local Risk Cache"]
            dc_miss = ["PRECISE_GPS"]
        else:
            dc_status = "UNAVAILABLE"
            dc_reasons = [
                gps_t.reason_code or "NO_CACHE"
                if not self.cache_valid
                else (gps_t.reason_code or "GPS_MISSING")
            ]
            dc_avail = ["Local Risk Cache"] if self.cache_valid else []
            dc_miss = ["GPS"] if gps_t.status != "VALID" else ["CACHE"]

        capabilities.append(
            CapabilityItem(
                capability_id="directional_cache",
                name="Directional Risk Cache",
                input_family="Lite",
                status=dc_status,
                required_evidence=["Valid GPS position/heading", "Unexpired passport cache"],
                available_inputs=dc_avail,
                missing_inputs=dc_miss,
                reason_codes=dc_reasons,
                last_change_ms=ts,
                previous_status=self.previous_statuses.get("directional_cache"),
                recovery_condition="Restore GPS fix <= 20m accuracy",
            )
        )

        # 3. Cooperative exchange (Connect)
        net_t = tiles["network"]
        if net_t.status == "VALID" and gps_t.status in ("VALID", "LIMITED"):
            ex_status: CapabilityLevel = "AVAILABLE"
            ex_reasons: List[str] = []
            ex_avail = ["Cooperative Link", "Position"]
            ex_miss: List[str] = []
        else:
            ex_status = "UNAVAILABLE"
            ex_reasons = [
                net_t.reason_code or "NETWORK_LOST"
                if net_t.status != "VALID"
                else (gps_t.reason_code or "GPS_MISSING")
            ]
            ex_avail = ["Cooperative Link"] if net_t.status == "VALID" else []
            ex_miss = ["NETWORK"] if net_t.status != "VALID" else ["GPS"]

        capabilities.append(
            CapabilityItem(
                capability_id="cooperative_exchange",
                name="Cooperative Hazard Exchange",
                input_family="Connect",
                status=ex_status,
                required_evidence=["Authorized participant", "Network link", "Position"],
                available_inputs=ex_avail,
                missing_inputs=ex_miss,
                reason_codes=ex_reasons,
                last_change_ms=ts,
                previous_status=self.previous_statuses.get("cooperative_exchange"),
                recovery_condition="Restore active LAN/server connection and heartbeat",
            )
        )

        # 4. Visible detection (Vision)
        cam_t = tiles["camera"]
        if cam_t.status in ("VALID", "LIMITED"):
            vd_status: CapabilityLevel = "AVAILABLE"
            vd_reasons: List[str] = []
            vd_avail = ["Fresh Camera Frames"]
            vd_miss: List[str] = []
        else:
            vd_status = "UNAVAILABLE"
            vd_reasons = [cam_t.reason_code or "CAMERA_MISSING"]
            vd_avail = []
            vd_miss = ["CAMERA_FRAMES"]

        capabilities.append(
            CapabilityItem(
                capability_id="visible_detection",
                name="Visible Object Detection",
                input_family="Vision",
                status=vd_status,
                required_evidence=["Fresh camera frames <= 500ms", "Validated detector"],
                available_inputs=vd_avail,
                missing_inputs=vd_miss,
                reason_codes=vd_reasons,
                last_change_ms=ts,
                previous_status=self.previous_statuses.get("visible_detection"),
                recovery_condition="Provide fresh consented camera/video frames",
            )
        )

        # 5. Metric VACIE (Edge)
        if cam_t.status == "VALID":
            va_status: CapabilityLevel = "AVAILABLE"
            va_reasons: List[str] = []
            va_avail = ["Fresh Metric Tracks", "Planar Homography Calibration"]
            va_miss: List[str] = []
        else:
            va_status = "UNAVAILABLE"
            va_reasons = [cam_t.reason_code or "CALIBRATION_INVALID"]
            va_avail = ["Uncalibrated Frames"] if cam_t.status == "LIMITED" else []
            va_miss = (
                ["HOMOGRAPHY_CALIBRATION"]
                if cam_t.status == "LIMITED"
                else ["CALIBRATED_TRACKS"]
            )

        capabilities.append(
            CapabilityItem(
                capability_id="metric_vacie",
                name="Metric VACIE Conflict Engine",
                input_family="Edge",
                status=va_status,
                required_evidence=[
                    "Fresh tracks <= 500ms",
                    "Validated planar homography (>=4 points)",
                ],
                available_inputs=va_avail,
                missing_inputs=va_miss,
                reason_codes=va_reasons,
                last_change_ms=ts,
                previous_status=self.previous_statuses.get("metric_vacie"),
                recovery_condition="Provide >=4-point calibrated fresh metric tracks",
            )
        )

        # Record state transitions
        for cap in capabilities:
            prev = self.previous_statuses.get(cap.capability_id)
            if prev is not None and prev != cap.status:
                self.transitions.insert(
                    0,
                    CapabilityTransition(
                        capability_id=cap.capability_id,
                        previous_status=prev,
                        new_status=cap.status,
                        reason_codes=cap.reason_codes,
                        timestamp_ms=ts,
                    ),
                )
                self.transitions = self.transitions[:30]
            self.previous_statuses[cap.capability_id] = cap.status

        return {
            "evaluated_at_ms": ts,
            "sources": [tiles["imu"], tiles["gps"], tiles["camera"], tiles["network"]],
            "capabilities": capabilities,
            "transitions": self.transitions[:12],
        }


arise_engine = AriseCapabilityEngine()
