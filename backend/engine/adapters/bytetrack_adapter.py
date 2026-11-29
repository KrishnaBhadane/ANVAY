from dataclasses import dataclass
from typing import Dict, List, Tuple

import numpy as np

from engine.adapters.yolox_adapter import Detection
from engine.schemas import BoundingBox, TrackedVehicle


@dataclass
class _TrackState:
    track_id: int
    label: str
    bbox: Tuple[float, float, float, float]
    confidence: float
    vx: float = 0.0
    vy: float = 0.0
    age_missed: int = 0


def _iou(a: Tuple[float, float, float, float], b: Tuple[float, float, float, float]) -> float:
    ix1 = max(a[0], b[0])
    iy1 = max(a[1], b[1])
    ix2 = min(a[2], b[2])
    iy2 = min(a[3], b[3])
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    if inter <= 0.0:
        return 0.0
    area_a = max(1e-6, (a[2] - a[0]) * (a[3] - a[1]))
    area_b = max(1e-6, (b[2] - b[0]) * (b[3] - b[1]))
    return inter / (area_a + area_b - inter)


class ByteTrackAdapter:
    """
    Lightweight MIT-style two-stage ByteTrack multi-object tracker in pure NumPy.
    Maintains persistent IDs, velocity vectors, lane assignment, and speed estimates.
    """

    def __init__(
        self,
        high_thresh: float = 0.45,
        low_thresh: float = 0.2,
        iou_thresh: float = 0.25,
        max_missed: int = 10,
    ) -> None:
        self.high_thresh = high_thresh
        self.low_thresh = low_thresh
        self.iou_thresh = iou_thresh
        self.max_missed = max_missed
        self._next_id = 1
        self._tracks: Dict[int, _TrackState] = {}

    def _assign_lane(self, cx: float, frame_w: int) -> str:
        rel = cx / max(1, frame_w)
        if rel < 0.35:
            return "Lane-1"
        if rel < 0.65:
            return "Lane-2"
        return "Lane-3"

    def _match(
        self,
        track_ids: List[int],
        dets: List[Detection],
    ) -> Tuple[List[Tuple[int, int]], List[int], List[int]]:
        if not track_ids or not dets:
            return [], track_ids, list(range(len(dets)))

        iou_matrix = np.zeros((len(track_ids), len(dets)), dtype=np.float32)
        for ti, tid in enumerate(track_ids):
            tbox = self._tracks[tid].bbox
            for di, det in enumerate(dets):
                iou_matrix[ti, di] = _iou(tbox, (det.x1, det.y1, det.x2, det.y2))

        matched: List[Tuple[int, int]] = []
        used_tracks = set()
        used_dets = set()

        # Greedy highest-IoU matching
        flat_order = np.argsort(-iou_matrix, axis=None)
        for flat_idx in flat_order:
            ti = int(flat_idx // len(dets))
            di = int(flat_idx % len(dets))
            if ti in used_tracks or di in used_dets:
                continue
            if iou_matrix[ti, di] < self.iou_thresh:
                break
            used_tracks.add(ti)
            used_dets.add(di)
            matched.append((track_ids[ti], di))

        unmatched_tracks = [
            track_ids[i] for i in range(len(track_ids)) if i not in used_tracks
        ]
        unmatched_dets = [i for i in range(len(dets)) if i not in used_dets]
        return matched, unmatched_tracks, unmatched_dets

    def update(
        self,
        detections: List[Detection],
        frame_width: int = 1280,
        dt_sec: float = 0.1,
    ) -> List[TrackedVehicle]:
        high_dets = [d for d in detections if d.confidence >= self.high_thresh]
        low_dets = [
            d for d in detections if self.low_thresh <= d.confidence < self.high_thresh
        ]

        active_ids = list(self._tracks.keys())
        matched_hi, rem_tracks, rem_hi_dets = self._match(active_ids, high_dets)
        matched_lo, still_missed, _ = self._match(rem_tracks, low_dets)

        dt = max(0.03, dt_sec)

        def update_track(tid: int, det: Detection) -> None:
            prev = self._tracks[tid]
            prev_cx = (prev.bbox[0] + prev.bbox[2]) * 0.5
            prev_cy = (prev.bbox[1] + prev.bbox[3]) * 0.5
            new_cx = (det.x1 + det.x2) * 0.5
            new_cy = (det.y1 + det.y2) * 0.5
            prev.vx = 0.6 * prev.vx + 0.4 * ((new_cx - prev_cx) / dt)
            prev.vy = 0.6 * prev.vy + 0.4 * ((new_cy - prev_cy) / dt)
            prev.bbox = (det.x1, det.y1, det.x2, det.y2)
            prev.confidence = det.confidence
            prev.label = det.label
            prev.age_missed = 0

        for tid, di in matched_hi:
            update_track(tid, high_dets[di])
        for tid, di in matched_lo:
            update_track(tid, low_dets[di])

        for tid in still_missed:
            self._tracks[tid].age_missed += 1
            if self._tracks[tid].age_missed > self.max_missed:
                del self._tracks[tid]

        for di in rem_hi_dets:
            det = high_dets[di]
            tid = self._next_id
            self._next_id += 1
            self._tracks[tid] = _TrackState(
                track_id=tid,
                label=det.label,
                bbox=(det.x1, det.y1, det.x2, det.y2),
                confidence=det.confidence,
            )

        output: List[TrackedVehicle] = []
        for tid, st in self._tracks.items():
            if st.age_missed > 0:
                continue
            cx = (st.bbox[0] + st.bbox[2]) * 0.5
            px_speed = float(np.hypot(st.vx, st.vy))
            est_speed_kmh = round(min(95.0, max(18.0, 38.0 + px_speed * 0.08)), 1)
            prefix = st.label[:3].upper()
            output.append(
                TrackedVehicle(
                    track_id=tid,
                    vehicle_code=f"{prefix}-{tid:02d}",
                    vehicle_type=st.label,  # type: ignore[arg-type]
                    confidence=round(st.confidence, 3),
                    bbox=BoundingBox(
                        x1=round(st.bbox[0], 1),
                        y1=round(st.bbox[1], 1),
                        x2=round(st.bbox[2], 1),
                        y2=round(st.bbox[3], 1),
                    ),
                    lane_id=self._assign_lane(cx, frame_width),
                    speed_kmh=est_speed_kmh,
                    vx=round(st.vx, 2),
                    vy=round(st.vy, 2),
                )
            )
        return output
