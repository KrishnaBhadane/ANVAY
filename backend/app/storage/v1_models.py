from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)

from database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class V1Trip(Base):
    __tablename__ = "v1_trips"

    trip_id = Column(String(64), primary_key=True)
    run_id = Column(String(64), nullable=True, index=True)
    source_mode = Column(String(24), nullable=False, default="SIMULATION")
    origin_label = Column(String(200), nullable=True)
    destination_label = Column(String(200), nullable=True)
    status = Column(String(24), nullable=False, default="ACTIVE")
    started_at_ms = Column(Integer, nullable=False)
    ended_at_ms = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class V1Consent(Base):
    __tablename__ = "v1_consents"

    id = Column(Integer, primary_key=True, autoincrement=True)
    scope = Column(String(64), unique=True, nullable=False)  # motion, location, camera, retention
    granted = Column(Boolean, nullable=False, default=False)
    retention_hours = Column(Integer, nullable=False, default=24)
    updated_at_ms = Column(Integer, nullable=False)


class V1Calibration(Base):
    __tablename__ = "v1_calibrations"

    calibration_id = Column(String(64), primary_key=True)
    source_id = Column(String(64), nullable=False, index=True)
    source_kind = Column(String(24), nullable=False)
    valid = Column(Boolean, nullable=False, default=False)
    holdout_error_m = Column(Float, nullable=True)
    config_json = Column(Text, nullable=False)
    updated_at_ms = Column(Integer, nullable=False)


class V1Observation(Base):
    __tablename__ = "v1_observations"

    observation_id = Column(String(64), primary_key=True)
    source_id = Column(String(64), nullable=False, index=True)
    trip_id = Column(String(64), ForeignKey("v1_trips.trip_id"), nullable=True)
    run_id = Column(String(64), nullable=True, index=True)
    source_mode = Column(String(24), nullable=False)
    source_kind = Column(String(24), nullable=False)
    observed_at_utc_ms = Column(Integer, nullable=False)
    received_at_utc_ms = Column(Integer, nullable=False)
    sequence = Column(Integer, nullable=False, default=0)
    coordinate_frame = Column(String(24), nullable=False)
    quality_json = Column(Text, nullable=False)
    payload_json = Column(Text, nullable=False)
    provenance_json = Column(Text, nullable=False)


class V1Passport(Base):
    __tablename__ = "v1_passports"

    passport_id = Column(String(64), primary_key=True)
    category = Column(String(64), nullable=False)
    segment_id = Column(String(64), nullable=False)
    direction = Column(Float, nullable=False)
    lat = Column(Float, nullable=False)
    lon = Column(Float, nullable=False)
    accuracy_m = Column(Float, nullable=False)
    source_mode = Column(String(24), nullable=False)
    independent_source_count = Column(Integer, nullable=False, default=1)
    confidence_rank = Column(Float, nullable=False, default=0.0)
    severity = Column(String(20), nullable=False, default="warning")
    status = Column(String(24), nullable=False, default="CANDIDATE")
    first_seen_ms = Column(Integer, nullable=False)
    last_seen_ms = Column(Integer, nullable=False)
    expires_at_ms = Column(Integer, nullable=False)
    reason_codes_json = Column(Text, nullable=False, default="[]")
    revision = Column(Integer, nullable=False, default=1)
    policy_version = Column(String(40), nullable=False)
    run_id = Column(String(64), nullable=True)
    disputed = Column(Boolean, nullable=False, default=False)

    __table_args__ = (
        Index("ix_v1_passports_segment_expiry", "segment_id", "expires_at_ms"),
    )


class V1PassportEvidence(Base):
    __tablename__ = "v1_passport_evidence"

    id = Column(Integer, primary_key=True, autoincrement=True)
    passport_id = Column(
        String(64), ForeignKey("v1_passports.passport_id", ondelete="CASCADE"), nullable=False
    )
    evidence_id = Column(String(64), nullable=False)
    source_group = Column(String(64), nullable=False)
    weight = Column(Float, nullable=False, default=0.5)
    observed_at_ms = Column(Integer, nullable=False)

    __table_args__ = (
        UniqueConstraint("passport_id", "evidence_id", name="uq_passport_evidence"),
    )


class V1Event(Base):
    __tablename__ = "v1_events"

    event_id = Column(String(64), primary_key=True)
    module = Column(String(32), nullable=False, index=True)
    category = Column(String(64), nullable=False)
    severity = Column(String(20), nullable=False)
    source_mode = Column(String(24), nullable=False)
    run_id = Column(String(64), nullable=True)
    trip_id = Column(String(64), nullable=True)
    observed_at_ms = Column(Integer, nullable=False)
    expires_at_ms = Column(Integer, nullable=True)
    summary = Column(String(300), nullable=False)
    evidence_json = Column(Text, nullable=False, default="{}")
    reason_codes_json = Column(Text, nullable=False, default="[]")
    policy_version = Column(String(40), nullable=False)

    __table_args__ = (Index("ix_v1_events_run_time", "run_id", "observed_at_ms"),)


class V1Advisory(Base):
    __tablename__ = "v1_advisories"

    advisory_id = Column(String(64), primary_key=True)
    event_id = Column(String(64), nullable=False)
    recipient_scope = Column(String(64), nullable=False, index=True)
    state = Column(String(32), nullable=False)
    severity = Column(String(20), nullable=False)
    message = Column(String(300), nullable=False)
    issued_at_ms = Column(Integer, nullable=False)
    expires_at_ms = Column(Integer, nullable=False)
    source_mode = Column(String(24), nullable=False)
    evidence_kind = Column(String(48), nullable=False)
    evidence_ids_json = Column(Text, nullable=False, default="[]")
    reason_codes_json = Column(Text, nullable=False, default="[]")
    revision = Column(Integer, nullable=False, default=1)
    policy_version = Column(String(40), nullable=False)
    run_id = Column(String(64), nullable=True)


class V1ScenarioRun(Base):
    __tablename__ = "v1_scenario_runs"

    run_id = Column(String(64), primary_key=True)
    fixture_id = Column(String(64), nullable=False)
    fixture_version = Column(String(24), nullable=False)
    seed = Column(Integer, nullable=False)
    status = Column(String(24), nullable=False, default="RUNNING")
    sim_time_ms = Column(Integer, nullable=False, default=0)
    config_json = Column(Text, nullable=False)
    result_json = Column(Text, nullable=False, default="{}")
    created_at_ms = Column(Integer, nullable=False)


class V1BenchmarkRun(Base):
    __tablename__ = "v1_benchmarks"

    benchmark_id = Column(String(64), primary_key=True)
    family = Column(String(32), nullable=False)
    fixture_version = Column(String(24), nullable=False)
    seed_range = Column(String(32), nullable=False)
    policy_hash = Column(String(32), nullable=False)
    status = Column(String(24), nullable=False, default="RUNNING")  # NOT_RUN, RUNNING, COMPLETED, CANCELLED, FAILED
    source_mode = Column(String(24), nullable=False, default="SIMULATION")
    result_json = Column(Text, nullable=False, default="{}")
    created_at_ms = Column(Integer, nullable=False)
    completed_at_ms = Column(Integer, nullable=True)
