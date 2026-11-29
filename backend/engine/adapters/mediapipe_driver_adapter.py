from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Tuple

try:
    import cv2  # type: ignore[import-untyped]
except ImportError:
    cv2 = None  # type: ignore[assignment]
import numpy as np

try:
    import mediapipe as mp
    from mediapipe.tasks import python as mp_python
    from mediapipe.tasks.python import vision as mp_vision
except ImportError:
    mp = None  # type: ignore[assignment]
    mp_python = None  # type: ignore[assignment]
    mp_vision = None  # type: ignore[assignment]


LEFT_EYE_IDX = (33, 160, 158, 133, 153, 144)
RIGHT_EYE_IDX = (362, 385, 387, 263, 373, 380)


@dataclass
class FacePerception:
    face_detected: bool
    ear_score: float
    blink_score: float
    head_yaw_deg: float
    bbox_norm: Tuple[float, float, float, float]


def _dist(p1: Tuple[float, float], p2: Tuple[float, float]) -> float:
    return float(np.hypot(p1[0] - p2[0], p1[1] - p2[1]))


def _compute_ear(landmarks, indices: Tuple[int, int, int, int, int, int]) -> float:
    pts = [(landmarks[i].x, landmarks[i].y) for i in indices]
    v1 = _dist(pts[1], pts[5])
    v2 = _dist(pts[2], pts[4])
    h = _dist(pts[0], pts[3])
    if h < 1e-6:
        return 0.3
    return (v1 + v2) / (2.0 * h)


class MediaPipeDriverAdapter:
    """
    Apache-2.0 MediaPipe Face Landmarker adapter for driver eye-closure & head-pose tracking.
    Falls back cleanly if mediapipe or face_landmarker.task are unavailable.
    """

    def __init__(self, weights_path: Optional[Path] = None) -> None:
        default_path = (
            Path(__file__).resolve().parents[2] / "weights" / "face_landmarker.task"
        )
        self.weights_path = weights_path or default_path
        self.landmarker = None
        self.ready = False
        self._load_model()

    def _load_model(self) -> None:
        if mp is None or mp_vision is None or not self.weights_path.exists():
            return
        try:
            base_options = mp_python.BaseOptions(
                model_asset_path=str(self.weights_path)
            )
            options = mp_vision.FaceLandmarkerOptions(
                base_options=base_options,
                output_face_blendshapes=True,
                num_faces=1,
            )
            self.landmarker = mp_vision.FaceLandmarker.create_from_options(options)
            self.ready = True
        except Exception:
            self.landmarker = None
            self.ready = False

    def analyze_face(self, bgr_frame: np.ndarray) -> FacePerception:
        if not self.ready or self.landmarker is None:
            return FacePerception(
                face_detected=False,
                ear_score=0.3,
                blink_score=0.0,
                head_yaw_deg=0.0,
                bbox_norm=(0.24, 0.14, 0.76, 0.86),
            )

        rgb = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2RGB)
        mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
        result = self.landmarker.detect(mp_image)

        if not result.face_landmarks:
            return FacePerception(
                face_detected=False,
                ear_score=0.0,
                blink_score=0.0,
                head_yaw_deg=35.0,
                bbox_norm=(0.24, 0.14, 0.76, 0.86),
            )

        lms = result.face_landmarks[0]
        xs = [p.x for p in lms]
        ys = [p.y for p in lms]
        x1 = max(0.02, min(0.95, min(xs) - 0.04))
        y1 = max(0.02, min(0.95, min(ys) - 0.06))
        x2 = max(x1 + 0.1, min(0.98, max(xs) + 0.04))
        y2 = max(y1 + 0.1, min(0.98, max(ys) + 0.04))

        ear_left = _compute_ear(lms, LEFT_EYE_IDX)
        ear_right = _compute_ear(lms, RIGHT_EYE_IDX)
        ear = (ear_left + ear_right) * 0.5

        blink_score = 0.0
        if result.face_blendshapes:
            blend_map = {
                b.category_name: b.score for b in result.face_blendshapes[0]
            }
            blink_score = (
                blend_map.get("eyeBlinkLeft", 0.0)
                + blend_map.get("eyeBlinkRight", 0.0)
            ) * 0.5

        # Estimate horizontal head yaw from nose tip (1) relative to cheeks (234, 454)
        left_cheek_x = lms[234].x
        right_cheek_x = lms[454].x
        nose_x = lms[1].x
        face_width = max(1e-4, right_cheek_x - left_cheek_x)
        rel_nose = (nose_x - left_cheek_x) / face_width
        head_yaw_deg = (rel_nose - 0.5) * 90.0

        return FacePerception(
            face_detected=True,
            ear_score=round(float(ear), 3),
            blink_score=round(float(blink_score), 3),
            head_yaw_deg=round(float(head_yaw_deg), 1),
            bbox_norm=(round(x1, 3), round(y1, 3), round(x2, 3), round(y2, 3)),
        )
