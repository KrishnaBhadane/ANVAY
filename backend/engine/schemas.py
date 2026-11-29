from datetime import datetime, timezone
from typing import List, Literal, Optional
from pydantic import BaseModel, Field

ScenarioId = Literal[
    "collision-demo",
    "normal-cruise",
    "low-visibility-fog",
    "driver-drowsy",
    "lane-departure",
]

EngineModule = Literal["Traffic", "Lane", "Driver", "Connected", "Safety"]
Severity = Literal["info", "warning", "critical"]


class BoundingBox(BaseModel):
    x1: float
    y1: float
    x2: float
    y2: float


class TrackedVehicle(BaseModel):
    track_id: int
    vehicle_code: str
    vehicle_type: Literal["car", "motorcycle", "bus", "truck", "person"]
    confidence: float = Field(ge=0.0, le=1.0)
    bbox: BoundingBox
    lane_id: str = "Lane-2"
    speed_kmh: float = 0.0
    vx: float = 0.0
    vy: float = 0.0


class TrafficMetrics(BaseModel):
    vehicle_count: int
    density_pct: int
    avg_speed_kmh: int
    congestion_level: Literal["Normal", "Moderate", "Congested"]
    recommended_signal: str


class LaneState(BaseModel):
    status: Literal["Clear", "Departure", "Unsafe Change"]
    ego_offset_norm: float = 0.0
    violation_detected: bool = False
    violation_detail: Optional[str] = None


class DriverState(BaseModel):
    alertness: Literal["Normal", "Drowsy", "Distracted"]
    ear_score: float = 0.29
    eye_closure_sec: float = 0.0
    head_yaw_deg: float = 0.0
    message: str = "No signs of drowsiness or distraction."


class V2VMessage(BaseModel):
    sender_id: str
    hazard_type: str
    distance_m: int
    message: str
    timestamp: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )


class CollisionBannerState(BaseModel):
    active: bool
    title: str
    headline: str
    detail: str


class SafetyAssessment(BaseModel):
    safety_status: Literal["Safe", "Caution", "At Risk"]
    risk_level: Literal["Low", "Moderate", "High"]
    risk_score: int
    visibility_score: int
    ttc_seconds: Optional[float] = None
    collision_banner: CollisionBannerState


class FramePacket(BaseModel):
    scenario: ScenarioId = "collision-demo"
    source_type: Literal["simulation", "uploaded-video", "live-camera"] = "simulation"
    timestamp_sec: float = 0.0
    brightness: float = 0.86
    contrast: float = 0.82
    tracked_vehicles: List[TrackedVehicle] = Field(default_factory=list)
    lane_state: Optional[LaneState] = None
    driver_state: Optional[DriverState] = None
