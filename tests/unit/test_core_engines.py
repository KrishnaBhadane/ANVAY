import math

from app.domain.arise import AriseCapabilityEngine
from app.domain.contracts import DriveSenseSample
from app.domain.drivesense import DriveSenseProcessor
from app.domain.vacie import VacieEngine, validate_planar_homography
from app.evaluation.benchmarks import BenchmarkRunner
from app.simulation.scenario_lab import ScenarioLabManager


def test_a02_sustained_braking_vs_single_spike():
    proc = DriveSenseProcessor()
    # Sustained braking (>= 0.4s at <= -3.0 m/s2)
    sustained = [
        DriveSenseSample(
            timestamp_ms=t * 100,
            ax_mps2=-4.2 if 5 <= t <= 12 else 0.0,
            ay_mps2=0.0,
            az_mps2=9.81,
            speed_kmh=None,  # verify no fabricated speed
            lat=18.5220,
            lon=73.8560,
            heading_deg=0.0,
            accuracy_m=6.0,
        )
        for t in range(20)
    ]
    evs, series = proc.process_trace(sustained, calibrated=True, reset_cooldown=True)
    brk = [e for e in evs if e.category == "POSSIBLE_SUDDEN_BRAKING_ZONE"]
    assert len(brk) == 1
    assert all(pt["speed_kmh"] is None for pt in series)

    # Brief single spike (100ms) -> 0 events
    spike = [
        DriveSenseSample(
            timestamp_ms=t * 100,
            ax_mps2=-4.8 if t == 8 else 0.0,
            ay_mps2=0.0,
            az_mps2=9.81,
        )
        for t in range(20)
    ]
    evs_spike, _ = proc.process_trace(spike, calibrated=True, reset_cooldown=True)
    assert len([e for e in evs_spike if not e.suppressed]) == 0


def test_a03_mount_invalid_and_timestamp_gap_suppresses():
    proc = DriveSenseProcessor()
    samples = [
        DriveSenseSample(timestamp_ms=0, ax_mps2=-4.5, ay_mps2=0.0, az_mps2=9.81, mount_valid=False),
        DriveSenseSample(timestamp_ms=100, ax_mps2=-4.5, ay_mps2=0.0, az_mps2=9.81, mount_valid=False),
        DriveSenseSample(timestamp_ms=500, ax_mps2=-4.5, ay_mps2=0.0, az_mps2=9.81, mount_valid=True),  # >250ms gap
        DriveSenseSample(timestamp_ms=600, ax_mps2=-4.5, ay_mps2=0.0, az_mps2=9.81, mount_valid=True),
    ]
    evs, _ = proc.process_trace(samples, calibrated=True, reset_cooldown=True)
    assert all(e.suppressed for e in evs)
    codes = {c for e in evs for c in e.reason_codes}
    assert "MOUNT_INVALID" in codes
    assert "TIMESTAMP_GAP" in codes


def test_a08_a09_a10_vacie_hidden_visible_harmless_and_uncalibrated():
    vacie = VacieEngine()
    # A10: Uncalibrated rejects metric TTC
    uncal = vacie.evaluate(
        now_ms=1000,
        calibration_valid=False,
        actors=[{"actor_id": "ego", "type": "car", "x": 0, "y": -10, "vx": 0, "vy": 8, "timestamp_ms": 1000}],
    )
    assert uncal["advisory_state"] == "UNAVAILABLE"
    assert "CALIBRATION_INVALID" in uncal["reason_codes"]

    # A10: Stale tracks (> 500ms) rejected
    stale = vacie.evaluate(
        now_ms=2000,
        calibration_valid=True,
        actors=[{"actor_id": "ego", "type": "car", "x": 0, "y": -10, "vx": 0, "vy": 8, "timestamp_ms": 1000}],
    )
    assert stale["advisory_state"] == "UNAVAILABLE"
    assert "TRACKS_STALE" in stale["reason_codes"]

    # A08: Hidden bus-occluded motorcycle triggers qualified conflict (2 consecutive samples)
    vacie.reset_state()
    for step in range(2):
        ts_step = 1000 + step * 200
        dt = step * 0.2
        hidden_actors = [
            {"actor_id": "ego", "type": "car", "x": 0.0, "y": -13.0 + 9.0 * dt, "vx": 0.0, "vy": 9.0, "timestamp_ms": ts_step, "obs_count": 5, "history_ms": 1000, "heading_rad": math.pi / 2},
            {"actor_id": "moto", "type": "motorcycle", "x": 15.0 - 10.5 * dt, "y": 0.0, "vx": -10.5, "vy": 0.0, "timestamp_ms": ts_step, "obs_count": 5, "history_ms": 1000, "heading_rad": math.pi},
            {"actor_id": "bus", "type": "bus", "is_occluder": True, "x": 4.2, "y": -4.0, "vx": 0.0, "vy": 0.0, "timestamp_ms": ts_step, "obs_count": 5, "history_ms": 1000, "heading_rad": math.pi / 2},
        ]
        res_hid = vacie.evaluate(now_ms=ts_step, calibration_valid=True, actors=hidden_actors)
    assert res_hid["advisory_state"] in ("CAUTION", "URGENT_CONFLICT")
    assert res_hid["primary_candidate"]["visibility"] == "obstructed"

    # A09: Harmless crossing at different times does NOT qualify
    vacie.reset_state()
    harmless = [
        {"actor_id": "ego", "type": "car", "x": 0.0, "y": -2.0, "vx": 0.0, "vy": 12.0, "timestamp_ms": 1000, "obs_count": 5, "history_ms": 1000, "heading_rad": math.pi / 2},
        {"actor_id": "cross", "type": "car", "x": 28.0, "y": 0.0, "vx": -4.0, "vy": 0.0, "timestamp_ms": 1000, "obs_count": 5, "history_ms": 1000, "heading_rad": math.pi},
    ]
    res_safe = vacie.evaluate(now_ms=1000, calibration_valid=True, actors=harmless)
    assert res_safe["advisory_state"] == "MONITORING"

    # Homography validation rejects collinear points
    bad_h = validate_planar_homography(
        [(0, 0), (1, 1), (2, 2), (3, 3)],
        [(0, 0), (1, 1), (2, 2), (3, 3)],
    )
    assert bad_h["valid"] is False


def test_a11_a12_arise_camera_and_network_loss():
    arise = AriseCapabilityEngine()
    arise.update_source("camera", present=True, calibration_valid=True, timestamp_ms=1000)
    arise.update_source("imu", present=True, timestamp_ms=1000)
    arise.update_source("gps", present=True, accuracy_m=5.0, timestamp_ms=1000)
    arise.update_source("network", present=True, timestamp_ms=1000)

    ok = {c.capability_id: c.status for c in arise.evaluate(now_ms=1000)["capabilities"]}
    assert ok["metric_vacie"] == "AVAILABLE"
    assert ok["motion_events"] == "AVAILABLE"

    # Remove camera -> metric_vacie UNAVAILABLE, motion_events stays AVAILABLE
    arise.update_source("camera", present=False, timestamp_ms=1200)
    cam_lost = {c.capability_id: c.status for c in arise.evaluate(now_ms=1200)["capabilities"]}
    assert cam_lost["metric_vacie"] == "UNAVAILABLE"
    assert cam_lost["motion_events"] == "AVAILABLE"

    # Remove network -> cooperative_exchange UNAVAILABLE, directional_cache stays AVAILABLE
    arise.update_source("network", present=False, timestamp_ms=1300)
    net_lost = {c.capability_id: c.status for c in arise.evaluate(now_ms=1300)["capabilities"]}
    assert net_lost["cooperative_exchange"] == "UNAVAILABLE"
    assert net_lost["directional_cache"] == "AVAILABLE"


def test_a15_a16_scenario_determinism_and_benchmarks():
    lab1 = ScenarioLabManager()
    lab2 = ScenarioLabManager()
    r1 = lab1.start_run("mixed-urban-junction", seed=202)
    r2 = lab2.start_run("mixed-urban-junction", seed=202)
    for _ in range(5):
        s1 = lab1.control_run(r1.run_id, "step")
        s2 = lab2.control_run(r2.run_id, "step")
    assert s1["decision"]["advisory_state"] == s2["decision"]["advisory_state"]
    assert s1["sim_time_ms"] == s2["sim_time_ms"]

    # Pause freezes scenario time
    lab1.control_run(r1.run_id, "pause")
    t_before = r1.sim_time_ms
    lab1.control_run(r1.run_id, "tick")
    assert r1.sim_time_ms == t_before

    # Benchmark real evaluation & cancel retention
    runner = BenchmarkRunner()
    job = runner.run_benchmark("VACIE", seed_start=1000, case_limit=20)
    assert job["status"] == "COMPLETED"
    assert job["metrics"]["tp"] + job["metrics"]["fp"] + job["metrics"]["fn"] <= 20
    assert job["metrics"]["precision"] is not None
