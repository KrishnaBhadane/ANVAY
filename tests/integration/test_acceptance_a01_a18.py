import uuid
from fastapi.testclient import TestClient

from main import app


def test_a04_a05_a06_a07_a14_connect_and_roadmemory_flow():
    with TestClient(app) as client:
        # Clean demo state first
        purge = client.delete("/api/v1/data/purge")
        assert purge.status_code == 200

        # A01: health endpoints
        assert client.get("/api/health").status_code == 200
        assert client.get("/api/v1/health").status_code == 200

        # A04: Client A submits same UUID observation twice -> idempotent, count remains 1
        obs_id = f"obs-{uuid.uuid4().hex[:8]}"
        ts = 1_800_000_000_000
        payload = {
            "observations": [
                {
                    "schema_version": "2.0",
                    "observation_id": obs_id,
                    "source_id": "client-A-imu",
                    "source_mode": "REPLAY",
                    "source_kind": "IMU",
                    "observed_at_utc_ms": ts,
                    "received_at_utc_ms": ts,
                    "sequence": 1,
                    "coordinate_frame": "VEHICLE",
                    "quality": {"freshness_ms": 20, "accuracy_m": 6.0, "mount_valid": True},
                    "payload": {
                        "category": "POSSIBLE_SUDDEN_BRAKING_ZONE",
                        "lat": 18.5225,
                        "lon": 73.8560,
                        "heading_deg": 0.0,
                        "segment_id": "SEG-NB-01",
                        "summary": "Sustained harsh braking candidate",
                    },
                    "provenance": {"origin": "client-A", "source_group": "group-A", "version": "1.0"},
                }
            ]
        }

        r1 = client.post("/api/v1/observations/batch", json=payload)
        assert r1.status_code == 200
        assert obs_id in r1.json()["accepted_ids"]

        r2 = client.post("/api/v1/observations/batch", json=payload)
        assert r2.status_code == 200
        assert obs_id in r2.json()["duplicate_ids"]

        passports = client.get("/api/v1/passports", params={"now_ms": ts + 1000}).json()
        assert len(passports) == 1
        assert passports[0]["independent_source_count"] == 1
        assert passports[0]["status"] == "CANDIDATE"

        # A05: Upstream B (120m behind on SEG-NB-01, heading 0) receives caution; C (opposite 180) suppressed
        client.post(
            "/api/v1/recipients/recipient-B/position",
            json={
                "recipient_id": "recipient-B",
                "lat": 18.5214,
                "lon": 73.8560,
                "heading_deg": 0.0,
                "accuracy_m": 6.0,
                "segment_id": "SEG-NB-01",
                "observed_at_utc_ms": ts + 2000,
            },
        )
        adv_b = client.get("/api/v1/advisories", params={"recipient_id": "recipient-B", "now_ms": ts + 2000}).json()
        assert adv_b["primary_advisory"]["state"] == "CAUTION"
        assert len(adv_b["delivered"]) == 1

        client.post(
            "/api/v1/recipients/recipient-C/position",
            json={
                "recipient_id": "recipient-C",
                "lat": 18.5214,
                "lon": 73.8563,
                "heading_deg": 180.0,
                "accuracy_m": 6.0,
                "segment_id": "SEG-SB-01",
                "observed_at_utc_ms": ts + 2000,
            },
        )
        adv_c = client.get("/api/v1/advisories", params={"recipient_id": "recipient-C", "now_ms": ts + 2000}).json()
        assert adv_c["primary_advisory"]["state"] == "MONITORING"
        assert len(adv_c["delivered"]) == 0
        assert "OPPOSITE_DIRECTION" in adv_c["suppressed"][0]["reason_codes"]

        # A06: Poor GPS accuracy (> 20m) suppresses directional alert
        client.post(
            "/api/v1/recipients/recipient-B/position",
            json={
                "recipient_id": "recipient-B",
                "lat": 18.5214,
                "lon": 73.8560,
                "heading_deg": 0.0,
                "accuracy_m": 45.0,
                "segment_id": "SEG-NB-01",
                "observed_at_utc_ms": ts + 3000,
            },
        )
        adv_poor = client.get("/api/v1/advisories", params={"recipient_id": "recipient-B", "now_ms": ts + 3000}).json()
        assert adv_poor["primary_advisory"]["state"] == "MONITORING"
        assert "POSITION_INACCURATE" in adv_poor["suppressed"][0]["reason_codes"]

        # A07: Advance beyond 60s TTL -> expired alert cleared and does not return
        client.post(
            "/api/v1/recipients/recipient-B/position",
            json={
                "recipient_id": "recipient-B",
                "lat": 18.5214,
                "lon": 73.8560,
                "heading_deg": 0.0,
                "accuracy_m": 6.0,
                "segment_id": "SEG-NB-01",
                "observed_at_utc_ms": ts + 65000,
            },
        )
        adv_exp = client.get("/api/v1/advisories", params={"recipient_id": "recipient-B", "now_ms": ts + 65000}).json()
        assert adv_exp["primary_advisory"]["state"] == "MONITORING"
        assert "EXPIRED" in adv_exp["suppressed"][0]["reason_codes"]

        # A14: Error codes for invalid schema & missing resources
        assert client.get("/api/v1/events/nonexistent-id").status_code == 404
        assert client.post("/api/v1/drivesense/process", json={"samples": []}).status_code == 422

        # Clean up test records
        client.delete("/api/v1/data/purge")


def test_a10_a13_a15_a16_calibration_ws_scenarios_benchmarks():
    with TestClient(app) as client:
        # A10: Planar homography calibration validation (valid & degenerate)
        cal_ok = client.post(
            "/api/v1/calibrations",
            json={
                "source_id": "vision-cam-01",
                "source_kind": "CAMERA",
                "image_points": [[100, 100], [400, 100], [420, 320], [80, 320]],
                "site_points": [[0, 0], [10, 0], [10, 10], [0, 10]],
                "holdout_image_points": [[250, 210]],
                "holdout_site_points": [[5.0, 5.0]],
            },
        )
        assert cal_ok.status_code == 200
        assert cal_ok.json()["valid"] is True

        cal_bad = client.post(
            "/api/v1/calibrations",
            json={
                "source_id": "vision-cam-01",
                "source_kind": "CAMERA",
                "image_points": [[10, 10], [10, 10], [10, 10], [10, 10]],
                "site_points": [[0, 0], [10, 0], [10, 10], [0, 10]],
            },
        )
        assert cal_bad.status_code == 200
        assert cal_bad.json()["valid"] is False

        # A15: Deterministic Scenario Lab runs + lifecycle controls
        catalog = client.get("/api/v1/scenarios").json()
        assert len(catalog) >= 5
        run_a = client.post(
            "/api/v1/runs",
            json={"fixture_id": "mixed-urban-junction", "seed": 202, "playback_rate": 1.0},
        ).json()
        run_b = client.post(
            "/api/v1/runs",
            json={"fixture_id": "mixed-urban-junction", "seed": 202, "playback_rate": 1.0},
        ).json()
        assert run_a["decision"]["advisory_state"] == run_b["decision"]["advisory_state"]
        stepped = client.post(f"/api/v1/runs/{run_a['run_id']}/control", json={"action": "step"}).json()
        assert stepped["sim_time_ms"] > run_a["sim_time_ms"]
        paused = client.post(f"/api/v1/runs/{run_a['run_id']}/control", json={"action": "pause"}).json()
        assert paused["status"] == "PAUSED"
        resumed = client.post(f"/api/v1/runs/{run_a['run_id']}/control", json={"action": "resume"}).json()
        assert resumed["status"] == "RUNNING"
        reset_s = client.post(f"/api/v1/runs/{run_a['run_id']}/control", json={"action": "reset"}).json()
        assert reset_s["sim_time_ms"] == 0
        stopped = client.post(f"/api/v1/runs/{run_a['run_id']}/control", json={"action": "stop"}).json()
        assert stopped["status"] == "STOPPED"

        # A16: Benchmarks real metrics + export CSV/JSON
        bench = client.post(
            "/api/v1/benchmarks",
            json={"family": "VACIE", "seed_start": 1000, "case_limit": 20},
        ).json()
        assert bench["status"] == "COMPLETED"
        assert bench["metrics"]["tp"] >= 8
        assert bench["metrics"]["fp"] == 0
        csv_res = client.get(f"/api/v1/reports/{bench['benchmark_id']}/export?format=csv")
        assert csv_res.status_code == 200
        assert "tp,fp,fn,precision,recall,f1" in csv_res.text
        json_res = client.get(f"/api/v1/reports/{bench['benchmark_id']}/export?format=json")
        assert json_res.status_code == 200

        # Policy & Consent endpoints
        assert client.get("/api/v1/policy").status_code == 200
        assert isinstance(client.get("/api/v1/consents").json(), list)

        # A13: WebSocket v2 handshake & initial envelope
        with client.websocket_connect("/ws/v2/state?session_id=test") as ws:
            msg = ws.receive_json()
            assert msg["schema_version"] == "2.0"
            assert msg["type"] == "SNAPSHOT"
            ws.send_text("ping")
            hb = ws.receive_json()
            assert hb["type"] == "HEARTBEAT"

        with client.websocket_connect("/ws/v2/advisories?recipient_id=recipient-B") as ws:
            msg = ws.receive_json()
            assert msg["schema_version"] == "2.0"
            assert msg["type"] == "ADVISORY_SNAPSHOT"

        client.delete("/api/v1/data/purge")
