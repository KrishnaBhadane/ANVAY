import json
import math
import time
from typing import Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.domain.contracts import RiskPassport, SourceMode
from app.domain.policy_config import POLICY_VERSION, ROADMEMORY_CONFIG
from app.storage.v1_models import V1Passport, V1PassportEvidence

# Bundled offline synthetic road corridors (WGS84 local demo geometry)
SYNTHETIC_SEGMENTS: List[dict] = [
    {
        "segment_id": "SEG-NB-01",
        "name": "Northbound Arterial — Approach",
        "direction_deg": 0.0,
        "start": (18.5200, 73.8560),
        "end": (18.5250, 73.8560),
    },
    {
        "segment_id": "SEG-SB-01",
        "name": "Southbound Arterial — Opposite Lane",
        "direction_deg": 180.0,
        "start": (18.5250, 73.8563),
        "end": (18.5200, 73.8563),
    },
    {
        "segment_id": "SEG-EB-02",
        "name": "Eastbound Cross Corridor",
        "direction_deg": 90.0,
        "start": (18.5225, 73.8535),
        "end": (18.5225, 73.8585),
    },
    {
        "segment_id": "SEG-PARALLEL-AMBIG",
        "name": "Ambiguous Parallel Service Road",
        "direction_deg": 0.0,
        "start": (18.5200, 73.85608),
        "end": (18.5250, 73.85608),
    },
]


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dl = math.radians(lon2 - lon1)
    y = math.sin(dl) * math.cos(p2)
    x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return (math.degrees(math.atan2(y, x)) + 360.0) % 360.0


def angular_diff_deg(a: float, b: float) -> float:
    d = abs((a - b) % 360.0)
    return 360.0 - d if d > 180.0 else d


def _point_to_segment_distance_m(
    lat: float, lon: float, s_lat: float, s_lon: float, e_lat: float, e_lon: float
) -> float:
    mid_lat = math.radians((s_lat + e_lat) * 0.5)
    m_per_lat = 111132.0
    m_per_lon = 111320.0 * max(0.2, math.cos(mid_lat))
    px = (lon - s_lon) * m_per_lon
    py = (lat - s_lat) * m_per_lat
    ex = (e_lon - s_lon) * m_per_lon
    ey = (e_lat - s_lat) * m_per_lat
    len_sq = ex * ex + ey * ey
    if len_sq <= 1e-6:
        return math.hypot(px, py)
    t = max(0.0, min(1.0, (px * ex + py * ey) / len_sq))
    return math.hypot(px - t * ex, py - t * ey)


class RoadMemoryEngine:
    """
    RoadMemory Risk Passport lifecycle, clustering, corroboration, TTL expiry,
    and strict directional recipient relevance matching.
    """

    def match_segment(
        self,
        lat: float,
        lon: float,
        heading_deg: float,
        accuracy_m: float,
        preferred_segment_id: Optional[str] = None,
    ) -> Tuple[Optional[str], List[str]]:
        if accuracy_m > float(ROADMEMORY_CONFIG["max_demo_location_error_m"]):
            return None, ["POSITION_INACCURATE"]

        if preferred_segment_id:
            for seg in SYNTHETIC_SEGMENTS:
                if seg["segment_id"] == preferred_segment_id:
                    if angular_diff_deg(heading_deg, seg["direction_deg"]) <= float(
                        ROADMEMORY_CONFIG["heading_tolerance_deg"]
                    ):
                        return preferred_segment_id, []
                    return None, ["HEADING_MISMATCH"]

        candidates: List[Tuple[str, float]] = []
        for seg in SYNTHETIC_SEGMENTS:
            if seg["segment_id"] == "SEG-PARALLEL-AMBIG":
                continue
            if angular_diff_deg(heading_deg, seg["direction_deg"]) > float(
                ROADMEMORY_CONFIG["heading_tolerance_deg"]
            ):
                continue
            d = _point_to_segment_distance_m(
                lat, lon, seg["start"][0], seg["start"][1], seg["end"][0], seg["end"][1]
            )
            if d <= 25.0:
                candidates.append((seg["segment_id"], d))

        if not candidates:
            # Allow synthetic corridor fallback only if accuracy is high
            return "SEG-NB-01" if angular_diff_deg(heading_deg, 0.0) <= 45.0 else (
                "SEG-SB-01" if angular_diff_deg(heading_deg, 180.0) <= 45.0 else "SEG-EB-02"
            ), []

        candidates.sort(key=lambda item: item[1])
        if len(candidates) >= 2 and abs(candidates[0][1] - candidates[1][1]) < 4.0:
            return None, ["SEGMENT_AMBIGUOUS"]

        return candidates[0][0], []

    def ttl_for_category(self, category: str) -> int:
        ttl_map = ROADMEMORY_CONFIG["ttl_seconds"]
        assert isinstance(ttl_map, dict)
        return int(ttl_map.get(category, 120))

    def _recompute_passport(
        self, db: Session, passport: V1Passport, now_ms: int
    ) -> None:
        evidences = (
            db.query(V1PassportEvidence)
            .filter(V1PassportEvidence.passport_id == passport.passport_id)
            .all()
        )
        tau_s = float(self.ttl_for_category(passport.category))
        group_max_weight: Dict[str, float] = {}
        for ev in evidences:
            age_s = max(0.0, (now_ms - ev.observed_at_ms) / 1000.0)
            freshness = math.exp(-age_s / max(1.0, tau_s))
            w = ev.weight * freshness
            prev = group_max_weight.get(ev.source_group, 0.0)
            if w > prev:
                group_max_weight[ev.source_group] = w

        support_target = float(ROADMEMORY_CONFIG["support_target"])
        rank = min(1.0, sum(group_max_weight.values()) / max(0.1, support_target))
        if passport.disputed:
            rank = max(0.0, rank - float(ROADMEMORY_CONFIG["dispute_penalty"]))

        passport.independent_source_count = len(group_max_weight)
        passport.confidence_rank = round(rank, 3)

        if now_ms >= passport.expires_at_ms:
            passport.status = "EXPIRED"
        elif passport.disputed:
            passport.status = "DISPUTED"
        elif (
            passport.independent_source_count
            >= int(ROADMEMORY_CONFIG["corroboration_min_groups"])
            and passport.confidence_rank
            >= float(ROADMEMORY_CONFIG["corroboration_rank_threshold"])
        ):
            passport.status = "CORROBORATED"
        else:
            passport.status = "CANDIDATE"

    def ingest_observation(
        self,
        db: Session,
        *,
        evidence_id: str,
        category: str,
        lat: float,
        lon: float,
        heading_deg: float,
        accuracy_m: float,
        source_group: str,
        source_mode: SourceMode,
        observed_at_ms: int,
        source_quality: float = 0.85,
        segment_id: Optional[str] = None,
        run_id: Optional[str] = None,
        disputed: bool = False,
    ) -> Tuple[Optional[RiskPassport], List[str]]:
        matched_seg, seg_reasons = self.match_segment(
            lat, lon, heading_deg, accuracy_m, preferred_segment_id=segment_id
        )
        if matched_seg is None:
            return None, seg_reasons

        ttl_ms = self.ttl_for_category(category) * 1000
        # Never ingest observations already past TTL
        now_ms = observed_at_ms
        loc_quality = max(0.2, min(1.0, 1.0 - (accuracy_m / 30.0)))
        base_weight = max(0.1, min(1.0, source_quality * loc_quality))

        # Cluster compatible active passports
        window_ms = int(float(ROADMEMORY_CONFIG["event_window_s"]) * 1000)
        radius_m = float(ROADMEMORY_CONFIG["cluster_radius_m"])
        heading_tol = float(ROADMEMORY_CONFIG["heading_tolerance_deg"])

        candidates = (
            db.query(V1Passport)
            .filter(
                V1Passport.category == category,
                V1Passport.segment_id == matched_seg,
                V1Passport.expires_at_ms > observed_at_ms,
                V1Passport.status != "RESOLVED",
            )
            .all()
        )

        target: Optional[V1Passport] = None
        for cand in candidates:
            if abs(observed_at_ms - cand.last_seen_ms) > window_ms:
                continue
            if angular_diff_deg(heading_deg, cand.direction) > heading_tol:
                continue
            if haversine_m(lat, lon, cand.lat, cand.lon) <= radius_m:
                target = cand
                break

        if target is None:
            pid = f"rp-{category.lower()[:6]}-{observed_at_ms}-{len(candidates)+1}"
            target = V1Passport(
                passport_id=pid,
                category=category,
                segment_id=matched_seg,
                direction=heading_deg % 360.0,
                lat=lat,
                lon=lon,
                accuracy_m=accuracy_m,
                source_mode=source_mode,
                independent_source_count=0,
                confidence_rank=0.0,
                severity="warning",
                status="CANDIDATE",
                first_seen_ms=observed_at_ms,
                last_seen_ms=observed_at_ms,
                expires_at_ms=observed_at_ms + ttl_ms,
                reason_codes_json=json.dumps(["SINGLE_SOURCE_CANDIDATE"]),
                revision=1,
                policy_version=POLICY_VERSION,
                run_id=run_id,
                disputed=disputed,
            )
            db.add(target)
            db.flush()
        else:
            target.last_seen_ms = max(target.last_seen_ms, observed_at_ms)
            if disputed:
                target.disputed = True
            target.revision += 1
            # Extend TTL only from newer observation timestamp, never on read/duplicate
            existing_ev = (
                db.query(V1PassportEvidence)
                .filter(
                    V1PassportEvidence.passport_id == target.passport_id,
                    V1PassportEvidence.evidence_id == evidence_id,
                )
                .first()
            )
            if existing_ev is None:
                target.expires_at_ms = max(target.expires_at_ms, observed_at_ms + ttl_ms)

        # Idempotent link for (passport_id, evidence_id)
        existing_link = (
            db.query(V1PassportEvidence)
            .filter(
                V1PassportEvidence.passport_id == target.passport_id,
                V1PassportEvidence.evidence_id == evidence_id,
            )
            .first()
        )
        if existing_link is None:
            db.add(
                V1PassportEvidence(
                    passport_id=target.passport_id,
                    evidence_id=evidence_id,
                    source_group=source_group,
                    weight=base_weight,
                    observed_at_ms=observed_at_ms,
                )
            )
            db.flush()

        self._recompute_passport(db, target, now_ms)
        db.commit()
        db.refresh(target)
        return self.to_schema(db, target), []

    def evaluate_recipient_relevance(
        self,
        db: Session,
        *,
        recipient_id: str,
        lat: float,
        lon: float,
        heading_deg: float,
        accuracy_m: float,
        now_ms: int,
        segment_id: Optional[str] = None,
        run_id: Optional[str] = None,
    ) -> dict:
        max_err = float(ROADMEMORY_CONFIG["max_demo_location_error_m"])
        lookahead_m = float(ROADMEMORY_CONFIG["lookahead_m"])
        heading_tol = float(ROADMEMORY_CONFIG["heading_tolerance_deg"])
        min_rank = float(ROADMEMORY_CONFIG["candidate_caution_min_rank"])

        query = db.query(V1Passport)
        if run_id is not None:
            query = query.filter((V1Passport.run_id == run_id) | (V1Passport.run_id.is_(None)))
        passports = query.all()

        delivered: List[dict] = []
        suppressed: List[dict] = []

        rec_seg, rec_seg_reasons = self.match_segment(
            lat, lon, heading_deg, accuracy_m, preferred_segment_id=segment_id
        )

        for p in passports:
            # Refresh expiry status without extending TTL
            if now_ms >= p.expires_at_ms and p.status != "EXPIRED":
                p.status = "EXPIRED"
                db.add(p)

            reasons: List[str] = []
            if p.status == "EXPIRED" or now_ms >= p.expires_at_ms:
                reasons.append("EXPIRED")
            if p.status == "DISPUTED" or p.disputed:
                reasons.append("DISPUTED")
            if p.status == "RESOLVED":
                reasons.append("RESOLVED")
            if accuracy_m > max_err:
                reasons.append("POSITION_INACCURATE")
            if rec_seg is None:
                reasons.extend(rec_seg_reasons or ["SEGMENT_AMBIGUOUS"])
            elif p.segment_id != rec_seg:
                # Check if opposite direction vs unrelated segment
                if angular_diff_deg(heading_deg, p.direction) > heading_tol:
                    reasons.append("OPPOSITE_DIRECTION")
                else:
                    reasons.append("DIFFERENT_SEGMENT")
            else:
                if angular_diff_deg(heading_deg, p.direction) > heading_tol:
                    reasons.append("OPPOSITE_DIRECTION")

            dist_m = haversine_m(lat, lon, p.lat, p.lon)
            if dist_m > lookahead_m:
                reasons.append("OUT_OF_LOOKAHEAD")

            # Ahead check using bearing vs heading
            if dist_m > 1.0:
                brg = bearing_deg(lat, lon, p.lat, p.lon)
                if angular_diff_deg(heading_deg, brg) > 90.0:
                    reasons.append("BEHIND_RECIPIENT")

            if p.confidence_rank < min_rank:
                reasons.append("LOW_CONFIDENCE")

            if reasons:
                suppressed.append(
                    {
                        "passport_id": p.passport_id,
                        "recipient_id": recipient_id,
                        "category": p.category,
                        "status": p.status,
                        "distance_m": round(dist_m, 1),
                        "reason_codes": list(dict.fromkeys(reasons)),
                    }
                )
            else:
                delivered.append(
                    {
                        "passport_id": p.passport_id,
                        "recipient_id": recipient_id,
                        "category": p.category,
                        "status": p.status,
                        "confidence_rank": p.confidence_rank,
                        "independent_source_count": p.independent_source_count,
                        "distance_m": round(dist_m, 1),
                        "expires_at_ms": p.expires_at_ms,
                        "source_mode": p.source_mode,
                        "message": (
                            f"Reported candidate ({p.category.replace('_', ' ').lower()}) {round(dist_m)}m ahead — cause unknown"
                            if p.status == "CANDIDATE"
                            else f"Corroborated {p.category.replace('_', ' ').lower()} {round(dist_m)}m ahead"
                        ),
                    }
                )

        db.commit()
        return {
            "recipient_id": recipient_id,
            "segment_id": rec_seg,
            "evaluated_at_ms": now_ms,
            "delivered": delivered,
            "suppressed": suppressed,
        }

    def to_schema(self, db: Session, p: V1Passport) -> RiskPassport:
        ev_rows = (
            db.query(V1PassportEvidence)
            .filter(V1PassportEvidence.passport_id == p.passport_id)
            .all()
        )
        return RiskPassport(
            passport_id=p.passport_id,
            category=p.category,
            segment_id=p.segment_id,
            direction=p.direction,
            lat=p.lat,
            lon=p.lon,
            accuracy_m=p.accuracy_m,
            source_mode=p.source_mode,  # type: ignore[arg-type]
            evidence_ids=[e.evidence_id for e in ev_rows],
            independent_source_count=p.independent_source_count,
            confidence_rank=p.confidence_rank,
            severity=p.severity,  # type: ignore[arg-type]
            status=p.status,  # type: ignore[arg-type]
            first_seen_ms=p.first_seen_ms,
            last_seen_ms=p.last_seen_ms,
            expires_at_ms=p.expires_at_ms,
            reason_codes=json.loads(p.reason_codes_json or "[]"),
            revision=p.revision,
            policy_version=p.policy_version,
            run_id=p.run_id,
            disputed=bool(p.disputed),
        )


roadmemory_engine = RoadMemoryEngine()
