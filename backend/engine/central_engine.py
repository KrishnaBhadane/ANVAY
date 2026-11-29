from typing import Dict, List, Optional, Set

from fastapi import WebSocket
import numpy as np

from engine.adapters.bytetrack_adapter import ByteTrackAdapter
from engine.adapters.yolox_adapter import YoloxDetectorAdapter
from engine.modules.connectivity_engine import ConnectivityEngine
from engine.modules.driver_engine import DriverEngine
from engine.modules.lane_engine import LaneEngine
from engine.modules.safety_engine import SafetyEngine
from engine.modules.traffic_engine import TrafficEngine
from engine.schemas import (
    DriverState,
    FramePacket,
    LaneState,
    SafetyAssessment,
    ScenarioId,
    TrackedVehicle,
    TrafficMetrics,
    V2VMessage,
)


class CentralMobilityEngine:
    """
    Central Mobility Engine orchestrator.
    Coordinates real-time data fusion across all 5 modules:
    Traffic -> Lane -> Driver -> Connectivity -> Safety
    and broadcasts updates over WebSockets.
    """

    def __init__(self) -> None:
        self.active_scenario: ScenarioId = "collision-demo"
        self.ws_clients: Set[WebSocket] = set()

        # Perception adapters & 5 intelligence modules
        self.yolox = YoloxDetectorAdapter()
        self.tracker = ByteTrackAdapter()
        self.traffic_engine = TrafficEngine()
        self.lane_engine = LaneEngine()
        self.driver_engine = DriverEngine()
        self.connectivity_engine = ConnectivityEngine()
        self.safety_engine = SafetyEngine()

        # Shared live state for cross-stream fusion (Road stream + Driver stream)
        self.latest_driver_state: DriverState = DriverState(alertness="Normal")
        self.latest_road_vehicles: List[TrackedVehicle] = []
        self.latest_lane_state: LaneState = LaneState(status="Clear")
        self.latest_visibility: int = 86

    def reload_adapters(self) -> None:
        self.yolox = YoloxDetectorAdapter()
        self.driver_engine = DriverEngine()

    def reset_road_state(self) -> None:
        self.latest_road_vehicles = []
        self.latest_lane_state = LaneState(status="Clear")
        self.latest_visibility = 86

    def reset_driver_state(self) -> None:
        self.driver_engine.reset_timers()
        self.latest_driver_state = DriverState(alertness="Normal")

    def analyze_road_frame(
        self,
        bgr_frame: np.ndarray,
        dt_sec: float = 0.1,
        source_type: str = "uploaded-video",
    ) -> Dict[str, object]:
        """Run YOLOX + ByteTrack + OpenCV Lane + Visibility-Aware Safety + V2V."""
        h, w = bgr_frame.shape[:2]
        visibility = self.safety_engine.estimate_visibility(bgr_frame)
        detections = self.yolox.detect(bgr_frame)
        tracked = self.tracker.update(detections, frame_width=w, dt_sec=dt_sec)
        lane_state, lane_lines = self.lane_engine.analyze(bgr_frame, tracked)

        self.latest_road_vehicles = tracked
        self.latest_lane_state = lane_state
        self.latest_visibility = visibility

        packet = FramePacket(
            scenario=self.active_scenario,
            source_type=source_type,  # type: ignore[arg-type]
            brightness=visibility / 100.0,
            contrast=visibility / 100.0,
            tracked_vehicles=tracked,
            lane_state=lane_state,
            driver_state=self.latest_driver_state,
        )
        out = self.process_frame_packet(
            packet,
            frame_w=w,
            frame_h=h,
            visibility_override=visibility,
        )
        out["tracked_vehicles"] = tracked
        out["lane_lines"] = lane_lines
        out["frame_size"] = {"width": w, "height": h}
        out["model_ready"] = self.yolox.ready
        return out

    def analyze_driver_frame(
        self,
        bgr_frame: np.ndarray,
        dt_sec: float = 0.3,
    ) -> Dict[str, object]:
        """Run MediaPipe Face Landmarker + EAR/head-pose + fuse with road state."""
        driver_state, bbox_norm, face_detected = self.driver_engine.analyze(
            bgr_frame, dt_sec=dt_sec
        )
        self.latest_driver_state = driver_state

        packet = FramePacket(
            scenario=self.active_scenario,
            source_type="simulation" if not self.latest_road_vehicles else "live-camera",
            tracked_vehicles=self.latest_road_vehicles,
            lane_state=self.latest_lane_state,
            driver_state=driver_state,
        )
        out = self.process_frame_packet(
            packet, visibility_override=self.latest_visibility
        )
        return {
            "model_ready": self.driver_engine.adapter.ready,
            "face_detected": face_detected,
            "face_bbox_norm": list(bbox_norm),
            "driver": driver_state,
            "connectivity": out["connectivity"],
            "safety": out["safety"],
        }

    def process_frame_packet(
        self,
        packet: FramePacket,
        frame_w: int = 880,
        frame_h: int = 506,
        visibility_override: Optional[int] = None,
    ) -> Dict[str, object]:
        """Run unified pipeline across all 5 intelligence modules."""
        traffic = self._evaluate_traffic(packet)
        lane = packet.lane_state or self._evaluate_lane(packet)
        driver = packet.driver_state or self._evaluate_driver(packet)

        visibility_score = (
            visibility_override
            if visibility_override is not None
            else int(
                max(
                    20,
                    min(
                        99,
                        round((packet.brightness * 0.6 + packet.contrast * 0.4) * 105),
                    ),
                )
            )
        )

        safety: SafetyAssessment = self.safety_engine.assess(
            scenario=packet.scenario,
            source_type=packet.source_type,
            visibility_score=visibility_score,
            traffic=traffic,
            lane=lane,
            driver=driver,
            tracked_vehicles=packet.tracked_vehicles,
            frame_w=frame_w,
            frame_h=frame_h,
        )
        v2v: List[V2VMessage] = self.connectivity_engine.process(
            safety=safety,
            lane=lane,
            driver=driver,
        )

        return {
            "traffic": traffic,
            "lane": lane,
            "driver": driver,
            "connectivity": v2v,
            "safety": safety,
        }

    def _evaluate_traffic(self, packet: FramePacket) -> TrafficMetrics:
        if packet.tracked_vehicles:
            return self.traffic_engine.analyze(packet.tracked_vehicles)

        defaults = {
            "collision-demo": (62, 48, 5),
            "normal-cruise": (34, 58, 2),
            "low-visibility-fog": (71, 31, 6),
            "driver-drowsy": (49, 46, 4),
            "lane-departure": (66, 52, 5),
        }
        density, avg_spd, count = defaults[packet.scenario]
        return self.traffic_engine.analyze(
            [], fallback_density=density, fallback_speed=avg_spd
        ).model_copy(update={"vehicle_count": count})

    def _evaluate_lane(self, packet: FramePacket) -> LaneState:
        if packet.scenario == "lane-departure":
            return LaneState(
                status="Departure",
                ego_offset_norm=0.42,
                violation_detected=True,
                violation_detail="Unintended drift toward right lane marking detected",
            )
        return LaneState(status="Clear", ego_offset_norm=0.04, violation_detected=False)

    def _evaluate_driver(self, packet: FramePacket) -> DriverState:
        if packet.scenario == "driver-drowsy":
            return DriverState(
                alertness="Drowsy",
                ear_score=0.14,
                eye_closure_sec=2.1,
                head_yaw_deg=4.0,
                message="Prolonged eye closure detected — pull over safely.",
            )
        if packet.scenario == "lane-departure":
            return DriverState(
                alertness="Distracted",
                ear_score=0.26,
                eye_closure_sec=0.1,
                head_yaw_deg=28.0,
                message="Gaze drifted away from road corridor.",
            )
        return DriverState(
            alertness="Normal",
            ear_score=0.31,
            eye_closure_sec=0.12,
            head_yaw_deg=2.0,
            message="No signs of drowsiness or distraction.",
        )

    async def broadcast(self, payload: dict) -> None:
        dead: List[WebSocket] = []
        for ws in self.ws_clients:
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.ws_clients.discard(ws)


central_engine = CentralMobilityEngine()
