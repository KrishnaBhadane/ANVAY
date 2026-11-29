import hashlib
import json
from typing import Dict

POLICY_VERSION = "anvay-policy-v1.0.0"
SCHEMA_VERSION = "2.0"

MOTION_CONFIG: Dict[str, float] = {
    "target_hz": 40.0,
    "filter_window_s": 0.3,
    "cooldown_s": 3.0,
    "max_gap_ms": 250.0,
    "harsh_braking_mps2": -3.0,
    "harsh_braking_dur_s": 0.4,
    "rapid_accel_mps2": 3.0,
    "rapid_accel_dur_s": 0.4,
    "cornering_lat_mps2": 2.5,
    "cornering_dur_s": 0.5,
    "surface_vert_delta_mps2": 3.2,
    "overspeed_margin_kmh": 5.0,
    "max_vibration_rms": 12.0,
}

ROADMEMORY_CONFIG: Dict[str, object] = {
    "cluster_radius_m": 30.0,
    "event_window_s": 120.0,
    "heading_tolerance_deg": 45.0,
    "max_demo_location_error_m": 20.0,
    "lookahead_m": 200.0,
    "support_target": 2.0,
    "corroboration_min_groups": 2,
    "corroboration_rank_threshold": 0.6,
    "candidate_caution_min_rank": 0.3,
    "dispute_penalty": 0.5,
    "ttl_seconds": {
        "POSSIBLE_SUDDEN_BRAKING_ZONE": 60,
        "TEMPORARY_OBSTRUCTION": 300,
        "RECURRING_SURFACE_ANOMALY": 86400,
        "CONGESTION_OBSERVATION": 120,
    },
}

VACIE_CONFIG: Dict[str, object] = {
    "horizon_s": 3.0,
    "step_s": 0.2,
    "substeps": 4,
    "track_freshness_ms": 500,
    "caution_threshold": 0.35,
    "urgent_threshold": 0.65,
    "urgent_ttc_s": 1.5,
    "weight_ttc": 0.45,
    "weight_overlap": 0.25,
    "weight_visibility": 0.20,
    "weight_vulnerable": 0.10,
    "min_history_obs": 3,
    "min_history_s": 0.5,
    "required_consecutive": 2,
    "max_homography_holdout_error_m": 0.65,
}

TRANSPORT_CONFIG: Dict[str, float] = {
    "heartbeat_s": 5.0,
    "disconnect_timeout_s": 15.0,
    "max_observations_per_batch": 100.0,
    "clock_skew_max_ms": 5000.0,
}

ADVISORY_CONFIG: Dict[str, float] = {
    "cooldown_s": 3.0,
    "caution_ttl_s": 15.0,
    "urgent_ttl_s": 8.0,
}


def get_policy_snapshot() -> Dict[str, object]:
    return {
        "policy_version": POLICY_VERSION,
        "schema_version": SCHEMA_VERSION,
        "motion": MOTION_CONFIG,
        "roadmemory": ROADMEMORY_CONFIG,
        "vacie": VACIE_CONFIG,
        "transport": TRANSPORT_CONFIG,
        "advisory": ADVISORY_CONFIG,
    }


def get_policy_hash() -> str:
    raw = json.dumps(get_policy_snapshot(), sort_keys=True).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:12]
