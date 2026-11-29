import math
from typing import Dict, List, Optional, Tuple

try:
    import cv2  # type: ignore[import-untyped]
except ImportError:
    cv2 = None  # type: ignore[assignment]
import numpy as np

from app.domain.policy_config import VACIE_CONFIG


def _solve_homography_dlt(src_pts: np.ndarray, dst_pts: np.ndarray) -> Optional[np.ndarray]:
    """Pure-NumPy 4+ point planar homography solver when OpenCV is absent (e.g. serverless)."""
    if len(src_pts) < 4 or len(src_pts) != len(dst_pts):
        return None
    rows = []
    for (x, y), (u, v) in zip(src_pts, dst_pts):
        rows.append([-x, -y, -1.0, 0.0, 0.0, 0.0, u * x, u * y, u])
        rows.append([0.0, 0.0, 0.0, -x, -y, -1.0, v * x, v * y, v])
    a_mat = np.asarray(rows, dtype=np.float64)
    _, _, vt = np.linalg.svd(a_mat)
    h = vt[-1].reshape(3, 3)
    if abs(float(h[2, 2])) < 1e-9:
        return None
    return h / h[2, 2]


def validate_planar_homography(
    image_pts: List[Tuple[float, float]],
    site_pts: List[Tuple[float, float]],
    holdout_img: Optional[List[Tuple[float, float]]] = None,
    holdout_site: Optional[List[Tuple[float, float]]] = None,
) -> dict:
    """Validate >=4 non-collinear reference points and optional holdout error."""
    if len(image_pts) < 4 or len(site_pts) < 4 or len(image_pts) != len(site_pts):
        return {
            "valid": False,
            "reason": "NEED_AT_LEAST_4_POINTS",
            "holdout_error_m": None,
        }

    # Check non-collinearity of first 3/all points in site plane
    arr_site = np.array(site_pts, dtype=np.float64)
    if np.linalg.matrix_rank(np.column_stack([arr_site, np.ones(len(arr_site))])) < 3:
        return {
            "valid": False,
            "reason": "COLLINEAR_POINTS",
            "holdout_error_m": None,
        }

    src = np.array(image_pts, dtype=np.float32)
    dst = np.array(site_pts, dtype=np.float32)
    if cv2 is not None:
        h_mat, _ = cv2.findHomography(src, dst, method=0)
    else:
        h_mat = _solve_homography_dlt(src.astype(np.float64), dst.astype(np.float64))
    if h_mat is None:
        return {
            "valid": False,
            "reason": "HOMOGRAPHY_SOLVE_FAILED",
            "holdout_error_m": None,
        }

    holdout_err: Optional[float] = 0.0
    if holdout_img and holdout_site and len(holdout_img) == len(holdout_site):
        if cv2 is not None:
            h_pts = np.array([holdout_img], dtype=np.float32)
            proj = cv2.perspectiveTransform(h_pts, h_mat)[0]
        else:
            proj = []
            for px, py in holdout_img:
                vec = h_mat @ np.array([px, py, 1.0], dtype=np.float64)
                denom = vec[2] if abs(float(vec[2])) > 1e-9 else 1e-9
                proj.append((float(vec[0] / denom), float(vec[1] / denom)))
        errs = [
            float(math.hypot(proj[i][0] - holdout_site[i][0], proj[i][1] - holdout_site[i][1]))
            for i in range(len(holdout_site))
        ]
        holdout_err = round(sum(errs) / max(1, len(errs)), 3)
        if holdout_err > float(VACIE_CONFIG["max_homography_holdout_error_m"]):
            return {
                "valid": False,
                "reason": "HOLDOUT_ERROR_EXCEEDED",
                "holdout_error_m": holdout_err,
            }

    return {
        "valid": True,
        "reason": "CALIBRATED",
        "holdout_error_m": holdout_err,
        "matrix": h_mat.tolist(),
    }


def _rect_corners(
    cx: float, cy: float, length: float, width: float, heading_rad: float
) -> List[Tuple[float, float]]:
    hl = length * 0.5
    hw = width * 0.5
    c = math.cos(heading_rad)
    s = math.sin(heading_rad)
    local = [(hl, hw), (hl, -hw), (-hl, -hw), (-hl, hw)]
    return [(cx + lx * c - ly * s, cy + lx * s + ly * c) for lx, ly in local]


def _poly_area(poly: List[Tuple[float, float]]) -> float:
    if len(poly) < 3:
        return 0.0
    area = 0.0
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        area += x1 * y2 - x2 * y1
    return abs(area) * 0.5


def _sutherland_hodgman_clip(
    subject: List[Tuple[float, float]], clip: List[Tuple[float, float]]
) -> List[Tuple[float, float]]:
    """Exact 2D convex polygon intersection area for oriented bounding boxes."""

    def inside(p: Tuple[float, float], a: Tuple[float, float], b: Tuple[float, float]) -> bool:
        return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= -1e-9

    def intersect(
        p1: Tuple[float, float],
        p2: Tuple[float, float],
        a: Tuple[float, float],
        b: Tuple[float, float],
    ) -> Tuple[float, float]:
        dc = (a[0] - b[0], a[1] - b[1])
        dp = (p1[0] - p2[0], p1[1] - p2[1])
        n1 = a[0] * b[1] - a[1] * b[0]
        n2 = p1[0] * p2[1] - p1[1] * p2[0]
        denom = dc[0] * dp[1] - dc[1] * dp[0]
        if abs(denom) < 1e-12:
            return p2
        return ((n1 * dp[0] - n2 * dc[0]) / denom, (n1 * dp[1] - n2 * dc[1]) / denom)

    # Ensure clip is CCW
    signed = sum(
        clip[i][0] * clip[(i + 1) % len(clip)][1]
        - clip[(i + 1) % len(clip)][0] * clip[i][1]
        for i in range(len(clip))
    )
    clip_ccw = list(reversed(clip)) if signed < 0 else clip

    output = list(subject)
    for i in range(len(clip_ccw)):
        a = clip_ccw[i]
        b = clip_ccw[(i + 1) % len(clip_ccw)]
        if not output:
            return []
        inp = list(output)
        output = []
        s = inp[-1]
        for e in inp:
            if inside(e, a, b):
                if not inside(s, a, b):
                    output.append(intersect(s, e, a, b))
                output.append(e)
            elif inside(s, a, b):
                output.append(intersect(s, e, a, b))
            s = e
    return output


def _segments_intersect(
    p1: Tuple[float, float],
    p2: Tuple[float, float],
    q1: Tuple[float, float],
    q2: Tuple[float, float],
) -> bool:
    def ccw(a: Tuple[float, float], b: Tuple[float, float], c: Tuple[float, float]) -> float:
        return (c[1] - a[1]) * (b[0] - a[0]) - (b[1] - a[1]) * (c[0] - a[0])

    d1 = ccw(q1, q2, p1)
    d2 = ccw(q1, q2, p2)
    d3 = ccw(p1, p2, q1)
    d4 = ccw(p1, p2, q2)
    if ((d1 > 0 and d2 < 0) or (d1 < 0 and d2 > 0)) and (
        (d3 > 0 and d4 < 0) or (d3 < 0 and d4 > 0)
    ):
        return True
    return False


def _los_obstructed(
    driver_pos: Tuple[float, float],
    target_pos: Tuple[float, float],
    occluders: List[List[Tuple[float, float]]],
) -> bool:
    for poly in occluders:
        n = len(poly)
        if n < 3:
            continue
        for i in range(n):
            if _segments_intersect(driver_pos, target_pos, poly[i], poly[(i + 1) % n]):
                return True
    return False


class VacieEngine:
    """
    VACIE — Visibility-Aware Conflict Intelligence Engine.
    Evaluates timestamped site-metric tracks with planar calibration check,
    velocity history validity, simultaneous future occupancy overlap,
    2D line-of-sight occlusion, and experimental ranking R = 0.45T + 0.25O + 0.20V + 0.10U.
    """

    def __init__(self) -> None:
        self.consecutive_counts: Dict[str, int] = {}

    def reset_state(self) -> None:
        self.consecutive_counts = {}

    def evaluate(
        self,
        *,
        now_ms: int,
        calibration_valid: bool,
        actors: List[dict],
        occluders: Optional[List[dict]] = None,
        ego_id: str = "ego",
        policy_mode: str = "VACIE",
    ) -> dict:
        if not calibration_valid:
            self.consecutive_counts = {}
            return {
                "status": "UNAVAILABLE",
                "reason_codes": ["CALIBRATION_INVALID"],
                "advisory_state": "UNAVAILABLE",
                "candidates": [],
                "primary_candidate": None,
                "predicted_paths": {},
            }

        freshness_limit = int(VACIE_CONFIG["track_freshness_ms"])
        min_obs = int(VACIE_CONFIG["min_history_obs"])
        min_hist_ms = int(float(VACIE_CONFIG["min_history_s"]) * 1000)
        horizon_s = float(VACIE_CONFIG["horizon_s"])
        step_s = float(VACIE_CONFIG["step_s"])
        substeps = int(VACIE_CONFIG["substeps"])

        # Filter stale or invalid geometry tracks
        fresh_actors: List[dict] = []
        stale_reasons: List[str] = []
        for a in actors:
            age_ms = now_ms - int(a.get("timestamp_ms", now_ms))
            if age_ms > freshness_limit:
                stale_reasons.append("TRACKS_STALE")
                continue
            vals = (a.get("x", 0.0), a.get("y", 0.0), a.get("vx", 0.0), a.get("vy", 0.0))
            if any(not math.isfinite(float(v)) for v in vals):
                stale_reasons.append("INVALID_GEOMETRY")
                continue
            fresh_actors.append(a)

        if not fresh_actors:
            self.consecutive_counts = {}
            return {
                "status": "UNAVAILABLE",
                "reason_codes": list(dict.fromkeys(stale_reasons or ["NO_FRESH_TRACKS"])),
                "advisory_state": "UNAVAILABLE",
                "candidates": [],
                "primary_candidate": None,
                "predicted_paths": {},
            }

        ego = next((a for a in fresh_actors if a["actor_id"] == ego_id), fresh_actors[0])
        if len(fresh_actors) < 2:
            return {
                "status": "MONITORING",
                "reason_codes": ["INSUFFICIENT_ACTORS"],
                "advisory_state": "MONITORING",
                "candidates": [],
                "primary_candidate": None,
                "predicted_paths": {},
            }

        # Build predicted dashed paths for visualization
        predicted_paths: Dict[str, List[dict]] = {}
        taus = [round(i * (step_s / substeps), 3) for i in range(1, int(horizon_s / (step_s / substeps)) + 1)]
        for a in fresh_actors:
            pts = []
            for t in [round(k * step_s, 2) for k in range(0, int(horizon_s / step_s) + 1)]:
                pts.append(
                    {
                        "t": t,
                        "x": round(float(a["x"]) + float(a["vx"]) * t, 2),
                        "y": round(float(a["y"]) + float(a["vy"]) * t, 2),
                    }
                )
            predicted_paths[a["actor_id"]] = pts

        # Static + dynamic occluders
        static_polys: List[List[Tuple[float, float]]] = []
        for occ in occluders or []:
            if "polygon" in occ:
                static_polys.append([(float(p[0]), float(p[1])) for p in occ["polygon"]])

        candidates: List[dict] = []
        ego_obs_count = int(ego.get("obs_count", 5))
        ego_hist_ms = int(ego.get("history_ms", 1000))

        for target in fresh_actors:
            if target["actor_id"] == ego["actor_id"]:
                continue

            # Dynamic occluders exclude the pair (ego, target)
            pair_occluders = list(static_polys)
            for other in fresh_actors:
                if other["actor_id"] in (ego["actor_id"], target["actor_id"]):
                    continue
                if other.get("is_occluder", False) or other.get("type") in ("bus", "truck"):
                    other_hdg = math.atan2(float(other.get("vy", 0.0)), float(other.get("vx", 1.0))) if (
                        abs(float(other.get("vx", 0.0))) + abs(float(other.get("vy", 0.0))) > 0.1
                    ) else float(other.get("heading_rad", 0.0))
                    pair_occluders.append(
                        _rect_corners(
                            float(other["x"]),
                            float(other["y"]),
                            float(other.get("length_m", 8.5)),
                            float(other.get("width_m", 2.5)),
                            other_hdg,
                        )
                    )

            t_obs_count = int(target.get("obs_count", 5))
            t_hist_ms = int(target.get("history_ms", 1000))
            history_valid = (
                ego_obs_count >= min_obs
                and t_obs_count >= min_obs
                and ego_hist_ms >= min_hist_ms
                and t_hist_ms >= min_hist_ms
            )

            # Visibility deficit (2D LoS check at current time)
            visibility_unknown = bool(target.get("visibility_unknown", False))
            obstructed = _los_obstructed(
                (float(ego["x"]), float(ego["y"])),
                (float(target["x"]), float(target["y"])),
                pair_occluders,
            )
            vis_label = (
                "unknown"
                if visibility_unknown
                else "obstructed"
                if obstructed
                else "clear"
            )
            v_score = 0.5 if visibility_unknown else (1.0 if obstructed else 0.0)

            # Observer-only baseline emits only on obscured presence; presence-only on distance
            if policy_mode == "OBSERVER_ONLY":
                if not obstructed:
                    dist_now = math.hypot(
                        float(ego["x"]) - float(target["x"]),
                        float(ego["y"]) - float(target["y"]),
                    )
                    if dist_now < 14.0:
                        candidates.append(
                            {
                                "pair": f"{ego['actor_id']}-{target['actor_id']}",
                                "target_id": target["actor_id"],
                                "ttc_s": round(dist_now / max(1.0, math.hypot(float(ego["vx"]), float(ego["vy"]))), 2),
                                "overlap_ratio": 0.4,
                                "visibility": vis_label,
                                "rank": 0.55,
                                "qualified": True,
                                "severity": "caution",
                                "reason": "Visible proximity heuristic (observer-only baseline)",
                            }
                        )
                continue

            if not history_valid and policy_mode == "VACIE":
                continue

            # Swept simultaneous future occupancy overlap
            ego_unc = float(ego.get("uncertainty_m", 0.35))
            tgt_unc = float(target.get("uncertainty_m", 0.35))

            ego_hdg = float(
                ego.get(
                    "heading_rad",
                    math.atan2(float(ego["vy"]), float(ego["vx"]))
                    if abs(float(ego["vx"])) + abs(float(ego["vy"])) > 0.05
                    else 0.0,
                )
            )
            tgt_hdg = float(
                target.get(
                    "heading_rad",
                    math.atan2(float(target["vy"]), float(target["vx"]))
                    if abs(float(target["vx"])) + abs(float(target["vy"])) > 0.05
                    else 0.0,
                )
            )

            earliest_ttc: Optional[float] = None
            max_overlap_ratio = 0.0
            overlap_zone: Optional[List[Tuple[float, float]]] = None

            ego_l = float(ego.get("length_m", 4.2)) + ego_unc * 2.0
            ego_w = float(ego.get("width_m", 1.8)) + ego_unc * 2.0
            tgt_l = float(target.get("length_m", 2.1 if target.get("type") in ("motorcycle", "pedestrian") else 4.2)) + tgt_unc * 2.0
            tgt_w = float(target.get("width_m", 0.9 if target.get("type") in ("motorcycle", "pedestrian") else 1.8)) + tgt_unc * 2.0
            smaller_area = max(0.25, min(ego_l * ego_w, tgt_l * tgt_w))

            for tau in taus:
                ex = float(ego["x"]) + float(ego["vx"]) * tau
                ey = float(ego["y"]) + float(ego["vy"]) * tau
                tx = float(target["x"]) + float(target["vx"]) * tau
                ty = float(target["y"]) + float(target["vy"]) * tau

                # Quick bounding circle filter before polygon clip
                if math.hypot(ex - tx, ey - ty) > (ego_l + tgt_l):
                    continue

                poly_e = _rect_corners(ex, ey, ego_l, ego_w, ego_hdg)
                poly_t = _rect_corners(tx, ty, tgt_l, tgt_w, tgt_hdg)
                inter = _sutherland_hodgman_clip(poly_e, poly_t)
                area = _poly_area(inter)
                if area > 0.05:
                    if earliest_ttc is None:
                        earliest_ttc = tau
                        overlap_zone = inter
                    ratio = min(1.0, area / smaller_area)
                    if ratio > max_overlap_ratio:
                        max_overlap_ratio = ratio

            if earliest_ttc is None:
                # Reset consecutive streak if no overlap
                self.consecutive_counts[f"{ego['actor_id']}-{target['actor_id']}"] = 0
                continue

            t_comp = 1.0 - min(1.0, max(0.0, earliest_ttc / horizon_s))
            o_comp = max_overlap_ratio
            u_comp = (
                1.0
                if target.get("type") in ("pedestrian", "motorcycle", "cyclist")
                else 0.0
            )

            rank = (
                float(VACIE_CONFIG["weight_ttc"]) * t_comp
                + float(VACIE_CONFIG["weight_overlap"]) * o_comp
                + float(VACIE_CONFIG["weight_visibility"]) * v_score
                + float(VACIE_CONFIG["weight_vulnerable"]) * u_comp
            )
            rank = round(min(1.0, max(0.0, rank)), 3)

            pair_key = f"{ego['actor_id']}-{target['actor_id']}"
            is_urgent = (
                rank >= float(VACIE_CONFIG["urgent_threshold"])
                and earliest_ttc <= float(VACIE_CONFIG["urgent_ttc_s"])
            )
            is_caution = rank >= float(VACIE_CONFIG["caution_threshold"])

            streak = self.consecutive_counts.get(pair_key, 0) + 1
            self.consecutive_counts[pair_key] = streak

            # Require 2 consecutive samples, except urgent candidate may bypass wait
            qualified = (streak >= int(VACIE_CONFIG["required_consecutive"])) or is_urgent
            if policy_mode == "TRAJECTORY_ONLY":
                # Ignores visibility weighting
                rank = round(0.55 * t_comp + 0.35 * o_comp + 0.10 * u_comp, 3)
                is_urgent = rank >= 0.65 and earliest_ttc <= 1.5
                is_caution = rank >= 0.35
                qualified = True

            candidates.append(
                {
                    "pair": pair_key,
                    "target_id": target["actor_id"],
                    "target_type": target.get("type", "vehicle"),
                    "ttc_s": round(earliest_ttc, 2),
                    "overlap_ratio": round(max_overlap_ratio, 3),
                    "visibility": vis_label,
                    "components": {
                        "T": round(t_comp, 3),
                        "O": round(o_comp, 3),
                        "V": round(v_score, 3),
                        "U": round(u_comp, 3),
                    },
                    "rank": rank,
                    "qualified": qualified and (is_urgent or is_caution),
                    "severity": "urgent" if is_urgent else "caution" if is_caution else "none",
                    "overlap_zone": [
                        {"x": round(px, 2), "y": round(py, 2)} for px, py in (overlap_zone or [])
                    ],
                    "reason": (
                        f"Simultaneous occupancy overlap at TTC {earliest_ttc:.1f}s "
                        f"({vis_label} line-of-sight, R={rank:.2f})"
                    ),
                }
            )

        candidates.sort(key=lambda c: c["rank"], reverse=True)
        qualified_cands = [c for c in candidates if c["qualified"]]
        if qualified_cands:
            primary = qualified_cands[0]
            adv_state = "URGENT_CONFLICT" if primary["severity"] == "urgent" else "CAUTION"
        else:
            primary = candidates[0] if candidates else None
            adv_state = "MONITORING"

        return {
            "status": adv_state,
            "reason_codes": [primary["visibility"].upper() + "_CONFLICT"] if qualified_cands else ["NO_QUALIFYING_CONFLICT"],
            "advisory_state": adv_state,
            "candidates": candidates,
            "primary_candidate": primary,
            "predicted_paths": predicted_paths,
        }


vacie_engine = VacieEngine()
