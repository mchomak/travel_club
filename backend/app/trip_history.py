"""Version checks and immutable, editable trip revisions. Callers lock the parent trip."""

from datetime import datetime, timedelta
from hashlib import sha256
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select

from app.models import Trip, TripOperationReceipt, TripRevision, User
from app.schemas import TripInput, TripUpdate


def detailed_history_cutoff(transaction_time: datetime) -> datetime:
    """Inclusive boundary for the future retention policy; no cleanup is performed."""
    if transaction_time.tzinfo is None or transaction_time.utcoffset() != timedelta(0):
        raise ValueError("transaction_time must be UTC-aware")
    return transaction_time - timedelta(days=21)


def require_version(current: int, expected: int | None):
    if expected is not None and current != expected:
        raise HTTPException(
            409,
            {
                "code": "VERSION_CONFLICT",
                "message": "Поездка изменена в другой вкладке. Перечитайте её",
                "details": {"current_version": current},
            },
        )


def request_digest(payload: TripUpdate, confirmed: bool) -> str:
    # Exclude default factories (notably UUIDs) and preserve omissions in legacy requests.
    body = payload.model_dump_json(exclude_unset=True)
    return sha256(f"{confirmed}:{body}".encode()).hexdigest()


def find_operation(db, trip_id: UUID, user_id: UUID, operation_id: UUID):
    return db.scalar(select(TripOperationReceipt).where(
        TripOperationReceipt.trip_id == trip_id,
        TripOperationReceipt.created_by == user_id,
        TripOperationReceipt.operation_id == operation_id,
    ))


def operation_revision(db, receipt: TripOperationReceipt):
    return db.scalar(select(TripRevision).where(
        TripRevision.trip_id == receipt.trip_id,
        TripRevision.trip_version == receipt.trip_version,
    ))


def revision(
    trip: Trip, payload: TripInput, author: UUID | None,
    operation_id: UUID | None = None, digest: str | None = None,
) -> TripRevision:
    # TripInput contains only editable fields. Uploaded day photos are referenced by ID
    # and retained by their trip FK even after the live day is replaced or removed.
    return TripRevision(
        trip_id=trip.id, trip_version=trip.version, created_by=author, created_at=trip.updated_at,
        data=payload.model_dump(mode="json"), operation_id=operation_id, request_digest=digest,
    )


def list_revisions(db, trip_id: UUID):
    # Avoid fetching or deserializing any of the unbounded document history.
    return db.execute(
        select(TripRevision.id, TripRevision.trip_version, TripRevision.created_at,
               TripRevision.created_by, User.login.label("author"))
        .outerjoin(User, User.id == TripRevision.created_by)
        .where(TripRevision.trip_id == trip_id)
        .order_by(TripRevision.trip_version.desc())
    ).mappings().all()
