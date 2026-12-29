from datetime import UTC, date, datetime
from pathlib import Path
from uuid import uuid4

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from sqlalchemy import insert, select, text
from sqlalchemy.exc import IntegrityError

from app.db import engine
from app.models import Trip, TripDay, TripRevision, TripRevisionSnapshot, User
from app.photo_storage import uploaded_photos
from tests.conftest import FIXTURE_PASSWORD
from tests.test_auth import HEADERS
from tests.test_trip_v2_fields import v2_payload
from tests.test_trips import authenticated as authenticated_fixture
from tests.test_trips import create_trip, editable

authenticated = authenticated_fixture


def test_history_migration_preserves_reimport_snapshots_and_scopes_uniqueness():
    scripts = ScriptDirectory(str(Path(__file__).resolve().parents[1] / "migrations"))
    migration = scripts.get_revision("b92d84fd350e")
    assert migration.down_revision == "a84d72fc419e"
    schema = "test_history_" + uuid4().hex
    with engine.connect() as connection, connection.begin():
        connection.execute(text(f'CREATE SCHEMA "{schema}"'))
        connection.execute(text(f'SET LOCAL search_path TO "{schema}"'))
        connection.execute(text("CREATE TABLE users (id UUID PRIMARY KEY)"))
        connection.execute(text("CREATE TABLE trips (id UUID PRIMARY KEY)"))
        trip_id, author, other = uuid4(), uuid4(), uuid4()
        connection.execute(text("INSERT INTO trips VALUES (:id)"), {"id": trip_id})
        connection.execute(text("INSERT INTO users VALUES (:id)"), [{"id": author}, {"id": other}])
        with Operations.context(MigrationContext.configure(connection)):
            scripts.get_revision("f352b6480a01").module.upgrade()
            connection.execute(insert(TripRevisionSnapshot).values(
                trip_id=trip_id, created_by=author, trip_version=1, kind="backup",
                data={"internal_title": "Earlier trip"},
            ))
            migration.module.upgrade()
            assert connection.scalar(select(TripRevisionSnapshot.data)) == {
                "internal_title": "Earlier trip",
            }
            row = insert(TripRevision).values(
                trip_id=trip_id, created_by=author, created_at=datetime.now(UTC),
                data={}, operation_id=uuid4(), request_digest="a" * 64,
            )
            connection.execute(row.values(trip_version=2))
            with pytest.raises(IntegrityError), connection.begin_nested():
                connection.execute(row.values(trip_version=3))
            with pytest.raises(IntegrityError), connection.begin_nested():
                connection.execute(row.values(trip_version=2, operation_id=uuid4()))
            connection.execute(row.values(trip_version=3, created_by=other))
            migration.module.downgrade()
            assert connection.scalar(select(TripRevisionSnapshot.kind)) == "backup"
        connection.rollback()


def test_stale_tab_cannot_read_or_commit_another_accounts_queue(authenticated, admin):
    client = authenticated
    trip = create_trip(client)
    path = f"/api/trips/{trip['id']}"
    operation = str(uuid4())
    wrong = {**HEADERS, "X-Trip-Account": str(uuid4())}
    right = {**HEADERS, "X-Trip-Account": str(admin.id)}
    assert client.get(path, headers=wrong).status_code == 401
    assert client.get(path + "/history", headers=wrong).status_code == 401
    assert client.get(path + "/operations/" + operation, headers=wrong).status_code == 401
    denied = client.put(path + "?operation_id=" + operation, headers=wrong, json=editable(trip))
    assert denied.status_code == 401
    assert client.get(path, headers=right).json() == trip
    assert client.get(path + "/operations/" + operation, headers=right).status_code == 404
    assert client.put(path, headers=right, json=editable(trip)).status_code == 200


def test_commit_retry_receipt_and_history_use_canonical_document(authenticated, admin):
    client = authenticated
    trip = create_trip(client)
    path = f"/api/trips/{trip['id']}"
    operation = str(uuid4())
    put = path + "?operation_id=" + operation
    receipt = path + "/operations/" + operation
    payload = editable(trip)
    # An older client supplied a day by date and relied on server-generated days/IDs.
    del payload["days"][0]["id"]
    payload["end_date"] = "2026-10-06"
    payload["items"] = [{
        "title": "Visit", "type": "activity", "calculation_mode": "fixed",
        "currency": "RUB", "unit_price": "12.4",
    }]
    assert client.get(receipt).status_code == 404
    first = client.put(put, headers=HEADERS, json=payload)
    assert first.status_code == 200, first.text
    saved = first.json()
    assert saved["days"][0]["id"] == trip["days"][0]["id"]
    assert len(saved["days"]) == 6
    assert client.put(put, headers=HEADERS, json=payload).json() == saved
    normalized = editable(saved)
    assert normalized.pop("version") == 2
    expected = {"version": 2, "trip": normalized}
    assert client.get(receipt).json() == expected
    rejected = client.put(put, headers=HEADERS, json={**editable(saved), "participants": 8})
    assert rejected.status_code == 409
    assert client.get(path).json() == saved
    changed = client.put(path, headers=HEADERS, json={**editable(saved), "participants": 7})
    assert changed.status_code == 200
    assert client.put(put, headers=HEADERS, json=payload).status_code == 409
    assert client.get(receipt).json() == expected
    assert client.get(path).json()["participants"] == 7
    history = client.get(path + "/history").json()
    assert [row["trip_version"] for row in history] == [3, 2, 1]
    assert history[1] == {
        "id": history[1]["id"], "trip_version": 2, "created_at": saved["updated_at"],
        "created_by": str(admin.id), "author": admin.login,
    }


def test_invalid_save_leaves_no_receipt_or_revision(authenticated):
    client = authenticated
    trip = create_trip(client)
    path = f"/api/trips/{trip['id']}"
    operation = str(uuid4())
    put = path + "?operation_id=" + operation
    payload = v2_payload(trip)
    payload["items"][0]["currency"] = "EUR"
    assert client.put(put, headers=HEADERS, json=payload).status_code == 422
    assert client.get(path).json() == trip
    assert client.get(path + "/operations/" + operation).status_code == 404
    assert [row["trip_version"] for row in client.get(path + "/history").json()] == [1]
    payload["rates"] = [{"currency": "EUR", "rate": "100"}]
    accepted = client.put(put, headers=HEADERS, json=payload)
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["calculation"]["cost_total"] == "1264.00"
    assert client.get(path + "/operations/" + operation).json()["version"] == 2


def test_receipts_are_scoped_to_trip_and_signed_in_editor(authenticated, admin, db):
    client = authenticated
    trip = create_trip(client)
    other = create_trip(client)
    path = f"/api/trips/{trip['id']}"
    operation = str(uuid4())
    put = path + "?operation_id=" + operation
    receipt = "/operations/" + operation
    saved = client.put(put, headers=HEADERS, json=editable(trip)).json()
    assert client.get(f"/api/trips/{other['id']}" + receipt).status_code == 404
    row = client.get(path + "/history").json()[0]
    restore = f"/history/{row['id']}/restore"
    assert client.post(f"/api/trips/{other['id']}" + restore, headers=HEADERS,
                       json={"expected_version": 1}).status_code == 404
    client.post("/api/auth/logout", headers=HEADERS)
    assert client.get(path + receipt).status_code == 401
    assert client.get(path + "/history").status_code == 401
    anonymous = client.post(path + restore, headers=HEADERS, json={"expected_version": 2})
    assert anonymous.status_code == 401
    editor = User(login="fixture-editor", password_hash=admin.password_hash)
    db.add(editor)
    db.commit()
    assert client.post("/api/auth/login", headers=HEADERS, json={
        "login": editor.login, "password": FIXTURE_PASSWORD,
    }).status_code == 200
    assert client.get(path + receipt).status_code == 404
    # Admins share the trip, but the same key belongs to distinct users.
    assert client.put(put, headers=HEADERS, json=editable(saved)).status_code == 200
    assert client.get(path + receipt).json()["version"] == 3
    history = client.get(path + "/history").json()
    assert [row["author"] for row in history] == [editor.login, admin.login, admin.login]


def test_restore_recalculates_keeps_link_photos_and_allows_undo(authenticated, db, monkeypatch):
    from app import trips

    monkeypatch.setattr(trips, "publication_readiness", lambda db, trip: {
        "ready": True, "blockers": [], "issues": [], "version": trip.version,
    })
    client = authenticated
    initial = create_trip(client)
    path = f"/api/trips/{initial['id']}"
    photo = "upload-" + uuid4().hex
    db.execute(insert(uploaded_photos).values(
        id=photo, trip_id=initial["id"], content=b"fixture image",
    ))
    edit = v2_payload(initial)
    edit["days"][0]["photo_id"] = photo
    edit["items"][0]["calculation_mode"] = "per_person"
    saved = client.put(path, headers=HEADERS, json=edit).json()
    original = client.get(path + "/history").json()[0]
    assert saved["calculation"]["cost_total"] == "63.20"
    edit = editable(saved)
    edit.update(participants=2, notes=[], contacts=[], tasks=[], end_date="2026-10-06")
    edit["days"][0]["photo_id"] = None
    edit["days"].append({"date": "2026-10-06", "title": "Extra day"})
    newer = client.put(path, headers=HEADERS, json=edit).json()
    undo = client.get(path + "/history").json()[0]
    token = client.post(path + "/public-link", headers=HEADERS,
                        params={"expected_version": newer["version"]}).json()["token"]
    public = f"/api/public/trips/{token}"
    revision = client.get(public).json()["media_revision"]
    public_photo = f"{public}/photos/{photo}?revision={revision}"
    assert client.get(public_photo).status_code == 404
    target = f"{path}/history/{original['id']}/restore"
    stale = client.post(target, headers=HEADERS, json={
        "expected_version": saved["version"], "confirm_date_removal": True,
    })
    assert stale.status_code == 409 and stale.json()["code"] == "VERSION_CONFLICT"
    blocked = client.post(target, headers=HEADERS, json={"expected_version": newer["version"]})
    assert blocked.status_code == 409 and blocked.json()["code"] == "DATE_REMOVAL_REQUIRED"
    assert blocked.json()["details"]["dates"] == ["2026-10-06"]
    assert client.get(path).json() == newer
    result = client.post(target, headers=HEADERS, json={
        "expected_version": newer["version"], "confirm_date_removal": True,
    })
    assert result.status_code == 200, result.text
    restored = result.json()
    assert restored["version"] == 4
    assert editable(restored) == {**editable(saved), "version": 4}
    assert restored["calculation"]["cost_total"] == "63.20"
    assert client.get(path).json() == restored
    assert client.get(path + "/public-link").json()["token"] == token
    assert client.get(public_photo).status_code == 404
    assert all("public_link_token" not in data for data in db.scalars(
        select(TripRevision.data).where(TripRevision.trip_id == initial["id"])
    ))
    undone = client.post(f"{path}/history/{undo['id']}/restore", headers=HEADERS,
                         json={"expected_version": 4})
    assert undone.status_code == 200, undone.text
    assert editable(undone.json()) == {**editable(newer), "version": 5}
    assert undone.json()["calculation"]["cost_total"] == "25.28"
    assert client.get(public_photo).status_code == 404
    assert client.get(path + "/photos/" + photo).content == b"fixture image"
    assert [row["trip_version"] for row in client.get(path + "/history").json()] == [
        5, 4, 3, 2, 1,
    ]


def test_first_edit_of_legacy_trip_preserves_undo_point(authenticated, db, admin):
    client = authenticated
    day = date(2026, 10, 1)
    trip = Trip(
        created_by=admin.id, version=7, internal_title="Before history",
        participants=2, start_date=day, end_date=day, base_currency="RUB", days=[TripDay(date=day)],
    )
    db.add(trip)
    db.commit()
    path = f"/api/trips/{trip.id}"
    edit = editable(client.get(path).json())
    edit["internal_title"] = "After history"
    assert client.put(path, headers=HEADERS, json=edit).status_code == 200
    history = client.get(path + "/history").json()
    assert [row["trip_version"] for row in history] == [8, 7]
    assert history[1]["author"] is None and history[1]["created_by"] is None
    restored = client.post(f"{path}/history/{history[1]['id']}/restore", headers=HEADERS,
                           json={"expected_version": 8})
    assert restored.status_code == 200, restored.text
    assert restored.json()["internal_title"] == "Before history"
    assert restored.json()["version"] == 9


def test_actions_cannot_use_a_replaced_version(authenticated, db):
    client = authenticated
    trip = create_trip(client)
    path = f"/api/trips/{trip['id']}"
    stale = {"expected_version": 1}
    current = {"expected_version": 2}
    assert client.put(path, headers=HEADERS, json=editable(trip)).status_code == 200
    for method, suffix in (
        ("POST", "/duplicate"), ("POST", "/reimport/export"), ("POST", "/public-link"),
        ("GET", "/public-preview"), ("GET", ""), ("DELETE", ""),
    ):
        result = client.request(method, path + suffix, params=stale, headers=HEADERS)
        assert result.status_code == 409 and result.json()["code"] == "VERSION_CONFLICT"
        assert result.json()["details"]["current_version"] == 2
    assert client.get(path + "/public-link").json()["active"] is False
    assert db.scalar(select(TripRevisionSnapshot.id).where(
        TripRevisionSnapshot.trip_id == trip["id"],
    )) is None
    exported = client.post(path + "/reimport/export", headers=HEADERS, params=current).json()
    proposal = {"snapshot_id": exported["snapshot_id"], "proposed": exported["trip"]}
    assert client.post(path + "/reimport/preview", headers=HEADERS, params=stale,
                       json=proposal).status_code == 409
    link = client.post(path + "/public-link", headers=HEADERS, params=current).json()
    changed = client.post(path + "/public-link/rotate", headers=HEADERS, params=stale)
    assert changed.status_code == 409
    assert client.delete(path + "/public-link", headers=HEADERS, params=stale).status_code == 409
    assert client.get(path + "/public-link").json()["token"] == link["token"]
    copied = client.post(path + "/duplicate", headers=HEADERS, params=current)
    assert copied.status_code == 201
    assert client.delete(path, headers=HEADERS, params=current).status_code == 204
    assert client.get(path + "/history").status_code == 404
    assert db.scalar(select(TripRevision.id).where(TripRevision.trip_id == trip["id"])) is None


@pytest.mark.parametrize("status", ["draft", "archived"])
def test_retention_cutoff_is_inclusive_without_changing_live_history(authenticated, db, status):
    from datetime import timedelta

    from app.trip_history import detailed_history_cutoff

    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    operation = str(uuid4())
    payload = editable(trip)
    payload["status"] = status
    saved = authenticated.put(
        path + "?operation_id=" + operation, headers=HEADERS, json=payload,
    ).json()
    fixed_now = datetime(2026, 12, 29, 12, tzinfo=UTC)
    cutoff = detailed_history_cutoff(fixed_now)
    assert cutoff == datetime(2026, 12, 8, 12, tzinfo=UTC)
    rows = db.scalars(select(TripRevision).where(
        TripRevision.trip_id == trip['id'],
    ).order_by(TripRevision.trip_version)).all()
    rows[0].created_at = cutoff - timedelta(microseconds=1)
    rows[1].created_at = cutoff
    exported = authenticated.post(path + '/reimport/export', headers=HEADERS).json()
    snapshot = db.get(TripRevisionSnapshot, exported['snapshot_id'])
    snapshot.created_at = cutoff + timedelta(microseconds=1)
    db.commit()
    assert db.scalars(select(TripRevision.trip_version).where(
        TripRevision.trip_id == trip['id'], TripRevision.created_at >= cutoff,
    )).all() == [2]
    assert db.scalar(select(TripRevisionSnapshot.id).where(
        TripRevisionSnapshot.id == snapshot.id, TripRevisionSnapshot.created_at >= cutoff,
    )) == snapshot.id
    # DATA-1 does not activate retention, delete history, or break old receipts.
    assert len(authenticated.get(path + '/history').json()) == 2
    assert authenticated.get(path + '/operations/' + operation).json()['version'] == 2
    assert authenticated.put(path + '?operation_id=' + operation, headers=HEADERS,
                             json=payload).json() == saved
    assert authenticated.get(path).json() == saved


def test_resolved_price_and_markup_save_recalculates_on_server(authenticated):
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    payload = v2_payload(trip)
    payload['items'][0]['unit_price'] = '100'
    payload['pricing_mode'] = 'markup'
    payload['pricing_percent'] = '10'
    base = authenticated.put(path, headers=HEADERS, json=payload).json()
    remote = editable(base)
    remote['items'][0]['unit_price'] = '150'
    remote['pricing_percent'] = '20'
    latest = authenticated.put(path, headers=HEADERS, json=remote).json()
    local = editable(base)
    local['items'][0]['unit_price'] = '200'
    local['pricing_percent'] = '25'
    assert authenticated.put(path, headers=HEADERS, json=local).status_code == 409
    local['version'] = latest['version']
    resolved = authenticated.put(path, headers=HEADERS, json=local)
    assert resolved.status_code == 200
    assert resolved.json()['calculation']['cost_total'] == '200.00'
    assert resolved.json()['calculation']['client_price'] == '250.00'


@pytest.mark.parametrize('status', ['draft', 'archived'])
def test_old_unchanged_trip_remains_available_before_retention_is_implemented(
    authenticated, db, status,
):
    from datetime import timedelta

    from app.trip_history import detailed_history_cutoff

    trip = create_trip(authenticated, status=status)
    row = db.get(Trip, trip['id'])
    fixed_now = datetime(2026, 12, 29, 12, tzinfo=UTC)
    cutoff = detailed_history_cutoff(fixed_now)
    row.updated_at = cutoff - timedelta(days=100)
    history = db.scalar(select(TripRevision).where(TripRevision.trip_id == trip['id']))
    history.created_at = cutoff - timedelta(days=100)
    db.commit()
    current = authenticated.get(f"/api/trips/{trip['id']}")
    assert current.status_code == 200
    assert current.json()['status'] == status
    assert current.json()['version'] == 1
    assert len(authenticated.get(f"/api/trips/{trip['id']}/history").json()) == 1


def test_snapshot_retention_boundary_is_inclusive_in_postgres(authenticated, db, admin):
    from datetime import timedelta

    from app.trip_history import detailed_history_cutoff

    trip = create_trip(authenticated)
    cutoff = detailed_history_cutoff(datetime(2026, 12, 29, 12, tzinfo=UTC))
    for delta in (-1, 0, 1):
        db.add(TripRevisionSnapshot(
            trip_id=trip['id'], created_by=admin.id, trip_version=1, kind='export',
            data={'marker': delta}, created_at=cutoff + timedelta(microseconds=delta),
        ))
    db.commit()
    kept = db.scalars(select(TripRevisionSnapshot.data).where(
        TripRevisionSnapshot.trip_id == trip['id'], TripRevisionSnapshot.created_at >= cutoff,
    )).all()
    assert sorted(row['marker'] for row in kept) == [0, 1]
