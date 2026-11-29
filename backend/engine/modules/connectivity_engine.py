from datetime import datetime, timezone
from typing import List

from engine.schemas import DriverState, LaneState, SafetyAssessment, V2VMessage


class ConnectivityEngine:
    """
    Module 04: Connected Mobility.
    Simulates V2V (vehicle-to-vehicle) and V2I (vehicle-to-infrastructure)
    hazard broadcasts across nearby nodes within range.
    """

    def __init__(self) -> None:
        self.active_nodes = [
            {"id": "RSU-CORRIDOR-04", "type": "Roadside Unit", "distance_m": 180},
            {"id": "V2V-MOTO-14", "type": "Two-Wheeler", "distance_m": 45},
            {"id": "V2V-BUS-22", "type": "Transit Bus", "distance_m": 120},
        ]
        self.recent_messages: List[V2VMessage] = [
            V2VMessage(
                sender_id="RSU-CORRIDOR-04",
                hazard_type="CORRIDOR_ADVISORY",
                distance_m=280,
                message="Moderate traffic density ahead; signal wave synchronized.",
            )
        ]

    def process(
        self,
        safety: SafetyAssessment,
        lane: LaneState,
        driver: DriverState,
    ) -> List[V2VMessage]:
        now_iso = datetime.now(timezone.utc).isoformat()

        if safety.risk_level == "High":
            msg = V2VMessage(
                sender_id="RSU-CORRIDOR-04"
                if safety.visibility_score < 55
                else "V2V-MOTO-14",
                hazard_type=safety.collision_banner.title or "HIGH_RISK_HAZARD",
                distance_m=140 if safety.visibility_score < 55 else 42,
                message=safety.collision_banner.detail
                or "High collision risk broadcast to nearby V2V nodes.",
                timestamp=now_iso,
            )
            if (
                not self.recent_messages
                or self.recent_messages[0].message != msg.message
            ):
                self.recent_messages = ([msg] + self.recent_messages)[:8]

        elif lane.violation_detected and lane.violation_detail:
            msg = V2VMessage(
                sender_id="EGO-01",
                hazard_type="LANE_DRIFT_ADVISORY",
                distance_m=30,
                message=lane.violation_detail,
                timestamp=now_iso,
            )
            if (
                not self.recent_messages
                or self.recent_messages[0].message != msg.message
            ):
                self.recent_messages = ([msg] + self.recent_messages)[:8]

        elif driver.alertness != "Normal":
            msg = V2VMessage(
                sender_id="EGO-01",
                hazard_type="DRIVER_ASSIST_ALERT",
                distance_m=0,
                message="Cabin alert active; V2I nearby rest-zone guidance ready.",
                timestamp=now_iso,
            )
            if (
                not self.recent_messages
                or self.recent_messages[0].message != msg.message
            ):
                self.recent_messages = ([msg] + self.recent_messages)[:8]

        return self.recent_messages
