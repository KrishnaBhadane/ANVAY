import copy
import random
import uuid
from typing import Dict, List, Optional

from app.domain.arise import AriseCapabilityEngine
from app.domain.contracts import DriveSenseSample
from app.domain.drivesense import DriveSenseProcessor
from app.domain.policy_config import POLICY_VERSION
from app.domain.roadmemory import RoadMemoryEngine
from app.domain.vacie import VacieEngine

SCENARIO_CATALOG: List[dict] = [
    {
        "fixture_id": "no-camera-braking",
        "fixture_version": "1.0",
        "name": "No-Camera Cooperative Braking",
        "family": "Connect + DriveSense + RoadMemory",
        "description": "Phone IMU trace from client A triggers candidate passport; upstream B receives caution while opposite C is suppressed.",
        "default_seed": 101,
        "duration_ms": 12000,
        "step_ms": 200,
        "params": {
            "recipient_b_heading": 0.0,
            "recipient_b_lat": 18.5215,
            "recipient_c_heading": 180.0,
            "network_online": True,
        },
        "truth_events": [
            {"category": "POSSIBLE_SUDDEN_BRAKING_ZONE", "start_ms": 1400, "end_ms": 2200, "recipient_b_should_warn": True, "recipient_c_should_warn": False}
        ],
    },
    {
        "fixture_id": "mixed-urban-junction",
        "fixture_version": "1.0",
        "name": "Bus Occlusion & Approaching Motorcycle (VACIE)",
        "family": "VACIE",
        "description": "Stopped transit bus blocks line-of-sight to approaching motorcycle entering junction overlap zone.",
        "default_seed": 202,
        "duration_ms": 6000,
        "step_ms": 200,
        "params": {
            "ego_speed_mps": 9.0,
            "moto_speed_mps": 11.0,
            "bus_occluder": True,
            "camera_calibrated": True,
            "camera_online": True,
        },
        "truth_events": [
            {"category": "HIDDEN_CONFLICT", "conflict_time_ms": 2600, "should_warn": True}
        ],
    },
    {
        "fixture_id": "safe-crossing",
        "fixture_version": "1.0",
        "name": "Harmless Timed Crossing (Different Times)",
        "family": "VACIE",
        "description": "Paths intersect spatially, but ego passes junction well before cross-traffic arrives; must suppress false conflict.",
        "default_seed": 303,
        "duration_ms": 6000,
        "step_ms": 200,
        "params": {
            "ego_speed_mps": 12.0,
            "cross_speed_mps": 4.0,
            "camera_calibrated": True,
            "camera_online": True,
        },
        "truth_events": [],
    },
    {
        "fixture_id": "rural-hazard",
        "fixture_version": "1.0",
        "name": "Rural Hazard Cache & TTL Expiry",
        "family": "RoadMemory",
        "description": "Cached candidate warning remains valid offline before TTL and clears automatically once TTL expires.",
        "default_seed": 404,
        "duration_ms": 70000,
        "step_ms": 1000,
        "params": {
            "network_online": False,
            "ttl_s": 60,
        },
        "truth_events": [
            {"category": "POSSIBLE_SUDDEN_BRAKING_ZONE", "expires_at_ms": 61000}
        ],
    },
    {
        "fixture_id": "fault-injection",
        "fixture_version": "1.0",
        "name": "ARISE Source-Loss & Recovery Faults",
        "family": "ARISE",
        "description": "Drops camera and network mid-run to verify VACIE clears while local IMU motion and cached warnings persist.",
        "default_seed": 505,
        "duration_ms": 5000,
        "step_ms": 200,
        "params": {
            "camera_online": True,
            "gps_online": True,
            "imu_online": True,
            "network_online": True,
            "camera_calibrated": True,
        },
        "truth_events": [
            {"fault": "CAMERA_LOSS", "at_ms": 1600, "vacie_must_clear": True}
        ],
    },
]


class ScenarioRunState:
    def __init__(
        self,
        run_id: str,
        fixture: dict,
        seed: int,
        playback_rate: float,
        params: dict,
    ) -> None:
        self.run_id = run_id
        self.fixture = copy.deepcopy(fixture)
        self.seed = seed
        self.playback_rate = playback_rate
        self.params = copy.deepcopy(params)
        self.status: str = "RUNNING"
        self.sim_time_ms: int = 0
        self.rng = random.Random(seed)
        self.arise = AriseCapabilityEngine()
        self.drivesense = DriveSenseProcessor()
        self.vacie = VacieEngine()
        self.decisions: List[dict] = []
        self.observations: List[dict] = []
        self.current_snapshot: dict = {}
        self.step()  # initial t=0 evaluation

    def step(self, delta_ms: Optional[int] = None) -> dict:
        if self.status in ("PAUSED", "STOPPED"):
            return self.current_snapshot

        step_ms = delta_ms if delta_ms is not None else int(self.fixture["step_ms"])
        if len(self.decisions) > 0:
            self.sim_time_ms = min(int(self.fixture["duration_ms"]), self.sim_time_ms + step_ms)

        t_s = self.sim_time_ms / 1000.0
        fid = self.fixture["fixture_id"]

        # Apply fault injection or parameter-driven source availability
        cam_on = bool(self.params.get("camera_online", fid in ("mixed-urban-junction", "safe-crossing", "fault-injection")))
        if fid == "fault-injection" and self.sim_time_ms >= 1600:
            cam_on = False
        cal_ok = bool(self.params.get("camera_calibrated", True))
        net_on = bool(self.params.get("network_online", True))
        imu_on = bool(self.params.get("imu_online", True))
        gps_on = bool(self.params.get("gps_online", True))

        self.arise.update_source("camera", present=cam_on, calibration_valid=cal_ok, timestamp_ms=self.sim_time_ms)
        self.arise.update_source("network", present=net_on, timestamp_ms=self.sim_time_ms)
        self.arise.update_source("imu", present=imu_on, timestamp_ms=self.sim_time_ms)
        self.arise.update_source("gps", present=gps_on, accuracy_m=6.0, timestamp_ms=self.sim_time_ms)
        cap_state = self.arise.evaluate(now_ms=self.sim_time_ms)

        decision: dict = {
            "sim_time_ms": self.sim_time_ms,
            "run_id": self.run_id,
            "source_mode": "SIMULATION",
            "policy_version": POLICY_VERSION,
            "advisory_state": "MONITORING",
            "reason_codes": [],
        }

        actors: List[dict] = []
        occluders: List[dict] = []
        vacie_out: Optional[dict] = None

        if fid in ("mixed-urban-junction", "safe-crossing", "fault-injection"):
            ego_v = float(self.params.get("ego_speed_mps", 9.0))
            if fid == "safe-crossing":
                cross_v = float(self.params.get("cross_speed_mps", 4.0))
                ego_y = -18.0 + ego_v * t_s
                moto_x = 18.0 - cross_v * t_s
                actors = [
                    {"actor_id": "ego", "type": "car", "x": 0.0, "y": ego_y, "vx": 0.0, "vy": ego_v, "timestamp_ms": self.sim_time_ms, "obs_count": 5, "history_ms": 1000, "heading_rad": math.pi / 2},
                    {"actor_id": "moto-2", "type": "motorcycle", "x": moto_x, "y": 4.0, "vx": -cross_v, "vy": 0.0, "timestamp_ms": self.sim_time_ms, "obs_count": 5, "history_ms": 1000, "heading_rad": math.pi},
                ]
            else:
                moto_v = float(self.params.get("moto_speed_mps", 11.0))
                ego_y = -24.0 + ego_v * t_s
                moto_x = 28.5 - moto_v * t_s
                actors = [
                    {"actor_id": "ego", "type": "car", "x": 0.0, "y": ego_y, "vx": 0.0, "vy": ego_v, "timestamp_ms": self.sim_time_ms, "obs_count": 5, "history_ms": 1000, "heading_rad": math.pi / 2},
                    {"actor_id": "moto-1", "type": "motorcycle", "x": moto_x, "y": 0.0, "vx": -moto_v, "vy": 0.0, "timestamp_ms": self.sim_time_ms, "obs_count": 5, "history_ms": 1000, "heading_rad": math.pi},
                ]
                if self.params.get("bus_occluder", True):
                    actors.append(
                        {"actor_id": "bus-occ", "type": "bus", "is_occluder": True, "x": 4.8, "y": -5.5, "vx": 0.0, "vy": 0.0, "length_m": 8.5, "width_m": 2.6, "timestamp_ms": self.sim_time_ms, "obs_count": 5, "history_ms": 1000, "heading_rad": math.pi / 2}
                    )

            vacie_out = self.vacie.evaluate(
                now_ms=self.sim_time_ms,
                calibration_valid=cam_on and cal_ok,
                actors=actors,
                occluders=occluders,
            )
            decision["advisory_state"] = vacie_out["advisory_state"]
            decision["reason_codes"] = vacie_out["reason_codes"]

        elif fid == "no-camera-braking":
            # Deterministic braking window 1400..2200ms
            in_brake = 1400 <= self.sim_time_ms <= 2200
            noise = self.rng.uniform(-0.15, 0.15)
            sample = DriveSenseSample(
                timestamp_ms=self.sim_time_ms,
                ax_mps2=(-4.4 + noise) if in_brake else (0.1 + noise),
                ay_mps2=0.1,
                az_mps2=9.81,
                speed_kmh=32.0 if in_brake else 48.0,
                lat=18.5226,
                lon=73.8560,
                heading_deg=0.0,
                accuracy_m=6.0,
            )
            self.observations.append(sample.model_dump())
            # Evaluate accumulated window
            ev_samples = [DriveSenseSample(**o) for o in self.observations]
            ev_list, _ = self.drivesense.process_trace(ev_samples, calibrated=True, reset_cooldown=True)
            b_head = float(self.params.get("recipient_b_heading", 0.0))
            has_brake = any(e.category == "POSSIBLE_SUDDEN_BRAKING_ZONE" for e in ev_list)
            heading_ok = abs((b_head - 0.0) % 360.0) <= 45.0 or abs((b_head - 360.0)) <= 45.0
            if has_brake and heading_ok and net_on:
                decision["advisory_state"] = "CAUTION"
                decision["reason_codes"] = ["POSSIBLE_SUDDEN_BRAKING_ZONE", "DIRECTION_MATCHED"]
            elif has_brake and not heading_ok:
                decision["advisory_state"] = "MONITORING"
                decision["reason_codes"] = ["OPPOSITE_DIRECTION_SUPPRESSED"]

        elif fid == "rural-hazard":
            ttl_ms = int(self.params.get("ttl_s", 60)) * 1000
            if self.sim_time_ms < ttl_ms:
                decision["advisory_state"] = "CAUTION"
                decision["reason_codes"] = ["CACHED_VALID_UNEXPIRED"]
            else:
                decision["advisory_state"] = "MONITORING"
                decision["reason_codes"] = ["CACHE_EXPIRED"]

        self.decisions.append(decision)
        self.decisions = self.decisions[-120:]

        self.current_snapshot = {
            "run_id": self.run_id,
            "fixture_id": fid,
            "fixture_version": self.fixture["fixture_version"],
            "name": self.fixture["name"],
            "seed": self.seed,
            "status": self.status,
            "sim_time_ms": self.sim_time_ms,
            "duration_ms": self.fixture["duration_ms"],
            "source_mode": "SIMULATION",
            "policy_version": POLICY_VERSION,
            "params": self.params,
            "capabilities": [c.model_dump() for c in cap_state["capabilities"]],
            "sources": [s.model_dump() for s in cap_state["sources"]],
            "actors": actors,
            "vacie": vacie_out,
            "decision": decision,
            "truth": self.fixture["truth_events"],
            "timeline": self.decisions[-25:],
        }
        return self.current_snapshot


import math  # noqa: E402


class ScenarioLabManager:
    def __init__(self) -> None:
        self.runs: Dict[str, ScenarioRunState] = {}
        self.counter = 1

    def list_fixtures(self) -> List[dict]:
        return SCENARIO_CATALOG

    def start_run(
        self,
        fixture_id: str,
        seed: Optional[int] = None,
        playback_rate: float = 1.0,
        params: Optional[dict] = None,
    ) -> ScenarioRunState:
        fixture = next((f for f in SCENARIO_CATALOG if f["fixture_id"] == fixture_id), None)
        if fixture is None:
            raise KeyError(f"Unknown fixture: {fixture_id}")
        used_seed = seed if seed is not None else int(fixture["default_seed"])
        merged_params = copy.deepcopy(fixture["params"])
        if params:
            merged_params.update(params)

        run_id = f"run-{fixture_id[:6]}-{used_seed}-{uuid.uuid4().hex[:6]}"
        self.counter += 1
        state = ScenarioRunState(
            run_id=run_id,
            fixture=fixture,
            seed=used_seed,
            playback_rate=playback_rate,
            params=merged_params,
        )
        self.runs[run_id] = state
        return state

    def control_run(self, run_id: str, action: str, params: Optional[dict] = None) -> dict:
        if run_id not in self.runs:
            raise KeyError(f"Unknown run_id: {run_id}")
        run = self.runs[run_id]

        if params:
            run.params.update(params)

        if action == "pause":
            run.status = "PAUSED"
            run.current_snapshot["status"] = "PAUSED"
        elif action == "resume":
            run.status = "RUNNING"
            run.current_snapshot["status"] = "RUNNING"
        elif action == "stop":
            run.status = "STOPPED"
            run.current_snapshot["status"] = "STOPPED"
        elif action == "reset":
            restarted = ScenarioRunState(
                run_id=run.run_id,
                fixture=run.fixture,
                seed=run.seed,
                playback_rate=run.playback_rate,
                params=run.params,
            )
            self.runs[run_id] = restarted
            return restarted.current_snapshot
        elif action == "step":
            prev_status = run.status
            run.status = "RUNNING"
            snap = run.step()
            run.status = prev_status
            return snap
        elif action == "tick":
            if run.status == "RUNNING":
                return run.step()

        return run.current_snapshot


scenario_lab = ScenarioLabManager()
