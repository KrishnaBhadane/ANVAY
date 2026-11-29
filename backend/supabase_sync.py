import json
import os
from pathlib import Path
from typing import Any, Dict, List
import urllib.error
import urllib.request

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env")

REQUIRED_TABLES = [
    "vehicles",
    "traffic_events",
    "driver_alerts",
    "lane_violations",
    "safety_warnings",
]


class SupabaseRestClient:
    """Zero-dependency HTTPS client syncing ANVAY tables to Supabase when provisioned."""

    def __init__(self) -> None:
        self.url = os.getenv("SUPABASE_URL", "").rstrip("/")
        self.key = os.getenv("SUPABASE_SECRET_KEY", "")
        self.configured = bool(self.url and self.key)

    def _headers(self, prefer: str = "return=minimal") -> Dict[str, str]:
        return {
            "apikey": self.key,
            "Authorization": f"Bearer {self.key}",
            "Content-Type": "application/json",
            "Prefer": prefer,
        }

    def check_status(self) -> Dict[str, Any]:
        if not self.configured:
            return {"connected": False, "tables_ready": False, "missing_tables": REQUIRED_TABLES}
        req = urllib.request.Request(
            f"{self.url}/rest/v1/",
            headers=self._headers(),
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                spec = json.loads(resp.read().decode("utf-8"))
                paths = set(spec.get("paths", {}).keys())
                missing = [t for t in REQUIRED_TABLES if f"/{t}" not in paths]
                return {
                    "connected": resp.status == 200,
                    "tables_ready": len(missing) == 0,
                    "missing_tables": missing,
                }
        except Exception:
            return {"connected": False, "tables_ready": False, "missing_tables": REQUIRED_TABLES}

    def insert_rows(self, table: str, rows: List[Dict[str, Any]]) -> bool:
        if not self.configured or not rows:
            return False
        body = json.dumps(rows).encode("utf-8")
        req = urllib.request.Request(
            f"{self.url}/rest/v1/{table}",
            data=body,
            headers=self._headers(),
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return 200 <= resp.status < 300
        except urllib.error.HTTPError:
            return False
        except Exception:
            return False

    def upsert_vehicles(self, rows: List[Dict[str, Any]]) -> bool:
        if not self.configured or not rows:
            return False
        body = json.dumps(rows).encode("utf-8")
        req = urllib.request.Request(
            f"{self.url}/rest/v1/vehicles?on_conflict=vehicle_code",
            data=body,
            headers=self._headers("resolution=merge-duplicates,return=minimal"),
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return 200 <= resp.status < 300
        except Exception:
            return False


supabase_client = SupabaseRestClient()
