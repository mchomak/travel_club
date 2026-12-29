from tests.test_trips import authenticated as authenticated_fixture
from tests.test_trips import create_trip

authenticated = authenticated_fixture


def test_retention_dry_run_preserves_history(authenticated, db):
    from datetime import UTC, datetime, timedelta

    from sqlalchemy import select

    from app.history_retention import retention_dry_run
    from app.models import TripRevision

    trip = create_trip(authenticated)
    revision = db.scalar(select(TripRevision).where(TripRevision.trip_id == trip["id"]))
    now = datetime(2030, 1, 1, tzinfo=UTC)
    cutoff = now - timedelta(days=21)
    revision.created_at = cutoff - timedelta(microseconds=1)
    for version, stamp in ((2, cutoff), (3, cutoff + timedelta(microseconds=1))):
        db.add(TripRevision(trip_id=revision.trip_id, trip_version=version,
                            created_by=revision.created_by, created_at=stamp, data={}))
    db.flush()
    report = retention_dry_run(db, now)
    assert report["trip_revisions"]["count"] == 1
    assert report["trip_revisions"]["bytes"] > 0
    assert db.get(TripRevision, revision.id) is not None


def test_missing_export_rejects_apply_without_changing_trip(authenticated):
    from uuid import uuid4

    from tests.test_auth import HEADERS

    client = authenticated
    trip = create_trip(client)
    path = f"/api/trips/{trip['id']}"
    exported = client.post(path + "/reimport/export", headers=HEADERS).json()
    payload = {"snapshot_id": str(uuid4()), "expected_version": trip["version"],
               "proposed": exported["trip"], "selected_paths": ["/internal_title"]}
    result = client.post(path + "/reimport/apply", headers=HEADERS, json=payload)
    assert result.status_code == 404
    assert result.json()["code"] == "REIMPORT_SNAPSHOT_UNAVAILABLE"
    assert client.get(path).json() == trip


def test_edit_does_not_recreate_expired_missing_revision(authenticated, db, admin):
    from datetime import UTC, date, datetime, timedelta

    from app.models import Trip, TripDay
    from tests.test_auth import HEADERS
    from tests.test_trips import editable

    day = date(2030, 1, 1)
    trip = Trip(created_by=admin.id, version=7, internal_title="Old synthetic trip",
                participants=1, start_date=day, end_date=day, base_currency="RUB",
                updated_at=datetime.now(UTC) - timedelta(days=22), days=[TripDay(date=day)])
    db.add(trip)
    db.commit()
    path = f"/api/trips/{trip.id}"
    payload = editable(authenticated.get(path).json())
    payload["internal_title"] = "Updated"
    assert authenticated.put(path, headers=HEADERS, json=payload).status_code == 200
    history = authenticated.get(path + "/history").json()
    assert [row["trip_version"] for row in history] == [8]
