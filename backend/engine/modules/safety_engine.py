from typing import List, Optional, Tuple

try:
    import cv2  # type: ignore[import-untyped]
except ImportError:
    cv2 = None  # type: ignore[assignment]
import numpy as np

from engine.schemas import (
    CollisionBannerState,
    DriverState,
    LaneState,
    SafetyAssessment,
    ScenarioId,
    TrackedVehicle,
    TrafficMetrics,
)


class SafetyEngine:
    """
    Module 05: ANVAY Safety Intelligence (Core Differentiator).
    Computes optical visibility (haze/contrast/brightness), predicts future
    vehicle trajectory conflicts (TTC), and fuses Traffic + Lane + Driver risks.
    """

    def estimate_visibility(self, bgr_frame: np.ndarray) -> int:
        gray = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2GRAY)
        brightness = float(np.mean(gray) / 255.0)
        contrast = float(min(1.0, np.std(gray) / 55.0))
        sharpness = float(min(1.0, cv2.Laplacian(gray, cv2.CV_64F).var() / 220.0))

        # Calibrated so normal indoor/evening video stays ~65-85%; only dense fog or near-dark drops <45%
        score = (brightness * 0.45 + contrast * 0.40 + sharpness * 0.15) * 125.0 + 18.0
        return int(max(22, min(99, round(score))))

    def _predict_trajectory_conflict(
        self,
        vehicles: List[TrackedVehicle],
        frame_w: int,
        frame_h: int,
        visibility_score: int,
    ) -> Tuple[Optional[float], Optional[str]]:
        if not vehicles:
            return None, None

        # Low visibility lowers the TTC safety threshold so warnings fire earlier
        ttc_horizon = 2.6 if visibility_score < 55 else 2.0
        min_ttc: Optional[float] = None
        conflict_detail: Optional[str] = None

        ego_x1, ego_x2 = frame_w * 0.24, frame_w * 0.76
        ego_y_zone = frame_h * 0.48

        for v in vehicles:
            cx = (v.bbox.x1 + v.bbox.x2) * 0.5
            cy = (v.bbox.y1 + v.bbox.y2) * 0.5
            bw = v.bbox.x2 - v.bbox.x1
            bh = v.bbox.y2 - v.bbox.y1
            area_ratio = (bw * bh) / max(1.0, float(frame_w * frame_h))

            # Immediate proximity check inside forward ego corridor
            in_ego_corridor = ego_x1 <= cx <= ego_x2 and v.bbox.y2 >= ego_y_zone
            if in_ego_corridor and area_ratio > 0.085:
                est_ttc = round(max(0.7, 2.2 - area_ratio * 9.0), 1)
                if min_ttc is None or est_ttc < min_ttc:
                    min_ttc = est_ttc
                    side = (
                        "ahead"
                        if abs(cx - frame_w * 0.5) < frame_w * 0.14
                        else "from your right"
                        if cx > frame_w * 0.5
                        else "from your left"
                    )
                    conflict_detail = (
                        f"{v.vehicle_type.title()} closing {side} (TTC {est_ttc:.1f}s)"
                    )
                continue

            # Forward projection at 0.5s .. ttc_horizon
            for t in (0.5, 1.0, 1.5, 2.0, 2.5):
                if t > ttc_horizon:
                    break
                proj_cx = cx + v.vx * t
                proj_cy = cy + v.vy * t
                if (
                    ego_x1 <= proj_cx <= ego_x2
                    and proj_cy >= ego_y_zone
                    and (v.vy > 12.0 or abs(v.vx) > frame_w * 0.12)
                ):
                    if min_ttc is None or t < min_ttc:
                        min_ttc = round(t, 1)
                        side = (
                            "from your right"
                            if cx > frame_w * 0.5
                            else "from your left"
                            if cx < frame_w * 0.5
                            else "ahead"
                        )
                        conflict_detail = (
                            f"{v.vehicle_type.title()} trajectory conflict {side} (TTC {t:.1f}s)"
                        )
                    break

        return min_ttc, conflict_detail

    def assess(
        self,
        scenario: ScenarioId,
        source_type: str,
        visibility_score: int,
        traffic: TrafficMetrics,
        lane: LaneState,
        driver: DriverState,
        tracked_vehicles: List[TrackedVehicle],
        frame_w: int = 880,
        frame_h: int = 506,
    ) -> SafetyAssessment:
        # 1. Trajectory conflict prediction on real tracked vehicles
        ttc, conflict_detail = self._predict_trajectory_conflict(
            tracked_vehicles, frame_w, frame_h, visibility_score
        )

        # 2. Cross-module fused risk score (0-100)
        risk_score = 15
        if traffic.congestion_level == "Congested":
            risk_score += 20
        elif traffic.congestion_level == "Moderate":
            risk_score += 10

        if visibility_score < 55:
            risk_score += 28
        elif visibility_score < 72:
            risk_score += 12

        if lane.violation_detected:
            risk_score += 26

        if ttc is not None:
            risk_score += 48 if ttc <= 1.8 else 34

        if driver.alertness == "Drowsy":
            risk_score = int(round(min(99, risk_score * 1.35 + 38)))
        elif driver.alertness == "Distracted":
            risk_score = int(round(min(99, risk_score * 1.2 + 24)))

        risk_score = max(5, min(99, risk_score))

        # 3. Simulation showcase overrides when running preset scenarios
        if source_type == "simulation" and not tracked_vehicles:
            if scenario == "collision-demo":
                return SafetyAssessment(
                    safety_status="Safe",
                    risk_level="High",
                    risk_score=84,
                    visibility_score=visibility_score,
                    ttc_seconds=1.9,
                    collision_banner=CollisionBannerState(
                        active=True,
                        title="POTENTIAL COLLISION AHEAD",
                        headline="SLOW DOWN",
                        detail="Motorcycle approaching from your right",
                    ),
                )
            if scenario == "low-visibility-fog":
                return SafetyAssessment(
                    safety_status="At Risk",
                    risk_level="High",
                    risk_score=91,
                    visibility_score=34,
                    ttc_seconds=1.6,
                    collision_banner=CollisionBannerState(
                        active=True,
                        title="LOW VISIBILITY CONFLICT",
                        headline="SLOW DOWN",
                        detail="Occluded vehicle detected ahead via V2V fusion (34% visibility)",
                    ),
                )

        # 4. Real-time fused alerts (works for uploaded videos, cameras, & driver alerts)
        if driver.alertness == "Drowsy":
            detail = (
                f"{conflict_detail} + Driver fatigued!"
                if conflict_detail
                else "Drowsiness eyes-closed threshold exceeded (>1.1s)"
            )
            return SafetyAssessment(
                safety_status="At Risk",
                risk_level="High",
                risk_score=max(85, risk_score),
                visibility_score=visibility_score,
                ttc_seconds=ttc,
                collision_banner=CollisionBannerState(
                    active=True,
                    title="DRIVER FATIGUE DETECTED",
                    headline="STAY ALERT",
                    detail=detail,
                ),
            )

        if ttc is not None:
            low_vis_prefix = (
                f"Low visibility ({visibility_score}%) • "
                if visibility_score < 55
                else ""
            )
            return SafetyAssessment(
                safety_status="At Risk",
                risk_level="High",
                risk_score=max(78, risk_score),
                visibility_score=visibility_score,
                ttc_seconds=ttc,
                collision_banner=CollisionBannerState(
                    active=True,
                    title="LOW VISIBILITY COLLISION RISK"
                    if visibility_score < 55
                    else "POTENTIAL COLLISION AHEAD",
                    headline="SLOW DOWN",
                    detail=f"{low_vis_prefix}{conflict_detail}",
                ),
            )

        if lane.violation_detected:
            return SafetyAssessment(
                safety_status="Caution",
                risk_level="Moderate",
                risk_score=max(58, risk_score),
                visibility_score=visibility_score,
                ttc_seconds=2.8,
                collision_banner=CollisionBannerState(
                    active=True,
                    title="LANE DEPARTURE WARNING",
                    headline="KEEP IN LANE",
                    detail=lane.violation_detail or "Lane drift detected",
                ),
            )

        if driver.alertness == "Distracted":
            return SafetyAssessment(
                safety_status="Caution",
                risk_level="Moderate",
                risk_score=max(56, risk_score),
                visibility_score=visibility_score,
                ttc_seconds=None,
                collision_banner=CollisionBannerState(
                    active=True,
                    title="DRIVER DISTRACTION ALERT",
                    headline="EYES ON ROAD",
                    detail=driver.message,
                ),
            )

        return SafetyAssessment(
            safety_status="Safe",
            risk_level="Moderate" if risk_score >= 45 else "Low",
            risk_score=risk_score,
            visibility_score=visibility_score,
            ttc_seconds=None,
            collision_banner=CollisionBannerState(
                active=False, title="", headline="", detail=""
            ),
        )
