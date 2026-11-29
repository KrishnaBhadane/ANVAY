from typing import Optional, Tuple

import numpy as np

from engine.adapters.mediapipe_driver_adapter import MediaPipeDriverAdapter
from engine.schemas import DriverState


class DriverEngine:
    """
    Module 03: Driver Monitoring.
    Tracks eye-closure duration and head orientation across frames to detect
    drowsiness and distraction.
    """

    def __init__(self, adapter: Optional[MediaPipeDriverAdapter] = None) -> None:
        self.adapter = adapter or MediaPipeDriverAdapter()
        self.closed_eye_sec = 0.0
        self.away_sec = 0.0

    def reset_timers(self) -> None:
        self.closed_eye_sec = 0.0
        self.away_sec = 0.0

    def analyze(
        self,
        bgr_frame: np.ndarray,
        dt_sec: float = 0.3,
    ) -> Tuple[DriverState, Tuple[float, float, float, float], bool]:
        dt = max(0.05, min(1.0, dt_sec))
        face = self.adapter.analyze_face(bgr_frame)

        if not self.adapter.ready:
            return (
                DriverState(
                    alertness="Normal",
                    ear_score=0.3,
                    eye_closure_sec=0.0,
                    head_yaw_deg=0.0,
                    message="No signs of drowsiness or distraction.",
                ),
                face.bbox_norm,
                False,
            )

        if not face.face_detected:
            self.away_sec += dt
            self.closed_eye_sec = max(0.0, self.closed_eye_sec - dt * 0.5)
            if self.away_sec >= 1.5:
                return (
                    DriverState(
                        alertness="Distracted",
                        ear_score=0.0,
                        eye_closure_sec=round(self.closed_eye_sec, 2),
                        head_yaw_deg=35.0,
                        message="Driver face not facing road — keep eyes ahead.",
                    ),
                    face.bbox_norm,
                    True,
                )
            return (
                DriverState(
                    alertness="Normal",
                    ear_score=0.25,
                    eye_closure_sec=0.0,
                    head_yaw_deg=0.0,
                    message="Tracking driver face...",
                ),
                face.bbox_norm,
                True,
            )

        eyes_closed = face.blink_score > 0.52 or face.ear_score < 0.19
        if eyes_closed:
            self.closed_eye_sec += dt
        else:
            self.closed_eye_sec = max(0.0, self.closed_eye_sec - dt * 1.5)

        looking_away = abs(face.head_yaw_deg) > 22.0
        if looking_away:
            self.away_sec += dt
        else:
            self.away_sec = max(0.0, self.away_sec - dt * 1.5)

        if self.closed_eye_sec >= 1.1:
            return (
                DriverState(
                    alertness="Drowsy",
                    ear_score=face.ear_score,
                    eye_closure_sec=round(self.closed_eye_sec, 2),
                    head_yaw_deg=face.head_yaw_deg,
                    message="Prolonged eye closure detected — pull over safely.",
                ),
                face.bbox_norm,
                True,
            )

        if self.away_sec >= 1.2:
            return (
                DriverState(
                    alertness="Distracted",
                    ear_score=face.ear_score,
                    eye_closure_sec=round(self.closed_eye_sec, 2),
                    head_yaw_deg=face.head_yaw_deg,
                    message=f"Head turned away ({face.head_yaw_deg:+.0f}°) — focus on road.",
                ),
                face.bbox_norm,
                True,
            )

        return (
            DriverState(
                alertness="Normal",
                ear_score=face.ear_score,
                eye_closure_sec=round(self.closed_eye_sec, 2),
                head_yaw_deg=face.head_yaw_deg,
                message="No signs of drowsiness or distraction.",
            ),
            face.bbox_norm,
            True,
        )
