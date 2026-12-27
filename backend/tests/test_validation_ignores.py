from tests.test_auth import HEADERS
from tests.test_trips import authenticated, create_trip, editable  # noqa: F401


def test_ignore_restore_and_revision_conflict(authenticated):  # noqa: F811
    trip = create_trip(authenticated)
    base = f"/api/trips/{trip['id']}/validation"
    issue = next(i for i in authenticated.get(base).json()['issues']
                 if i['code'] == 'missing_cover')
    response = authenticated.post(base + '/ignore', headers=HEADERS,
                                  json={'issue_id': issue['id'], 'version': trip['version'],
                                        'reason': 'Accepted for this trip'})
    assert response.status_code == 200, response.text
    assert response.json()['version'] == trip['version']
    ignored = next(i for i in authenticated.get(base).json()['issues'] if i['id'] == issue['id'])
    assert ignored['ignored'] is True
    assert ignored['ignore_reason'] == 'Accepted for this trip'
    payload = editable(authenticated.get(f"/api/trips/{trip['id']}").json())
    payload['internal_title'] = 'Changed'
    saved = authenticated.put(f"/api/trips/{trip['id']}", headers=HEADERS, json=payload)
    assert saved.status_code == 200
    conflict = authenticated.delete(base + f"/ignore/{issue['id']}?version={trip['version']}",
                                    headers=HEADERS)
    assert conflict.status_code == 409
    restore_path = base + f"/ignore/{issue['id']}?version={saved.json()['version']}"
    restored = authenticated.delete(restore_path, headers=HEADERS)
    assert restored.status_code == 200
    issue = next(i for i in authenticated.get(base).json()['issues'] if i['id'] == issue['id'])
    assert issue['ignored'] is False


def test_ignore_requires_valid_reason_and_existing_issue(authenticated):  # noqa: F811
    trip = create_trip(authenticated)
    base = f"/api/trips/{trip['id']}/validation"
    issue = authenticated.get(base).json()['issues'][0]
    for issue_id, reason in ((issue['id'], '  '), ('unknown', 'reason')):
        response = authenticated.post(base + '/ignore', headers=HEADERS,
                                      json={'issue_id': issue_id, 'version': trip['version'],
                                            'reason': reason})
        assert response.status_code in (404, 422)


def test_ignore_requires_authentication_and_csrf(client, authenticated):  # noqa: F811
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}/validation/ignore"
    issue = authenticated.get(path.removesuffix('/ignore')).json()['issues'][0]
    payload = {'issue_id': issue['id'], 'version': trip['version'], 'reason': 'reason'}
    assert authenticated.post(path, json=payload).status_code == 403
    authenticated.post('/api/auth/logout', headers=HEADERS)
    assert client.post(path, headers=HEADERS, json=payload).status_code == 401


def test_changed_finding_resurfaces_but_moving_path_does_not(authenticated, db):  # noqa: F811
    from app.validation_ignores import annotate_ignored

    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}/validation"
    issue = authenticated.get(path).json()['issues'][0]
    response = authenticated.post(path + '/ignore', headers=HEADERS,
                                  json={'issue_id': issue['id'], 'version': trip['version'],
                                        'reason': 'Accepted'})
    assert response.status_code == 200
    from uuid import UUID
    moved = {**issue, 'path': '/trip/items/99'}
    changed = {**moved, 'current_value': 'different'}
    assert annotate_ignored(db, UUID(trip['id']), [moved])[0]['ignored'] is True
    assert annotate_ignored(db, UUID(trip['id']), [changed])[0]['ignored'] is False


def test_error_cannot_be_ignored(authenticated, monkeypatch):  # noqa: F811
    from app import validation_ignores

    trip = create_trip(authenticated)
    monkeypatch.setattr(validation_ignores, 'validate_business_rules', lambda trip: [
        {'id': 'blocking', 'severity': 'error'}
    ])
    result = authenticated.post(f"/api/trips/{trip['id']}/validation/ignore", headers=HEADERS,
                                json={'issue_id': 'blocking', 'version': trip['version'],
                                      'reason': 'Accepted'})
    assert result.status_code == 422


def test_deferred_fixed_and_reopened_are_shared_and_version_checked(authenticated):  # noqa: F811
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    validation = path + "/validation"
    initial = authenticated.get(validation).json()
    issue = next(i for i in initial["issues"] if i["code"] == "missing_client_title")
    result = authenticated.post(validation + "/defer", headers=HEADERS,
                                json={"issue_id": issue["id"], "version": trip["version"]})
    assert result.status_code == 200
    assert next(i for i in authenticated.get(validation).json()["issues"]
                if i["id"] == issue["id"])["deferred"] is True
    payload = editable(trip)
    payload["client_title"] = "Client title"
    saved = authenticated.put(path, headers=HEADERS, json=payload)
    assert saved.status_code == 200
    stale = authenticated.post(validation + "/defer", headers=HEADERS,
                               json={"issue_id": issue["id"], "version": trip["version"]})
    assert stale.status_code == 409
    checked = authenticated.get(validation).json()
    assert issue["id"] in [i["id"] for i in checked["fixed_issues"]]
    payload = editable(saved.json())
    payload["client_title"] = ""
    assert authenticated.put(path, headers=HEADERS, json=payload).status_code == 200
    reopened = authenticated.get(validation).json()
    assert next(i for i in reopened["issues"] if i["id"] == issue["id"])["deferred"] is False
    assert issue["id"] not in [i["id"] for i in reopened["fixed_issues"]]


def test_required_schedule_blocks_readiness_even_when_deferred(authenticated):  # noqa: F811
    from uuid import uuid4
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    payload["items"] = [{"id": str(uuid4()), "day_id": trip["days"][0]["id"],
                         "type": "excursion", "title": "Walk", "calculation_mode": "fixed",
                         "currency": "RUB", "unit_price": "10"}]
    saved = authenticated.put(path, headers=HEADERS, json=payload)
    assert saved.status_code == 200, saved.text
    check = authenticated.get(path + "/validation").json()
    issue = next(i for i in check["issues"] if i["code"] == "missing_required_schedule")
    assert not check["ready_for_publication"]
    result = authenticated.post(path + "/validation/defer", headers=HEADERS,
                                json={"issue_id": issue["id"], "version": saved.json()["version"]})
    assert result.status_code == 200
    assert not authenticated.get(path + "/validation").json()["ready_for_publication"]


def test_unapplied_import_can_be_deferred_but_still_blocks(authenticated):  # noqa: F811
    source = {"format": "travel-club-trip", "version": 1, "trip": {
        "internal_title": "Partial", "start_date": "2027-04-01", "end_date": "2027-04-01",
        "participants": 2, "base_currency": "RUB", "unknown_field": "unapplied",
    }}
    draft = authenticated.post("/api/import-drafts", headers=HEADERS, json=source).json()
    response = authenticated.post(
        f"/api/import-drafts/{draft['id']}/apply?version=1", headers=HEADERS
    )
    assert response.status_code == 200, response.text
    trip = response.json()
    path = f"/api/trips/{trip['id']}/validation"
    check = authenticated.get(path).json()
    issue = next(i for i in check["issues"] if i["category"] == "import")
    deferred = authenticated.post(path + "/defer", headers=HEADERS,
                                  json={"issue_id": issue["id"], "version": trip["version"]})
    assert deferred.status_code == 200, deferred.text
    checked = authenticated.get(path).json()
    assert next(i for i in checked["issues"] if i["id"] == issue["id"])["deferred"]
    assert not checked["ready_for_publication"]


def test_two_admins_share_review_lifecycle_and_ignored_blocker(authenticated, db):  # noqa: F811
    from uuid import uuid4

    from argon2 import PasswordHasher
    from fastapi.testclient import TestClient

    from app.models import User
    from tests.conftest import FIXTURE_PASSWORD

    second = User(login="fixture-second-admin",
                  password_hash=PasswordHasher().hash(FIXTURE_PASSWORD))
    db.add(second)
    db.commit()
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    validation = path + "/validation"
    with TestClient(authenticated.app) as other:
        login = other.post("/api/auth/login", headers=HEADERS,
                           json={"login": second.login, "password": FIXTURE_PASSWORD})
        assert login.status_code == 200
        issue = next(i for i in authenticated.get(validation).json()["issues"]
                     if i["code"] == "missing_client_title")
        assert authenticated.post(validation + "/defer", headers=HEADERS,
                                  json={"issue_id": issue["id"],
                                        "version": trip["version"]}).status_code == 200
        assert next(i for i in other.get(validation).json()["issues"]
                    if i["id"] == issue["id"])["deferred"]
        payload = editable(trip)
        payload["client_title"] = "Client title"
        saved = other.put(path, headers=HEADERS, json=payload)
        assert saved.status_code == 200
        fixed = authenticated.get(validation).json()["fixed_issues"]
        assert issue["id"] in [i["id"] for i in fixed]
        payload = editable(saved.json())
        payload["client_title"] = ""
        payload["items"] = [{"id": str(uuid4()), "day_id": trip["days"][0]["id"],
                             "type": "excursion", "title": "Walk", "calculation_mode": "fixed",
                             "currency": "RUB", "unit_price": "10"}]
        saved = other.put(path, headers=HEADERS, json=payload)
        assert saved.status_code == 200
        check = authenticated.get(validation).json()
        assert not next(i for i in check["issues"] if i["id"] == issue["id"])["deferred"]
        blocker = next(i for i in check["issues"] if i["code"] == "missing_required_schedule")
        ignored = other.post(validation + "/ignore", headers=HEADERS,
                             json={"issue_id": blocker["id"], "version": saved.json()["version"],
                                   "reason": "Test"})
        assert ignored.status_code == 200
        check = authenticated.get(validation).json()
        assert next(i for i in check["issues"] if i["id"] == blocker["id"])["ignored"]
        assert not check["ready_for_publication"]
