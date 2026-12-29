from tests.test_auth import HEADERS
from tests.test_trips import authenticated as authenticated_fixture
from tests.test_trips import create_trip, editable

authenticated = authenticated_fixture


def test_public_stage_text_is_preserved_without_internal_prices(authenticated, monkeypatch):
    from app import trips

    monkeypatch.setattr(trips, "publication_readiness", lambda db, trip: {
        "ready": True, "blockers": [], "issues": [], "version": trip.version,
    })
    trip = create_trip(authenticated, internal_note="PRIVATE TRIP SENTINEL")
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    payload["items"] = [{
        "type": "activity", "calculation_mode": "fixed", "currency": "RUB",
        "title": "Visit", "unit_price": "123", "internal_note": "PRIVATE ITEM SENTINEL",
        "day_id": trip["days"][0]["id"],
        "stages": [{"title": "Meeting", "notes": "Client stage description"}],
    }]
    saved = authenticated.put(path, headers=HEADERS, json=payload)
    assert saved.status_code == 200, saved.text
    published = authenticated.post(path + "/public-link", headers=HEADERS,
                                   params={"expected_version": saved.json()["version"]})
    assert published.status_code == 200
    public = authenticated.get("/api/public/trips/" + published.json()["token"])
    assert public.status_code == 200
    stage = public.json()["days"][0]["items"][0]["stages"][0]
    assert stage["notes"] == "Client stage description"
    assert "id" not in stage
    for forbidden in ("PRIVATE TRIP SENTINEL", "PRIVATE ITEM SENTINEL", "unit_price", "rates"):
        assert forbidden not in public.text
