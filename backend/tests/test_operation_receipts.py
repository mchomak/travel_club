from uuid import uuid4

from tests.test_trips import authenticated as authenticated_fixture
from tests.test_trips import create_trip

authenticated = authenticated_fixture


def test_missing_operation_is_distinct_from_missing_trip(authenticated):
    trip = create_trip(authenticated)
    missing = authenticated.get(f"/api/trips/{trip['id']}/operations/{uuid4()}")
    assert missing.status_code == 404
    assert missing.json()["code"] == "OPERATION_NOT_FOUND"
    missing_trip = authenticated.get(f"/api/trips/{uuid4()}/operations/{uuid4()}")
    assert missing_trip.status_code == 404
    assert missing_trip.json()["code"] != "OPERATION_NOT_FOUND"


def test_expired_receipt_is_safe_for_legacy_and_opted_in_clients(authenticated, admin, db):
    from app.models import TripOperationReceipt
    from app.schemas import TripUpdate
    from app.trip_history import request_digest
    from tests.test_auth import HEADERS
    from tests.test_trips import editable

    trip = create_trip(authenticated)
    operation = uuid4()
    payload = editable(trip)
    db.add(TripOperationReceipt(
        trip_id=trip["id"], created_by=admin.id, operation_id=operation,
        trip_version=2, request_digest=request_digest(TripUpdate(**payload), False),
    ))
    db.flush()
    path = f"/api/trips/{trip['id']}"
    receipt = f"{path}/operations/{operation}"
    old = authenticated.get(receipt)
    assert old.status_code == 410
    assert old.json()["code"] == "OPERATION_HISTORY_EXPIRED"
    opted = authenticated.get(receipt, headers={"X-Operation-Receipt-Version": "2"})
    assert opted.json() == {"status": "applied_history_expired", "version": 2}
    retry = authenticated.put(f"{path}?operation_id={operation}", headers=HEADERS, json=payload)
    assert retry.status_code == 409
    assert retry.json()["code"] == "OPERATION_HISTORY_EXPIRED"
    mismatch = authenticated.put(f"{path}?operation_id={operation}", headers=HEADERS,
                                 json={**payload, "participants": 9})
    assert mismatch.status_code == 409
    assert mismatch.json()["code"] == "OPERATION_REUSED"
    assert authenticated.get(path).json() == trip


def test_receipt_failure_rolls_back_trip_update(authenticated, db):
    from sqlalchemy import event
    from sqlalchemy.exc import IntegrityError

    from tests.test_auth import HEADERS
    from tests.test_trips import editable

    trip = create_trip(authenticated)
    operation = uuid4()
    path = f"/api/trips/{trip['id']}"
    connection = db.connection()

    def fail_receipt(conn, cursor, statement, parameters, context, executemany):
        if statement.lstrip().upper().startswith("INSERT INTO TRIP_OPERATION_RECEIPTS"):
            raise IntegrityError(statement, parameters, Exception("synthetic failure"))

    event.listen(connection, "before_cursor_execute", fail_receipt)
    try:
        result = authenticated.put(
            f"{path}?operation_id={operation}", headers=HEADERS,
            json={**editable(trip), "participants": 7},
        )
    finally:
        event.remove(connection, "before_cursor_execute", fail_receipt)
    assert result.status_code == 422
    assert authenticated.get(path).json() == trip
    missing = authenticated.get(f"{path}/operations/{operation}")
    assert missing.json()["code"] == "OPERATION_NOT_FOUND"
