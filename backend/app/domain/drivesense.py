import math
from typing import Dict, List, Optional, Tuple

from app.domain.contracts import DriveSenseEventOut, DriveSenseSample
from app.domain.policy_config import MOTION_CONFIG


class DriveSenseProcessor:
    """
    DriveSense IMU/GPS motion & behaviour intelligence processor.
    Applies stationary baseline calibration, mount validity checks, timestamp-gap
    rejection, 0.3s smoothing, sustained duration windows, and per-class cooldowns.
    """

    def __init__(self) -> None:
        self.last_emitted_ms: Dict[str, int] = {}

    def process_trace(
        self,
        samples: List[DriveSenseSample],
        *,
        calibrated: bool = True,
        reset_cooldown: bool = True,
    ) -> Tuple[List[DriveSenseEventOut], List[dict]]:
        if reset_cooldown:
            self.last_emitted_ms = {}

        if not samples:
            return [], []

        ordered = sorted(samples, key=lambda s: s.timestamp_ms)
        events: List[DriveSenseEventOut] = []
        processed_series: List[dict] = []

        # Baseline gravity estimate from first stationary window or default 9.81
        valid_az = [
            s.az_mps2
            for s in ordered[: min(10, len(ordered))]
            if math.isfinite(s.az_mps2)
        ]
        baseline_z = sum(valid_az) / len(valid_az) if valid_az else 9.81

        brake_start: Optional[int] = None
        brake_peak = 0.0
        accel_start: Optional[int] = None
        accel_peak = 0.0
        corner_start: Optional[int] = None
        corner_peak = 0.0
        last_valid_ts: Optional[int] = None

        ax_buf: List[Tuple[int, float]] = []
        ay_buf: List[Tuple[int, float]] = []
        window_ms = int(MOTION_CONFIG["filter_window_s"] * 1000)
        cooldown_ms = int(MOTION_CONFIG["cooldown_s"] * 1000)
        max_gap_ms = MOTION_CONFIG["max_gap_ms"]

        def can_emit(cat: str, ts_ms: int) -> bool:
            prev = self.last_emitted_ms.get(cat)
            if prev is None or (ts_ms - prev) >= cooldown_ms:
                self.last_emitted_ms[cat] = ts_ms
                return True
            return False

        for idx, s in enumerate(ordered):
            # Reject non-finite values
            vals = (s.ax_mps2, s.ay_mps2, s.az_mps2, s.gx_rad, s.gy_rad, s.gz_rad)
            if any(not math.isfinite(v) for v in vals):
                processed_series.append(
                    {
                        "timestamp_ms": s.timestamp_ms,
                        "ax_mps2": None,
                        "ay_mps2": None,
                        "speed_kmh": None,
                        "rejected_reason": "NONFINITE_INPUT",
                    }
                )
                brake_start = accel_start = corner_start = None
                continue

            # Reject excessive timestamp gaps
            if last_valid_ts is not None and (s.timestamp_ms - last_valid_ts) > max_gap_ms:
                brake_start = accel_start = corner_start = None
                ax_buf.clear()
                ay_buf.clear()
                events.append(
                    DriveSenseEventOut(
                        event_id=f"ds-gap-{s.timestamp_ms}",
                        category="AXIS_SUPPRESSED",
                        start_ms=last_valid_ts,
                        end_ms=s.timestamp_ms,
                        peak_value=float(s.timestamp_ms - last_valid_ts),
                        unit="ms",
                        quality_score=0.0,
                        cause_label="Timestamp gap exceeded 250ms; axis events suppressed",
                        suppressed=True,
                        reason_codes=["TIMESTAMP_GAP"],
                    )
                )

            last_valid_ts = s.timestamp_ms

            # Mount / calibration / vibration check suppresses axis-specific events
            if (
                not calibrated
                or not s.mount_valid
                or s.vibration_rms > MOTION_CONFIG["max_vibration_rms"]
            ):
                reason = (
                    "CALIBRATION_INVALID"
                    if not calibrated
                    else "MOUNT_INVALID"
                    if not s.mount_valid
                    else "EXCESSIVE_VIBRATION"
                )
                brake_start = accel_start = corner_start = None
                processed_series.append(
                    {
                        "timestamp_ms": s.timestamp_ms,
                        "ax_mps2": round(s.ax_mps2, 3),
                        "ay_mps2": round(s.ay_mps2, 3),
                        "speed_kmh": s.speed_kmh,
                        "suppressed_reason": reason,
                    }
                )
                if idx == 0 or (
                    events
                    and events[-1].reason_codes != [reason]
                ) or not events:
                    events.append(
                        DriveSenseEventOut(
                            event_id=f"ds-sup-{s.timestamp_ms}",
                            category="AXIS_SUPPRESSED",
                            start_ms=s.timestamp_ms,
                            end_ms=s.timestamp_ms,
                            peak_value=round(s.vibration_rms, 2),
                            unit="rms",
                            quality_score=0.2,
                            location_uncertainty_m=s.accuracy_m,
                            cause_label="Axis classification suppressed due to mount/calibration",
                            suppressed=True,
                            reason_codes=[reason],
                        )
                    )
                continue

            # Smooth over configured 0.3s window
            ax_buf = [(t, v) for (t, v) in ax_buf if (s.timestamp_ms - t) <= window_ms]
            ay_buf = [(t, v) for (t, v) in ay_buf if (s.timestamp_ms - t) <= window_ms]
            ax_buf.append((s.timestamp_ms, s.ax_mps2))
            ay_buf.append((s.timestamp_ms, s.ay_mps2))

            ax_smooth = sum(v for _, v in ax_buf) / len(ax_buf)
            ay_smooth = sum(v for _, v in ay_buf) / len(ay_buf)
            vert_delta = abs(s.az_mps2 - baseline_z)

            processed_series.append(
                {
                    "timestamp_ms": s.timestamp_ms,
                    "ax_mps2": round(ax_smooth, 3),
                    "ay_mps2": round(ay_smooth, 3),
                    "vert_delta_mps2": round(vert_delta, 3),
                    "gz_rad": round(s.gz_rad, 3),
                    "speed_kmh": s.speed_kmh,  # None if unavailable; never fabricated
                }
            )

            # 1. Harsh braking: ax <= -3.0 m/s2 for >= 0.4s
            if ax_smooth <= MOTION_CONFIG["harsh_braking_mps2"]:
                if brake_start is None:
                    brake_start = s.timestamp_ms
                    brake_peak = ax_smooth
                else:
                    brake_peak = min(brake_peak, ax_smooth)
                dur_s = (s.timestamp_ms - brake_start) / 1000.0
                if dur_s >= MOTION_CONFIG["harsh_braking_dur_s"] and can_emit(
                    "POSSIBLE_SUDDEN_BRAKING_ZONE", s.timestamp_ms
                ):
                    events.append(
                        DriveSenseEventOut(
                            event_id=f"ds-brk-{brake_start}",
                            category="POSSIBLE_SUDDEN_BRAKING_ZONE",
                            start_ms=brake_start,
                            end_ms=s.timestamp_ms,
                            peak_value=round(brake_peak, 2),
                            unit="m/s2",
                            quality_score=0.92 if s.accuracy_m and s.accuracy_m <= 20 else 0.72,
                            location_uncertainty_m=s.accuracy_m,
                            cause_label="Sustained longitudinal deceleration; physical cause unknown",
                            reason_codes=["SUSTAINED_DECEL"],
                            lat=s.lat,
                            lon=s.lon,
                            heading_deg=s.heading_deg,
                        )
                    )
            else:
                brake_start = None

            # 2. Rapid acceleration: ax >= 3.0 m/s2 for >= 0.4s
            if ax_smooth >= MOTION_CONFIG["rapid_accel_mps2"]:
                if accel_start is None:
                    accel_start = s.timestamp_ms
                    accel_peak = ax_smooth
                else:
                    accel_peak = max(accel_peak, ax_smooth)
                dur_s = (s.timestamp_ms - accel_start) / 1000.0
                if dur_s >= MOTION_CONFIG["rapid_accel_dur_s"] and can_emit(
                    "RAPID_ACCELERATION", s.timestamp_ms
                ):
                    events.append(
                        DriveSenseEventOut(
                            event_id=f"ds-acc-{accel_start}",
                            category="RAPID_ACCELERATION",
                            start_ms=accel_start,
                            end_ms=s.timestamp_ms,
                            peak_value=round(accel_peak, 2),
                            unit="m/s2",
                            quality_score=0.9,
                            location_uncertainty_m=s.accuracy_m,
                            cause_label="Sustained forward acceleration candidate",
                            reason_codes=["SUSTAINED_ACCEL"],
                            lat=s.lat,
                            lon=s.lon,
                            heading_deg=s.heading_deg,
                        )
                    )
            else:
                accel_start = None

            # 3. Cornering: |ay| >= 2.5 m/s2 for >= 0.5s (+ gyro corroboration if present)
            if abs(ay_smooth) >= MOTION_CONFIG["cornering_lat_mps2"]:
                if corner_start is None:
                    corner_start = s.timestamp_ms
                    corner_peak = abs(ay_smooth)
                else:
                    corner_peak = max(corner_peak, abs(ay_smooth))
                dur_s = (s.timestamp_ms - corner_start) / 1000.0
                if dur_s >= MOTION_CONFIG["cornering_dur_s"] and can_emit(
                    "CORNERING", s.timestamp_ms
                ):
                    events.append(
                        DriveSenseEventOut(
                            event_id=f"ds-crn-{corner_start}",
                            category="CORNERING",
                            start_ms=corner_start,
                            end_ms=s.timestamp_ms,
                            peak_value=round(corner_peak, 2),
                            unit="m/s2",
                            quality_score=0.88 if abs(s.gz_rad) >= 0.1 else 0.74,
                            location_uncertainty_m=s.accuracy_m,
                            cause_label="Sustained lateral acceleration candidate",
                            reason_codes=["SUSTAINED_LATERAL"],
                            lat=s.lat,
                            lon=s.lon,
                            heading_deg=s.heading_deg,
                        )
                    )
            else:
                corner_start = None

            # 4. Surface anomaly vertical transient
            if vert_delta >= MOTION_CONFIG["surface_vert_delta_mps2"] and can_emit(
                "RECURRING_SURFACE_ANOMALY", s.timestamp_ms
            ):
                events.append(
                    DriveSenseEventOut(
                        event_id=f"ds-srf-{s.timestamp_ms}",
                        category="RECURRING_SURFACE_ANOMALY",
                        start_ms=s.timestamp_ms,
                        end_ms=s.timestamp_ms,
                        peak_value=round(vert_delta, 2),
                        unit="m/s2",
                        quality_score=0.75,
                        location_uncertainty_m=s.accuracy_m,
                        cause_label="Vertical transient vs baseline; repeated independent evidence needed",
                        reason_codes=["VERTICAL_TRANSIENT"],
                        lat=s.lat,
                        lon=s.lon,
                        heading_deg=s.heading_deg,
                    )
                )

            # 5. Possible overspeed (only when valid speed & limit exist)
            if (
                s.speed_kmh is not None
                and s.speed_limit_kmh is not None
                and s.speed_kmh > (s.speed_limit_kmh + MOTION_CONFIG["overspeed_margin_kmh"])
                and can_emit("POSSIBLE_OVERSPEED", s.timestamp_ms)
            ):
                events.append(
                    DriveSenseEventOut(
                        event_id=f"ds-spd-{s.timestamp_ms}",
                        category="POSSIBLE_OVERSPEED",
                        start_ms=s.timestamp_ms,
                        end_ms=s.timestamp_ms,
                        peak_value=round(s.speed_kmh, 1),
                        unit="km/h",
                        quality_score=0.9,
                        location_uncertainty_m=s.accuracy_m,
                        cause_label=f"Measured speed exceeded limit ({s.speed_limit_kmh:.0f} km/h + margin)",
                        reason_codes=["SPEED_OVER_LIMIT"],
                        lat=s.lat,
                        lon=s.lon,
                        heading_deg=s.heading_deg,
                    )
                )

        return events, processed_series


drivesense_processor = DriveSenseProcessor()
