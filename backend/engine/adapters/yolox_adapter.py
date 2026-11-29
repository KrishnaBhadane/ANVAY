from dataclasses import dataclass
from pathlib import Path
from typing import List, Optional, Tuple

try:
    import cv2  # type: ignore[import-untyped]
except ImportError:
    cv2 = None  # type: ignore[assignment]
import numpy as np

try:
    import onnxruntime as ort
except ImportError:
    ort = None  # type: ignore[assignment]


ROAD_CLASS_MAP = {
    0: "person",
    1: "motorcycle",  # bicycle grouped with two-wheelers for urban safety
    2: "car",
    3: "motorcycle",
    5: "bus",
    7: "truck",
}


@dataclass
class Detection:
    x1: float
    y1: float
    x2: float
    y2: float
    confidence: float
    class_id: int
    label: str


class YoloxDetectorAdapter:
    """
    Apache-2.0 YOLOX ONNX adapter for vehicle & pedestrian perception.
    Falls back cleanly to empty/unavailable state if weights or onnxruntime are absent.
    """

    def __init__(
        self,
        weights_path: Optional[Path] = None,
        score_threshold: float = 0.35,
        nms_threshold: float = 0.45,
    ) -> None:
        default_path = (
            Path(__file__).resolve().parents[2] / "weights" / "yolox_nano.onnx"
        )
        self.weights_path = weights_path or default_path
        self.score_threshold = score_threshold
        self.nms_threshold = nms_threshold
        self.session = None
        self.input_name = ""
        self.input_size: Tuple[int, int] = (416, 416)
        self.ready = False
        self._load_model()

    def _load_model(self) -> None:
        if ort is None or not self.weights_path.exists():
            return
        try:
            self.session = ort.InferenceSession(
                str(self.weights_path),
                providers=["CPUExecutionProvider"],
            )
            inp = self.session.get_inputs()[0]
            self.input_name = inp.name
            shape = inp.shape
            if len(shape) == 4 and isinstance(shape[2], int) and isinstance(shape[3], int):
                self.input_size = (shape[2], shape[3])
            self.ready = True
        except Exception:
            self.session = None
            self.ready = False

    def _preprocess(self, bgr_frame: np.ndarray) -> Tuple[np.ndarray, float]:
        in_h, in_w = self.input_size
        padded = np.ones((in_h, in_w, 3), dtype=np.uint8) * 114
        h, w = bgr_frame.shape[:2]
        ratio = min(in_h / max(1, h), in_w / max(1, w))
        resized = cv2.resize(
            bgr_frame,
            (max(1, int(w * ratio)), max(1, int(h * ratio))),
            interpolation=cv2.INTER_LINEAR,
        )
        padded[: resized.shape[0], : resized.shape[1]] = resized
        chw = np.ascontiguousarray(padded.transpose(2, 0, 1), dtype=np.float32)
        return np.expand_dims(chw, axis=0), ratio

    def _decode_grid(self, outputs: np.ndarray) -> np.ndarray:
        """Decode raw YOLOX multi-stride grid outputs if not pre-decoded."""
        in_h, in_w = self.input_size
        strides = [8, 16, 32]
        grids = []
        expanded_strides = []
        for stride in strides:
            hs, ws = in_h // stride, in_w // stride
            xv, yv = np.meshgrid(np.arange(ws), np.arange(hs))
            grid = np.stack((xv, yv), 2).reshape(1, -1, 2)
            grids.append(grid)
            expanded_strides.append(np.full((*grid.shape[:2], 1), stride))

        grid_cat = np.concatenate(grids, axis=1)
        stride_cat = np.concatenate(expanded_strides, axis=1)

        decoded = outputs.copy()
        decoded[..., :2] = (decoded[..., :2] + grid_cat) * stride_cat
        decoded[..., 2:4] = np.exp(decoded[..., 2:4]) * stride_cat
        return decoded

    def detect(self, bgr_frame: np.ndarray) -> List[Detection]:
        if not self.ready or self.session is None:
            return []

        inp_tensor, ratio = self._preprocess(bgr_frame)
        raw_out = self.session.run(None, {self.input_name: inp_tensor})[0]
        if raw_out.ndim == 3:
            # Official Megvii ONNX exports require stride decoding when w/h are small log-offsets
            sample_wh = float(np.max(np.abs(raw_out[0, :50, 2:4])))
            preds = self._decode_grid(raw_out)[0] if sample_wh < 20.0 else raw_out[0]
        else:
            return []

        boxes_xyxy = np.zeros((preds.shape[0], 4), dtype=np.float32)
        boxes_xyxy[:, 0] = preds[:, 0] - preds[:, 2] / 2.0
        boxes_xyxy[:, 1] = preds[:, 1] - preds[:, 3] / 2.0
        boxes_xyxy[:, 2] = preds[:, 0] + preds[:, 2] / 2.0
        boxes_xyxy[:, 3] = preds[:, 1] + preds[:, 3] / 2.0
        boxes_xyxy /= max(ratio, 1e-6)

        obj_conf = preds[:, 4:5]
        cls_scores = preds[:, 5:] * obj_conf
        cls_ids = np.argmax(cls_scores, axis=1)
        scores = cls_scores[np.arange(len(cls_ids)), cls_ids]

        valid_mask = scores >= self.score_threshold
        if not np.any(valid_mask):
            return []

        filt_boxes = boxes_xyxy[valid_mask]
        filt_scores = scores[valid_mask]
        filt_classes = cls_ids[valid_mask]

        # OpenCV NMS expects [x, y, w, h]
        xywh = np.column_stack(
            [
                filt_boxes[:, 0],
                filt_boxes[:, 1],
                filt_boxes[:, 2] - filt_boxes[:, 0],
                filt_boxes[:, 3] - filt_boxes[:, 1],
            ]
        ).tolist()

        indices = cv2.dnn.NMSBoxes(
            xywh,
            filt_scores.tolist(),
            self.score_threshold,
            self.nms_threshold,
        )
        if len(indices) == 0:
            return []

        h, w = bgr_frame.shape[:2]
        detections: List[Detection] = []
        for idx in np.array(indices).flatten():
            cid = int(filt_classes[idx])
            if cid not in ROAD_CLASS_MAP:
                continue
            x1, y1, x2, y2 = filt_boxes[idx]
            detections.append(
                Detection(
                    x1=float(max(0.0, min(w - 1, x1))),
                    y1=float(max(0.0, min(h - 1, y1))),
                    x2=float(max(0.0, min(w, x2))),
                    y2=float(max(0.0, min(h, y2))),
                    confidence=float(filt_scores[idx]),
                    class_id=cid,
                    label=ROAD_CLASS_MAP[cid],
                )
            )
        return detections
