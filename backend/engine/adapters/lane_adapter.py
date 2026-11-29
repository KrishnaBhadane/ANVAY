from typing import List, Tuple

try:
    import cv2  # type: ignore[import-untyped]
except ImportError:
    cv2 = None  # type: ignore[assignment]
import numpy as np

from engine.schemas import LaneState, TrackedVehicle


class LaneDetectorAdapter:
    """
    Lightweight OpenCV lane-corridor detector behind an independent adapter interface
    (swappable with YOLOP / YOLOPv2 ONNX if needed later).
    """

    def detect_lanes(
        self,
        bgr_frame: np.ndarray,
        tracked_vehicles: List[TrackedVehicle],
    ) -> Tuple[LaneState, List[Tuple[int, int, int, int]]]:
        h, w = bgr_frame.shape[:2]

        # Focus on lower road trapezoid ROI
        hls = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2HLS)
        l_chan = hls[:, :, 1]
        s_chan = hls[:, :, 2]

        # Highlight white & yellow lane markings
        white_mask = cv2.inRange(l_chan, 185, 255)
        yellow_mask = cv2.inRange(hls, (14, 90, 90), (36, 255, 255))
        combined = cv2.bitwise_or(white_mask, yellow_mask)

        gray = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2GRAY)
        blur = cv2.GaussianBlur(gray, (5, 5), 0)
        edges = cv2.Canny(blur, 60, 160)
        lane_mask = cv2.bitwise_or(edges, combined)

        roi_mask = np.zeros_like(lane_mask)
        poly = np.array(
            [
                [
                    (int(w * 0.08), h),
                    (int(w * 0.42), int(h * 0.54)),
                    (int(w * 0.58), int(h * 0.54)),
                    (int(w * 0.92), h),
                ]
            ],
            dtype=np.int32,
        )
        cv2.fillPoly(roi_mask, poly, 255)
        masked = cv2.bitwise_and(lane_mask, roi_mask)

        lines = cv2.HoughLinesP(
            masked,
            rho=2,
            theta=np.pi / 180,
            threshold=35,
            minLineLength=max(24, int(h * 0.08)),
            maxLineGap=40,
        )

        left_xs: List[float] = []
        right_xs: List[float] = []
        line_segments: List[Tuple[int, int, int, int]] = []

        if lines is not None:
            for seg in lines[:, 0]:
                x1, y1, x2, y2 = [int(v) for v in seg]
                dx = x2 - x1
                dy = y2 - y1
                if abs(dx) < 1:
                    continue
                slope = dy / dx
                if abs(slope) < 0.35:
                    continue
                line_segments.append((x1, y1, x2, y2))
                mid_x = (x1 + x2) * 0.5
                if slope < 0 and mid_x < w * 0.55:
                    left_xs.append(mid_x)
                elif slope > 0 and mid_x > w * 0.45:
                    right_xs.append(mid_x)

        ego_center = w * 0.5
        if left_xs and right_xs:
            lane_center = (float(np.mean(left_xs)) + float(np.mean(right_xs))) * 0.5
            offset_norm = (ego_center - lane_center) / max(1.0, w * 0.25)
        else:
            offset_norm = 0.0

        # Check if any tracked nearby vehicle is laterally cutting into ego center lane
        unsafe_cut_in = False
        cut_in_detail = None
        for v in tracked_vehicles:
            vcx = (v.bbox.x1 + v.bbox.x2) * 0.5
            near_ego_zone = (w * 0.25) < vcx < (w * 0.75) and v.bbox.y2 > h * 0.62
            fast_lateral = abs(v.vx) > (w * 0.14)
            if near_ego_zone and fast_lateral:
                unsafe_cut_in = True
                cut_in_detail = f"{v.vehicle_type.title()} ({v.vehicle_code}) cutting across lane"
                break

        if unsafe_cut_in:
            state = LaneState(
                status="Unsafe Change",
                ego_offset_norm=round(float(offset_norm), 3),
                violation_detected=True,
                violation_detail=cut_in_detail,
            )
        elif abs(offset_norm) > 0.36:
            state = LaneState(
                status="Departure",
                ego_offset_norm=round(float(offset_norm), 3),
                violation_detected=True,
                violation_detail="Ego vehicle drifting outside lane corridor",
            )
        else:
            state = LaneState(
                status="Clear",
                ego_offset_norm=round(float(offset_norm), 3),
                violation_detected=False,
            )

        return state, line_segments[:12]
