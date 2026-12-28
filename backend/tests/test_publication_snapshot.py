from uuid import UUID

from sqlalchemy import insert, update

from tests.test_auth import HEADERS
from tests.test_trips import authenticated, create_trip, editable  # noqa: F401


def test_snapshot_lifecycle_and_conflict(authenticated, monkeypatch):  # noqa: F811
    from app import trips

    monkeypatch.setattr(trips, "publication_readiness", lambda db, trip: {
        "ready": True, "blockers": [], "issues": [], "version": trip.version,
    })
    client = authenticated
    trip = create_trip(client, client_title="First")
    path = f"/api/trips/{trip['id']}"
    link = path + "/public-link"
    version = trip["version"]
    first = client.post(link, params={"expected_version": version}, headers=HEADERS)
    assert first.status_code == 200, first.text
    token = first.json()["token"]
    url = "/api/public/trips/" + token
    assert client.get(url).json()["client_title"] == "First"
    edited = editable(trip)
    edited["client_title"] = "Second"
    saved = client.put(path, headers=HEADERS, json=edited)
    assert saved.status_code == 200, saved.text
    assert client.get(url).json()["client_title"] == "First"
    assert client.get(link).json()["has_changes"] is True
    assert client.post(link, params={"expected_version": version},
                       headers=HEADERS).status_code == 409
    assert client.get(url).json()["client_title"] == "First"
    version = saved.json()["version"]
    updated = client.post(link, params={"expected_version": version}, headers=HEADERS)
    assert updated.status_code == 200, updated.text
    assert updated.json()["token"] == token
    assert client.get(url).json()["client_title"] == "Second"
    rotated = client.post(link + "/rotate", params={"expected_version": version}, headers=HEADERS)
    assert rotated.status_code == 200
    assert client.get(url).status_code == 404
    new_url = "/api/public/trips/" + rotated.json()["token"]
    assert client.get(new_url).json()["client_title"] == "Second"
    assert client.delete(link, params={"expected_version": version},
                         headers=HEADERS).status_code == 204
    assert client.get(new_url).status_code == 404


def test_validation_limit_blocks_publication(authenticated, monkeypatch):  # noqa: F811
    from app import trip_business_validation

    trip = create_trip(authenticated, client_title="Ready")
    warning = {"id": "warning", "code": "warning", "severity": "warning"}
    critical = {"id": "critical", "code": "critical", "severity": "error"}
    monkeypatch.setattr(trip_business_validation, "RULES", (
        lambda document, profile: iter([warning] * 5000 + [critical]),
    ))
    result = authenticated.post(f"/api/trips/{trip['id']}/public-link",
                                params={"expected_version": trip["version"]}, headers=HEADERS)
    assert result.status_code == 422
    assert result.json()["code"] == "PUBLICATION_NOT_READY"
    assert any(issue["code"] == "validation_limit_reached"
               for issue in result.json()["details"]["blockers"])


def test_published_photo_is_copied_and_token_protected(
    authenticated, db, monkeypatch,  # noqa: F811
):
    from app import trips
    from app.photo_storage import uploaded_photos

    monkeypatch.setattr(trips, "publication_readiness", lambda db, trip: {
        "ready": True, "blockers": [], "issues": [], "version": trip.version,
    })
    trip = create_trip(authenticated)
    photo_id = "upload-" + "a" * 32
    db.execute(insert(uploaded_photos).values(
        id=photo_id, trip_id=UUID(trip["id"]), content=b"first",
    ))
    db.commit()
    path = f"/api/trips/{trip['id']}"
    edited = editable(trip)
    edited["cover_photo_id"] = photo_id
    saved = authenticated.put(path, headers=HEADERS, json=edited).json()
    version = saved["version"]
    link = path + "/public-link"
    result = authenticated.post(link, params={"expected_version": version}, headers=HEADERS)
    assert result.status_code == 200, result.text
    public = "/api/public/trips/" + result.json()["token"]
    revision = authenticated.get(public).json()["media_revision"]
    url = public + "/photos/" + photo_id + "?revision=" + revision
    assert authenticated.get(public + "/photos/" + photo_id).status_code == 404
    assert authenticated.get(url).content == b"first"
    db.execute(update(uploaded_photos).where(uploaded_photos.c.id == photo_id).values(
        content=b"second",
    ))
    db.commit()
    assert authenticated.get(url).content == b"first"
    assert authenticated.get(url.replace(photo_id, "upload-" + "b" * 32)).status_code == 404
    republished = authenticated.post(link, params={"expected_version": version}, headers=HEADERS)
    assert republished.status_code == 200
    assert authenticated.get(url).status_code == 404
    next_revision = authenticated.get(public).json()["media_revision"]
    assert authenticated.get(url.replace(revision, next_revision)).content == b"second"
    assert authenticated.delete(link, params={"expected_version": version},
                                headers=HEADERS).status_code == 204
    assert authenticated.get(url.replace(revision, next_revision)).status_code == 404
