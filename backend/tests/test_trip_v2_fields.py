import json
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select

from app.models import TripStaticMap
from tests.test_auth import HEADERS
from tests.test_trips import authenticated as authenticated_fixture
from tests.test_trips import create_trip, editable

authenticated = authenticated_fixture

TRIP_STYLE = {"client_intro_color": "plum", "client_background": "cream"}
DAY_EDITION = {"client_title": "Клиентский день"}
ITEM_EDITION = {
    "client_title": "Клиентское событие",
    "client_description": "Текст для клиента",
    "client_meeting_instructions": "Ждите у входа",
    "client_icon": "museum",
    "client_icon_color": "forest",
    "client_text_color": "clay",
}


def v2_payload(trip):
    payload = editable(trip)
    payload.update(
        **TRIP_STYLE,
        notes=[
            {"id": str(uuid4()), "text": text} for text in ("Внутренняя заметка 2", "Заметка 1")
        ],
        tasks=[{"id": str(uuid4()), "text": "Проверить частную задачу", "done": True}],
        contacts=[{"id": str(uuid4()), "name": "Фиктивный контакт", "role": "Гид",
                   "details": "synthetic@example.invalid"}],
    )
    payload["days"][0].update(DAY_EDITION, title="Исходный день", internal_note="Служебный день")
    payload["items"] = [{
        **ITEM_EDITION,
        "id": str(uuid4()), "day_id": trip["days"][0]["id"], "type": "activity",
        "title": "Исходное событие", "description": "Исходное описание",
        "internal_note": "Служебное событие",
        "calculation_mode": "fixed", "currency": "RUB", "unit_price": "12.64",
    }]
    return payload


def test_v2_fields_survive_old_price_editor_and_support_explicit_clears(authenticated):
    trip = create_trip(authenticated)
    assert trip["notes"] == trip["tasks"] == trip["contacts"] == []
    assert trip["days"][0]["client_title"] is None
    path = f"/api/trips/{trip['id']}"
    payload = v2_payload(trip)
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text

    legacy = editable(response.json())
    for key in (*TRIP_STYLE, "notes", "tasks", "contacts"):
        del legacy[key]
    for key in DAY_EDITION:
        del legacy["days"][0][key]
    for key in ITEM_EDITION:
        del legacy["items"][0][key]
    legacy["items"][0]["unit_price"] = "19.26"
    response = authenticated.put(path, headers=HEADERS, json=legacy)
    assert response.status_code == 200, response.text
    saved = authenticated.get(path).json()
    assert saved == response.json()
    assert saved["version"] == trip["version"] + 2
    assert saved["calculation"]["cost_total"] == "19.26"
    assert {key: saved[key] for key in TRIP_STYLE} == TRIP_STYLE
    assert {key: saved["days"][0][key] for key in DAY_EDITION} == DAY_EDITION
    assert {key: saved["items"][0][key] for key in ITEM_EDITION} == ITEM_EDITION
    assert {key: saved[key] for key in ("notes", "tasks", "contacts")} == {
        key: payload[key] for key in ("notes", "tasks", "contacts")
    }

    edit = editable(saved)
    edit["items"][0]["client_description"] = ""
    edit["items"][0]["client_title"] = None
    edit["tasks"] = []
    response = authenticated.put(path, headers=HEADERS, json=edit)
    assert response.status_code == 200, response.text
    cleared = authenticated.get(path).json()
    assert cleared == response.json()
    assert cleared["items"][0]["client_description"] == ""
    assert cleared["items"][0]["client_title"] is None
    assert cleared["items"][0]["description"] == "Исходное описание"
    assert cleared["items"][0]["client_icon"] == "museum"
    assert cleared["days"][0]["client_title"] == "Клиентский день"
    assert cleared["tasks"] == []
    assert cleared["contacts"] == saved["contacts"] and cleared["notes"] == saved["notes"]


def test_v2_fields_remain_private_and_dupe_and_import_remap_work_entry_ids(
    authenticated, monkeypatch,
):
    from app import trips

    monkeypatch.setattr(trips, "publication_readiness", lambda db, trip: {
        "ready": True, "blockers": [], "issues": [], "version": trip.version,
    })
    trip = create_trip(authenticated, internal_title="Внутреннее название")
    path = f"/api/trips/{trip['id']}"
    payload = v2_payload(trip)
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    saved = response.json()

    exchange = editable(saved)
    del exchange["version"]
    responses = (
        (authenticated.post(path + "/duplicate", headers=HEADERS), False, True),
        (authenticated.post(path + "/duplicate", headers=HEADERS,
                            params={"include_tasks": True, "include_contacts": True}), True, True),
        (authenticated.post("/api/trips/import", headers=HEADERS,
                            json={"format": "travel-club-trip", "version": 1, "trip": exchange}),
         True, False),
    )
    for response, include_private, is_duplicate in responses:
        assert response.status_code == 201, response.text
        copied = response.json()
        if not include_private:
            assert copied["tasks"] == copied["contacts"] == []
        for collection in (("notes", "tasks", "contacts") if include_private else ("notes",)):
            assert len(saved[collection]) == len(copied[collection]) > 0
            for before, after in zip(saved[collection], copied[collection], strict=True):
                assert before["id"] != after["id"]
                expected = (
                    {**before, "done": False} if is_duplicate and collection == "tasks" else before
                )
                assert {**after, "id": before["id"]} == expected
        assert {key: copied[key] for key in TRIP_STYLE} == TRIP_STYLE
        assert {key: copied["days"][0][key] for key in DAY_EDITION} == DAY_EDITION
        assert {key: copied["items"][0][key] for key in ITEM_EDITION} == ITEM_EDITION

    link = authenticated.post(path + "/public-link", headers=HEADERS,
                              params={"expected_version": saved["version"]})
    assert link.status_code == 200, link.text
    public_path = "/api/public/trips/" + link.json()["token"]
    for url in (path + "/preview", path + "/public-preview", public_path):
        response = authenticated.get(url)
        assert response.status_code == 200, response.text
        result = response.json()
        assert not set(result) & {"notes", "tasks", "contacts"}
        if url != path + "/preview":
            assert {key: result[key] for key in TRIP_STYLE} == TRIP_STYLE
            assert result["days"][0]["title"] == DAY_EDITION["client_title"]
            assert result["days"][0]["items"][0]["title"] == ITEM_EDITION["client_title"]
        text = json.dumps(result, ensure_ascii=False)
        for private in ("Внутреннее название", "Внутренняя заметка", "частную задачу",
                        "Фиктивный контакт", "Служебный день", "Служебное событие", "unit_price"):
            assert private not in text
    assert authenticated.get(path + "/preview").json()["client_title"] == "Маршрут поездки"


@pytest.mark.parametrize("target, field, value", [
    ("trip", "client_background", "#ffffff"),
    ("trip", "notes", None),
    ("trip", "notes", [{"id": "bad-id", "text": "Текст"}]),
    ("trip", "notes", [{"id": str(uuid4()), "text": "a" * 8001}]),
    ("trip", "tasks", [{"id": str(uuid4()), "text": "Дело", "done": "true"}]),
    ("trip", "contacts", [{"id": str(uuid4()), "name": " ", "role": "", "details": ""}]),
    ("day", "client_title", " "),
    ("item", "client_icon", "custom-icon"),
    ("item", "client_description", "<strong>Текст</strong>"),
    ("item", "client_description", "data:image/png;base64,AAAA"),
    ("item", "client_meeting_instructions", "Инструкция\x00встречи"),
])
def test_invalid_v2_data_is_rejected_atomically(authenticated, target, field, value):
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    payload = v2_payload(trip)
    entry = {"trip": payload, "day": payload["days"][0], "item": payload["items"][0]}[target]
    entry[field] = value
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 422, response.text
    assert authenticated.get(path).json() == trip


def test_v2_rejects_foreign_and_duplicate_work_ids_and_unauthenticated_writes(authenticated):
    source = create_trip(authenticated)
    source_payload = v2_payload(source)
    response = authenticated.put(f"/api/trips/{source['id']}", headers=HEADERS, json=source_payload)
    assert response.status_code == 200, response.text

    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    payload = v2_payload(trip)
    payload["tasks"][0]["id"] = source_payload["notes"][0]["id"]
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 422, response.text
    payload["tasks"][0]["id"] = payload["notes"][0]["id"]
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 422, response.text
    assert authenticated.get(path).json() == trip

    source_path = f"/api/trips/{source['id']}"
    saved_source = authenticated.get(source_path).json()
    partial = editable(saved_source)
    partial["tasks"][0]["id"] = partial["notes"][0]["id"]
    del partial["notes"]
    response = authenticated.put(source_path, headers=HEADERS, json=partial)
    assert response.status_code == 422, response.text
    assert authenticated.get(source_path).json() == saved_source

    authenticated.cookies.clear()
    response = authenticated.put(path, headers=HEADERS, json=v2_payload(trip))
    assert response.status_code == 401, response.text


def test_client_day_title_alone_requires_date_removal_confirmation(authenticated):
    trip = create_trip(authenticated, end_date="2026-10-02")
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    payload["days"][1]["client_title"] = "Клиентский день"
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    shrink = editable(response.json())
    shrink["end_date"] = trip["start_date"]
    shrink["days"] = shrink["days"][:1]
    rejected = authenticated.put(path, headers=HEADERS, json=shrink)
    assert rejected.status_code == 409, rejected.text
    assert rejected.json()["code"] == "DATE_REMOVAL_REQUIRED"


def test_legacy_price_save_preserves_day_identity_and_map(authenticated, db):
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    payload = v2_payload(trip)
    last_day_id = trip["days"][-1]["id"]
    payload["items"][0]["day_id"] = last_day_id
    payload["days"][-1]["client_title"] = "Клиентский день с картой"
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text

    # The schema supports day-scoped maps. The existing map routes expose overview only.
    map_id = uuid4()
    db.add(TripStaticMap(
        id=map_id, trip_id=UUID(trip["id"]), day_id=UUID(last_day_id),
        kind="day", proof_key=b"test-map-proof", content=b"synthetic-map-image",
    ))
    db.commit()

    edit = editable(response.json())
    edit["items"][0]["unit_price"] = "27.35"
    del edit["days"][-1]["id"]
    del edit["days"][-1]["client_title"]
    response = authenticated.put(path, headers=HEADERS, json=edit)
    assert response.status_code == 200, response.text
    saved = response.json()
    assert authenticated.get(path).json() == saved
    assert saved["days"][-1]["id"] == saved["items"][0]["day_id"] == last_day_id
    assert saved["days"][-1]["client_title"] == "Клиентский день с картой"
    assert saved["calculation"]["cost_total"] == "27.35"
    assert db.scalar(select(TripStaticMap.content).where(TripStaticMap.id == map_id)) == (
        b"synthetic-map-image"
    )

    edit = editable(response.json())
    edit["end_date"] = trip["days"][-2]["date"]
    response = authenticated.put(
        path, params={"confirm_date_removal": True}, headers=HEADERS, json=edit,
    )
    assert response.status_code == 200, response.text
    assert db.scalar(select(TripStaticMap.id).where(TripStaticMap.id == map_id)) is None


def test_omitted_day_id_is_resolved_only_for_an_existing_date(authenticated):
    trip = create_trip(authenticated, end_date="2026-10-02")
    path = f"/api/trips/{trip['id']}"
    edit = editable(trip)
    edit["end_date"] = "2026-10-03"
    edit["days"][-1]["date"] = "2026-10-03"
    response = authenticated.put(path, headers=HEADERS, json=edit)
    assert response.status_code == 422, response.text
    assert authenticated.get(path).json() == trip

    del edit["days"][-1]["id"]
    response = authenticated.put(path, headers=HEADERS, json=edit)
    assert response.status_code == 200, response.text
    days = response.json()["days"]
    assert days[:2] == trip["days"]
    assert days[-1]["date"] == "2026-10-03"
    assert days[-1]["id"] not in {day["id"] for day in trip["days"]}
