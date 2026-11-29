from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, Float, Integer, String

from database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Vehicle(Base):
    """Tracked road users and ego vehicle telemetry."""

    __tablename__ = "vehicles"

    id = Column(Integer, primary_key=True, index=True)
    vehicle_code = Column(String(40), unique=True, nullable=False, index=True)
    vehicle_type = Column(String(32), nullable=False)
    lane_id = Column(String(24), nullable=False)
    speed_kmh = Column(Float, nullable=False, default=0.0)
    position_x = Column(Float, nullable=False, default=0.0)
    position_y = Column(Float, nullable=False, default=0.0)
    visibility_factor = Column(Float, nullable=False, default=1.0)
    status = Column(String(32), nullable=False, default="active")
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class TrafficEvent(Base):
    """Traffic density, speed, and signal timing observations."""

    __tablename__ = "traffic_events"

    id = Column(Integer, primary_key=True, index=True)
    corridor_name = Column(String(80), nullable=False)
    density_pct = Column(Integer, nullable=False)
    avg_speed_kmh = Column(Integer, nullable=False)
    congestion_level = Column(String(24), nullable=False)
    recommended_signal = Column(String(120), nullable=False)
    source = Column(String(40), nullable=False, default="Simulation")
    created_at = Column(DateTime(timezone=True), default=utc_now, index=True)


class DriverAlert(Base):
    """In-cabin driver monitoring alerts (drowsiness, distraction, harsh braking)."""

    __tablename__ = "driver_alerts"

    id = Column(Integer, primary_key=True, index=True)
    driver_id = Column(String(40), nullable=False, default="DRV-01")
    alert_type = Column(String(40), nullable=False)
    eye_closure_sec = Column(Float, nullable=False, default=0.0)
    severity = Column(String(20), nullable=False, default="info")
    message = Column(String(255), nullable=False)
    source = Column(String(40), nullable=False, default="Simulation")
    acknowledged = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, index=True)


class LaneViolation(Base):
    """Lane departure and unsafe lane-change events."""

    __tablename__ = "lane_violations"

    id = Column(Integer, primary_key=True, index=True)
    vehicle_code = Column(String(40), nullable=False)
    violation_type = Column(String(48), nullable=False)
    lane_from = Column(String(24), nullable=False)
    lane_to = Column(String(24), nullable=False)
    confidence = Column(Float, nullable=False, default=0.9)
    severity = Column(String(20), nullable=False, default="warning")
    source = Column(String(40), nullable=False, default="Simulation")
    created_at = Column(DateTime(timezone=True), default=utc_now, index=True)


class SafetyWarning(Base):
    """Unified safety intelligence warnings & V2V hazard broadcasts."""

    __tablename__ = "safety_warnings"

    id = Column(Integer, primary_key=True, index=True)
    module = Column(String(32), nullable=False)
    severity = Column(String(20), nullable=False)
    title = Column(String(160), nullable=False)
    description = Column(String(500), nullable=False)
    risk_score = Column(Integer, nullable=False, default=0)
    visibility_score = Column(Integer, nullable=False, default=100)
    ttc_seconds = Column(Float, nullable=True)
    v2v_broadcast = Column(Boolean, nullable=False, default=False)
    source = Column(String(40), nullable=False, default="SQLite Engine")
    acknowledged = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, index=True)
