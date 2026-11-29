import json
import time
from typing import Dict, List, Optional

from sqlalchemy.orm import Session

from app.domain.contracts import Advisory, AdvisoryState, SourceMode
from app.domain.policy_config import ADVISORY_CONFIG, POLICY_VERSION
from app.storage.v1_models import V1Advisory


class AdvisoryArbitrator:
    """
    Unified advisory arbitration & expiration policy.
    Selects one primary alert per recipient using urgency, actionability and evidence;
    allows urgent conflict to interrupt lower caution; never emits conflicting Safe labels.
    """

    def __init__(self) -> None:
        self.last_advisory_by_scope: Dict[str, Advisory] = {}
        self.sequence = 1

    def next_seq(self) -> int:
        seq = self.sequence
        self.sequence += 1
        return seq

    def arbitrate(
        self,
        db: Optional[Session],
        *,
        recipient_scope: str,
        candidates: List[Advisory],
        network_connected: bool,
        now_ms: Optional[int] = None,
        run_id: Optional[str] = None,
    ) -> Advisory:
        ts = now_ms if now_ms is not None else int(time.time() * 1000)

        # Filter expired candidates
        valid = [c for c in candidates if c.expires_at_ms > ts]

        if not valid:
            # Check if previous active advisory expired cleanly
            prev = self.last_advisory_by_scope.get(recipient_scope)
            stale_cleared = bool(prev and prev.state != "MONITORING" and prev.expires_at_ms <= ts)
            state: AdvisoryState = "CONNECTION_LOST" if not network_connected else "MONITORING"
            msg = (
                "Cooperative link lost — no fresh peer reports; local cache rules apply."
                if not network_connected
                else "Monitoring active sources — no qualifying conflict or hazard alert."
            )
            neutral = Advisory(
                advisory_id=f"adv-mon-{recipient_scope}-{ts}",
                event_id="none",
                recipient_scope=recipient_scope,
                state=state,
                severity="neutral",
                message=msg,
                issued_at_ms=ts,
                expires_at_ms=ts + int(ADVISORY_CONFIG["caution_ttl_s"] * 1000),
                source_mode="SIMULATION",
                evidence_kind="NONE",
                evidence_ids=[],
                reason_codes=["CONNECTION_LOST"] if not network_connected else ["NO_QUALIFYING_ALERT"],
                revision=1,
                policy_version=POLICY_VERSION,
                run_id=run_id,
                stale_cleared=stale_cleared,
            )
            self.last_advisory_by_scope[recipient_scope] = neutral
            return neutral

        # Rank: URGENT_CONFLICT > CAUTION > UNAVAILABLE > MONITORING
        priority = {
            "URGENT_CONFLICT": 4,
            "CAUTION": 3,
            "UNAVAILABLE": 2,
            "CONNECTION_LOST": 1,
            "MONITORING": 0,
        }
        valid.sort(key=lambda c: (priority.get(c.state, 0), c.issued_at_ms), reverse=True)
        winner = valid[0]

        prev = self.last_advisory_by_scope.get(recipient_scope)
        if prev and prev.event_id == winner.event_id and prev.expires_at_ms > ts:
            winner.revision = prev.revision
        elif prev and prev.state == "URGENT_CONFLICT" and winner.state == "CAUTION" and prev.expires_at_ms > ts:
            # Do not downgrade active urgent conflict behind lower caution until expiry
            winner = prev

        self.last_advisory_by_scope[recipient_scope] = winner

        if db is not None:
            existing = (
                db.query(V1Advisory)
                .filter(V1Advisory.advisory_id == winner.advisory_id)
                .first()
            )
            if existing is None:
                db.add(
                    V1Advisory(
                        advisory_id=winner.advisory_id,
                        event_id=winner.event_id,
                        recipient_scope=winner.recipient_scope,
                        state=winner.state,
                        severity=winner.severity,
                        message=winner.message,
                        issued_at_ms=winner.issued_at_ms,
                        expires_at_ms=winner.expires_at_ms,
                        source_mode=winner.source_mode,
                        evidence_kind=winner.evidence_kind,
                        evidence_ids_json=json.dumps(winner.evidence_ids),
                        reason_codes_json=json.dumps(winner.reason_codes),
                        revision=winner.revision,
                        policy_version=winner.policy_version,
                        run_id=winner.run_id,
                    )
                )
                db.commit()

        return winner

    def expire_by_evidence_kind(self, evidence_kind: str) -> None:
        for scope, adv in list(self.last_advisory_by_scope.items()):
            if adv.evidence_kind == evidence_kind:
                del self.last_advisory_by_scope[scope]


advisory_arbitrator = AdvisoryArbitrator()
