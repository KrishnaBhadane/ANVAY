from typing import List, Optional, Tuple

import numpy as np

from engine.adapters.lane_adapter import LaneDetectorAdapter
from engine.schemas import LaneState, TrackedVehicle


class LaneEngine:
    """
    Module 02: Lane Monitoring.
    Evaluates lane corridors, lateral ego drift, and unsafe cut-ins.
    """

    def __init__(self, adapter: Optional[LaneDetectorAdapter] = None) -> None:
        self.adapter = adapter or LaneDetectorAdapter()

    def analyze(
        self,
        bgr_frame: np.ndarray,
        tracked_vehicles: List[TrackedVehicle],
    ) -> Tuple[LaneState, List[Tuple[int, int, int, int]]]:
        return self.adapter.detect_lanes(bgr_frame, tracked_vehicles)
