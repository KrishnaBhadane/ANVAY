import time
from sqlalchemy import event

from database import Base, engine, SessionLocal
from app.storage import v1_models  # noqa: F401


@event.listens_for(engine, "connect")
def _set_sqlite_pragmas(dbapi_connection, _connection_record) -> None:
    cursor = dbapi_connection.cursor()
    try:
        cursor.execute("PRAGMA journal_mode=WAL;")
        cursor.execute("PRAGMA foreign_keys=ON;")
    except Exception:
        pass
    finally:
        cursor.close()


def init_v1_storage() -> None:
    """Create all v1 tables and ensure default opt-out consent rows exist."""
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        now_ms = int(time.time() * 1000)
        defaults = [
            ("motion", True, 24),
            ("location", True, 24),
            ("camera", False, 1),  # explicit consent required before face/camera capture
            ("retention", True, 24),
        ]
        for scope, granted, hours in defaults:
            existing = (
                db.query(v1_models.V1Consent)
                .filter(v1_models.V1Consent.scope == scope)
                .first()
            )
            if existing is None:
                db.add(
                    v1_models.V1Consent(
                        scope=scope,
                        granted=granted,
                        retention_hours=hours,
                        updated_at_ms=now_ms,
                    )
                )
        db.commit()
    finally:
        db.close()
