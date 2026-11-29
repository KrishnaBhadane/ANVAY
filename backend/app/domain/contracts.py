from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field

SourceMode = Literal["CONTROLLED_LIVE", "REPLAY", "HISTORICAL", "SIMULATION"]
SourceKind = Literal["IMU", "GPS", "CAMERA", "TRACK", "REPORT", "PEER"]
CoordinateFrame = Literal["DEVICE", "VEHICLE", "WGS84", "SITE_METRIC"]
CapabilityLevel = Literal["AVAILABLE", "LIMITED", "UNAVAILABLE"]
AdvisoryState = Literal[
    "MONITORING",
    "CAUTION",
    "URGENT_CONFLICT",
    "UNAVAILABLE",
    "CONNECTION_LOST",
]
PassportStatus = Literal[
    "CANDIDATE",
    "CORROBORATED",
    "DISPUTED",
    "EXPIRED",
    "RESOLVED",
]


class ObservationQuality(BaseModel):
    freshness_ms: int = Field(ge=0)
    accuracy_m: Optional[float] = Field(default=None, ge=0.0)
    mount_valid: Optional[bool] = None
    calibration_valid: Optional[bool] = None
    coverage: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    quality_flags: List[str] = Field(default_factory=list)


class ObservationProvenance(BaseModel):
    origin: str
    run_id: Optional[str] = None
    version: str = "1.0"
    source_group: Optional[str] = None


class ObservationEnvelope(BaseModel):
    schema_version: str = "2.0"
    observation_id: str
    source_id: str
    trip_id: Optional[str] = None
    source_mode: SourceMode
    source_kind: SourceKind
    observed_at_utc_ms: int
    received_at_utc_ms: int
    sequence: int = Field(ge=0)
    monotonic_ns: Optional[int] = None
    coordinate_frame: CoordinateFrame
    quality: ObservationQuality
    payload: Dict[str, Any]
    provenance: ObservationProvenance


class ObservationBatchRequest(BaseModel):
    observations: List[ObservationEnvelope] = Field(..., max_length=100)


class ObservationBatchResponse(BaseModel):
    accepted_ids: List[str]
    duplicate_ids: List[str]
    rejected: List[Dict[str, str]]
    generated_event_ids: List[str]
    updated_passport_ids: List[str]


class RiskPassport(BaseModel):
    passport_id: str
    category: str
    segment_id: str
    direction: float  # heading degrees [0, 360)
    lat: float
    lon: float
    accuracy_m: float
    source_mode: SourceMode
    evidence_ids: List[str]
    independent_source_count: int
    confidence_rank: float = Field(ge=0.0, le=1.0)
    severity: Literal["info", "warning", "critical"]
    status: PassportStatus
    first_seen_ms: int
    last_seen_ms: int
    expires_at_ms: int
    reason_codes: List[str] = Field(default_factory=list)
    revision: int = 1
    policy_version: str
    run_id: Optional[str] = None
    disputed: bool = False


class Advisory(BaseModel):
    advisory_id: str
    event_id: str
    recipient_scope: str
    state: AdvisoryState
    severity: Literal["neutral", "caution", "urgent"]
    message: str
    issued_at_ms: int
    expires_at_ms: int
    source_mode: SourceMode
    evidence_kind: str
    evidence_ids: List[str] = Field(default_factory=list)
    reason_codes: List[str] = Field(default_factory=list)
    revision: int = 1
    policy_version: str
    run_id: Optional[str] = None
    stale_cleared: bool = False


class CapabilityItem(BaseModel):
    capability_id: str
    name: str
    input_family: Literal["Lite", "Vision", "Connect", "Edge"]
    status: CapabilityLevel
    required_evidence: List[str]
    available_inputs: List[str]
    missing_inputs: List[str]
    reason_codes: List[str]
    last_change_ms: int
    previous_status: Optional[CapabilityLevel] = None
    recovery_condition: str


class SourceStatusTile(BaseModel):
    source_id: str
    source_kind: SourceKind
    label: str
    status: Literal["VALID", "LIMITED", "UNAVAILABLE", "DISCONNECTED"]
    freshness_ms: Optional[int] = None
    coverage: Optional[float] = None
    accuracy_m: Optional[float] = None
    reason_code: Optional[str] = None
    last_seen_ms: Optional[int] = None


class CapabilityTransition(BaseModel):
    capability_id: str
    previous_status: CapabilityLevel
    new_status: CapabilityLevel
    reason_codes: List[str]
    timestamp_ms: int


class RecipientPositionUpdate(BaseModel):
    recipient_id: str
    lat: float
    lon: float
    heading_deg: float = Field(ge=0.0, lt=360.0)
    accuracy_m: float = Field(default=6.0, ge=0.0)
    segment_id: Optional[str] = None
    observed_at_utc_ms: Optional[int] = None
    run_id: Optional[str] = None


class DriveSenseSample(BaseModel):
    timestamp_ms: int
    ax_mps2: float  # longitudinal in vehicle frame (or device if transform needed)
    ay_mps2: float  # lateral
    az_mps2: float  # vertical (gravity removed or around 9.81)
    gx_rad: float = 0.0
    gy_rad: float = 0.0
    gz_rad: float = 0.0
    speed_kmh: Optional[float] = None
    speed_limit_kmh: Optional[float] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    heading_deg: Optional[float] = None
    accuracy_m: Optional[float] = None
    mount_valid: bool = True
    vibration_rms: float = 0.8


class DriveSenseProcessRequest(BaseModel):
    source_id: str = "phone-imu-01"
    source_group: str = "client-A"
    trip_id: Optional[str] = None
    run_id: Optional[str] = None
    source_mode: SourceMode = "REPLAY"
    calibrated: bool = True
    samples: List[DriveSenseSample]
    feed_roadmemory: bool = True


class DriveSenseEventOut(BaseModel):
    event_id: str
    category: str
    start_ms: int
    end_ms: int
    peak_value: float
    unit: str
    quality_score: float
    location_uncertainty_m: Optional[float] = None
    cause_label: str = "Cause unknown — physical root not confirmed"
    suppressed: bool = False
    reason_codes: List[str] = Field(default_factory=list)
    lat: Optional[float] = None
    lon: Optional[float] = None
    heading_deg: Optional[float] = None
    passport_id: Optional[str] = None


class StructuredError(BaseModel):
    code: str
    message: str
    details: Dict[str, Any] = Field(default_factory=dict)
    correlation_id: str
