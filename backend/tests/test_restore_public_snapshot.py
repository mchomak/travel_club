from fastapi.testclient import TestClient

from tests.test_auth import HEADERS
from tests.test_trips import authenticated, create_trip, editable  # noqa: F401


def test_restore_preserves_published_snapshot_and_requires_auth(authenticated, client, monkeypatch):  # noqa: F811
    from app import trips

    monkeypatch.setattr(trips, "publication_readiness", lambda db, trip: {
        "ready": True, "blockers": [], "issues": [], "version": trip.version,
    })
    initial = create_trip(authenticated, client_title="Earlier")
    path = f"/api/trips/{initial['id']}"
    edit = editable(initial)
    edit["client_title"] = "Earlier saved"
    saved = authenticated.put(path, headers=HEADERS, json=edit)
    assert saved.status_code == 200, saved.text
    history = authenticated.get(path + "/history").json()
    target = f"{path}/history/{history[0]['id']}/restore"
    edit = editable(saved.json())
    edit["client_title"] = "Published"
    saved = authenticated.put(path, headers=HEADERS, json=edit)
    assert saved.status_code == 200, saved.text
    current = saved.json()
    published = authenticated.post(path + "/public-link", headers=HEADERS,
                                   params={"expected_version": current["version"]})
    assert published.status_code == 200, published.text
    public = "/api/public/trips/" + published.json()["token"]
    before = client.get(public)
    assert before.status_code == 200
    assert before.json()["client_title"] == "Published"
    with TestClient(client.app) as anonymous:
        denied = anonymous.post(
            target, headers=HEADERS, json={"expected_version": current["version"]},
        )
    assert denied.status_code == 401
    restored = authenticated.post(target, headers=HEADERS,
                                  json={"expected_version": current["version"]})
    assert restored.status_code == 200, restored.text
    assert restored.json()["client_title"] == "Earlier saved"
    assert client.get(public).json() == before.json()
