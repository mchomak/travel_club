"""Safe inspection and bounded retention of historical trip documents."""

import argparse
import json
import logging
from datetime import datetime

from sqlalchemy import delete, exists, func, select, text

from app.config import get_settings
from app.db import SessionLocal, engine
from app.models import Trip, TripOperationReceipt, TripRevision, TripRevisionSnapshot
from app.trip_history import detailed_history_cutoff

SCHEMA_REVISION = "d71b6a6c9042"
LOCK_ID = 7412600341
BATCH_SIZE = 100
log = logging.getLogger(__name__)


def retention_dry_run(db, transaction_time: datetime):
    cutoff = detailed_history_cutoff(transaction_time)
    report = {}
    for name, model in (("trip_revisions", TripRevision),
                        ("trip_revision_snapshots", TripRevisionSnapshot)):
        count, size = db.execute(select(
            func.count(), func.coalesce(func.sum(func.pg_column_size(model.data)), 0),
        ).where(model.created_at < cutoff)).one()
        report[name] = {"count": count, "bytes": int(size)}
    by_kind = {}
    for kind in ("export", "backup"):
        count, size = db.execute(select(
            func.count(),
            func.coalesce(func.sum(func.pg_column_size(TripRevisionSnapshot.data)), 0),
        ).where(TripRevisionSnapshot.created_at < cutoff, TripRevisionSnapshot.kind == kind)).one()
        by_kind[kind] = {"count": count, "bytes": int(size)}
    report["trip_revision_snapshots"]["by_kind"] = by_kind
    return report


def verify_schema(db):
    revisions = db.execute(text("SELECT version_num FROM alembic_version")).scalars().all()
    if revisions != [SCHEMA_REVISION]:
        raise RuntimeError("History retention requires the expected database schema")


def run_retention(*, dry_run=True, scheduled=False, _test_time=None):
    if _test_time is not None and get_settings().app_env != "test":
        raise RuntimeError("A fixed retention clock is only available in tests")
    if not dry_run and not get_settings().history_retention_enabled:
        raise RuntimeError("History retention is disabled")
    # A dedicated connection owns the session advisory lock across batch commits.
    with engine.connect() as connection:
        if not connection.scalar(text("SELECT pg_try_advisory_lock(:key)"), {"key": LOCK_ID}):
            return {"status": "locked"}
        connection.commit()
        try:
            with SessionLocal(bind=connection) as db:
                verify_schema(db)
                now = _test_time or db.scalar(select(func.transaction_timestamp()))
                if scheduled:
                    last = db.scalar(text(
                        "SELECT last_completed_at FROM trip_history_retention_schedule WHERE id = 1"
                    ))
                    if last is not None and (now - last).total_seconds() < 86400:
                        db.rollback()
                        return {"status": "not_due"}
                report = retention_dry_run(db, now)
                cutoff = detailed_history_cutoff(now)
                db.commit()
                if dry_run:
                    return {"status": "dry_run", "cutoff": cutoff.isoformat(), **report}
                matching_receipt = exists(select(TripOperationReceipt.trip_id).where(
                    TripOperationReceipt.trip_id == TripRevision.trip_id,
                    TripOperationReceipt.created_by == TripRevision.created_by,
                    TripOperationReceipt.operation_id == TripRevision.operation_id,
                    TripOperationReceipt.trip_version == TripRevision.trip_version,
                    TripOperationReceipt.request_digest == TripRevision.request_digest,
                ))
                if db.scalar(select(exists().where(
                    TripRevision.created_at < cutoff, TripRevision.operation_id.is_not(None),
                    ~matching_receipt,
                ))):
                    raise RuntimeError("Missing or inconsistent operation receipt")
                db.commit()
                for model in (TripRevision, TripRevisionSnapshot):
                    while True:
                        # Lock the parent before reading or deleting, in the same order as PUT.
                        trip_id = db.scalar(select(model.trip_id).where(
                            model.created_at < cutoff
                        ).order_by(model.trip_id).limit(1))
                        if trip_id is None:
                            db.rollback()
                            break
                        db.execute(select(Trip.id).where(Trip.id == trip_id).with_for_update())
                        rows = db.scalars(select(model).where(
                            model.trip_id == trip_id, model.created_at < cutoff,
                        ).order_by(model.created_at, model.id).limit(BATCH_SIZE)).all()
                        if model is TripRevision:
                            for row in rows:
                                if row.operation_id is not None:
                                    receipt = db.get(TripOperationReceipt, (
                                        row.trip_id, row.created_by, row.operation_id,
                                    ))
                                    if (receipt is None or receipt.trip_version != row.trip_version
                                            or receipt.request_digest != row.request_digest):
                                        raise RuntimeError(
                                            "Missing or inconsistent operation receipt"
                                        )
                        ids = [row.id for row in rows]
                        if ids:
                            db.execute(delete(model).where(
                                model.id.in_(ids), model.created_at < cutoff
                            ))
                        db.commit()
                if scheduled:
                    db.execute(text(
                        "INSERT INTO trip_history_retention_schedule (id, last_completed_at) "
                        "VALUES (1, transaction_timestamp()) ON CONFLICT (id) DO UPDATE SET "
                        "last_completed_at = EXCLUDED.last_completed_at"
                    ))
                    db.commit()
                return {"status": "complete", "cutoff": cutoff.isoformat(), **report}
        finally:
            connection.rollback()
            connection.execute(text("SELECT pg_advisory_unlock(:key)"), {"key": LOCK_ID})
            connection.commit()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--execute", action="store_true", help="Delete eligible detailed history")
    args = parser.parse_args()
    print(json.dumps(run_retention(dry_run=not args.execute)))


if __name__ == "__main__":
    main()
