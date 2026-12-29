import json
from copy import deepcopy
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text

from app.models import TripItem
from tests.conftest import FIXTURE_PASSWORD
from tests.test_auth import HEADERS
from tests.test_pricing import VECTORS


@pytest.fixture
def authenticated(client, admin):
    assert (
        client.post(
            "/api/auth/login",
            headers=HEADERS,
            json={"login": admin.login, "password": FIXTURE_PASSWORD},
        ).status_code
        == 200
    )
    return client


def create_trip(client, **fields):
    response = client.post(
        "/api/trips",
        headers=HEADERS,
        json={
            "internal_title": "Маршрут",
            "start_date": "2026-10-01",
            "end_date": "2026-10-05",
            "participants": 5,
            **fields,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def editable(document):
    fields = {"id", "created_by", "created_at", "updated_at", "calculation", "unapplied_import_id"}
    payload = {key: deepcopy(value) for key, value in document.items() if key not in fields}
    payload["items"] = [
        {
            key: value
            for key, value in item.items()
            if key not in {"original_amount", "normalized_amount", "rate_used"}
        }
        for item in document["items"]
    ]
    return payload


def test_save_only_updates_changed_items_and_recalculates_snapshots(authenticated, db):
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    ids = [str(uuid4()), str(uuid4())]
    payload['items'] = [
        {'id': item_id, 'day_id': trip['days'][0]['id'], 'type': 'other',
         'title': 'Item', 'calculation_mode': mode, 'currency': 'RUB', 'unit_price': '10'}
        for item_id, mode in zip(ids, ['per_person', 'fixed'], strict=True)
    ]
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text

    def versions():
        rows = db.execute(text(
            'SELECT id, xmin::text FROM trip_items WHERE trip_id = :trip_id'
        ), {'trip_id': UUID(trip['id'])})
        return {str(row.id): row.xmin for row in rows}

    before = versions()
    payload = editable(response.json())
    next(item for item in payload['items'] if item['id'] == ids[0])['internal_note'] = 'Changed'
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    after_note = versions()
    assert after_note[ids[0]] != before[ids[0]]
    assert after_note[ids[1]] == before[ids[1]]

    payload = editable(response.json())
    payload['participants'] = 6
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    after_people = versions()
    assert after_people[ids[0]] != after_note[ids[0]]
    assert after_people[ids[1]] == after_note[ids[1]]
    items = {item['id']: item for item in response.json()['items']}
    assert items[ids[0]]['normalized_amount'] == '60.00'
    assert items[ids[1]]['normalized_amount'] == '10.00'
    reloaded = {item['id']: item for item in authenticated.get(path).json()['items']}
    assert reloaded[ids[0]]['normalized_amount'] == '60.00'
    assert reloaded[ids[1]]['normalized_amount'] == '10.00'


def test_save_preserves_rates_and_moves_item_from_replaced_day(authenticated, db):
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    item_id = str(uuid4())
    payload['rates'] = [{'currency': 'EUR', 'rate': '100'}]
    payload['items'] = [{
        'id': item_id, 'day_id': trip['days'][0]['id'],
        'end_day_id': trip['days'][1]['id'], 'type': 'other',
        'title': 'Item', 'calculation_mode': 'fixed', 'currency': 'EUR', 'unit_price': '10',
        'start_time': '10:00', 'end_time': '11:00',
    }]
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text

    def rate_row():
        return db.execute(text(
            'SELECT id, xmin::text FROM trip_currency_rates WHERE trip_id = :trip_id'
        ), {'trip_id': UUID(trip['id'])}).one()

    before = rate_row()
    payload = editable(response.json())
    new_day_id = str(uuid4())
    payload['days'][0]['id'] = new_day_id
    payload['items'][0]['day_id'] = new_day_id
    new_end_id = str(uuid4())
    payload['days'][1]['id'] = new_end_id
    payload['items'][0]['end_day_id'] = new_end_id
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    assert response.json()['items'][0]['day_id'] == new_day_id
    assert response.json()['items'][0]['end_day_id'] == new_end_id
    assert authenticated.get(path).json()['items'][0]['id'] == item_id
    assert rate_row() == before

    payload = editable(response.json())
    payload['rates'][0]['rate'] = '80'
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    after = rate_row()
    assert after.id == before.id and after.xmin != before.xmin
    assert response.json()['items'][0]['normalized_amount'] == '800.00'
    assert authenticated.get(path).json()['items'][0]['normalized_amount'] == '800.00'


def test_save_adds_and_removes_items_and_rates_together(authenticated):
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    old_id, retained_id, new_id = (str(uuid4()) for _ in range(3))

    def item(item_id, currency):
        return {'id': item_id, 'type': 'other', 'title': 'Item',
                'calculation_mode': 'fixed', 'currency': currency, 'unit_price': '10'}

    payload['rates'] = [{'currency': 'EUR', 'rate': '100'}]
    payload['items'] = [item(old_id, 'EUR'), item(retained_id, 'RUB')]
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    payload = editable(response.json())
    payload['rates'] = [{'currency': 'USD', 'rate': '90'}]
    payload['items'] = [entry for entry in payload['items'] if entry['id'] == retained_id]
    payload['items'].append(item(new_id, 'USD'))
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    loaded = authenticated.get(path).json()
    assert {entry['id'] for entry in loaded['items']} == {retained_id, new_id}
    assert len(loaded['rates']) == 1
    assert loaded['rates'][0]['currency'] == 'USD'
    assert Decimal(loaded['rates'][0]['rate']) == Decimal('90')
    assert loaded['calculation']['cost_total'] == '910.00'


def test_explicit_program_shift_preserves_ids_local_hours_and_cost(authenticated):
    trip = create_trip(authenticated, start_date="2028-02-27", end_date="2028-03-01")
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    days = trip["days"]
    stay_id, event_id = str(uuid4()), str(uuid4())
    payload["items"] = [
        {
            "id": stay_id, "day_id": days[0]["id"], "type": "hotel",
            "calculation_mode": "hotel", "title": "Отель", "currency": "RUB", "unit_price": "100",
            "capacity": 2, "check_in": "2028-02-27", "check_out": "2028-03-01",
            "check_in_time": "15:00", "check_out_time": "11:00",
        },
        {
            "id": event_id, "day_id": days[0]["id"], "end_day_id": days[1]["id"],
            "type": "other", "calculation_mode": "fixed", "title": "Ночное событие",
            "currency": "RUB", "unit_price": "25", "start_time": "23:30", "end_time": "01:00",
        },
    ]
    saved_response = authenticated.put(path, json=payload, headers=HEADERS)
    assert saved_response.status_code == 200, saved_response.text
    saved = saved_response.json()
    shifted = editable(saved)
    shifted["start_date"], shifted["end_date"] = "2028-12-30", "2029-01-02"
    expected_dates = ["2028-12-30", "2028-12-31", "2029-01-01", "2029-01-02"]
    for day, new_date in zip(shifted["days"], expected_dates, strict=True):
        day["date"] = new_date
    stay = next(item for item in shifted["items"] if item["id"] == stay_id)
    stay["check_in"], stay["check_out"] = "2028-12-30", "2029-01-02"
    assert authenticated.put(path, json=shifted, headers=HEADERS).status_code == 422
    shifted["shift_program_days"] = 307
    response = authenticated.put(path, json=shifted, headers=HEADERS)
    assert response.status_code == 200, response.text
    loaded = authenticated.get(path).json()
    assert [day["id"] for day in loaded["days"]] == [day["id"] for day in days]
    assert [day["date"] for day in loaded["days"]] == expected_dates
    items = {item["id"]: item for item in loaded["items"]}
    assert items[event_id]["end_day_id"] == days[1]["id"]
    assert items[event_id]["end_time"] == "01:00:00"
    assert items[stay_id]["check_in"] == "2028-12-30"
    assert items[stay_id]["check_out"] == "2029-01-02"
    assert loaded["calculation"]["cost_total"] == saved["calculation"]["cost_total"]
    assert authenticated.put(path, json=shifted, headers=HEADERS).status_code == 409


def test_flight_and_auto_transfer_roundtrip_duplicate_and_preview(authenticated):
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    flight_id, transfer_id = str(uuid4()), str(uuid4())
    metadata = {
        "from_key": f"item:{flight_id}:end", "to_key": "day:end", "mode": "drive",
        "duration_seconds": 540,
        "source_signature": '[[35.68,139.76,"02:00"],[35.7,139.8,"03:00"]]',
    }
    payload["items"] = [
        {"id": flight_id, "day_id": trip["days"][0]["id"], "type": "flight",
         "title": "Flight", "calculation_mode": "fixed", "currency": "RUB", "unit_price": "120",
         "departure_country_code": "RU", "departure_city": "Москва",
         "arrival_country_code": "JP", "arrival_city": "Токио"},
        {"id": transfer_id, "day_id": trip["days"][0]["id"], "type": "transfer",
         "subtype": "car", "title": "Car", "calculation_mode": "fixed", "currency": "RUB",
         "included": False, "price_pending": True, "auto_transfer": metadata},
    ]
    payload["items"][1].update(departure_label="Терминал", arrival_label="Гостиница")
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    saved = response.json()
    assert authenticated.get(path).json() == saved
    by_id = {item["id"]: item for item in saved["items"]}
    assert by_id[flight_id]["departure_city"] == "Москва"
    assert by_id[flight_id]["arrival_country_code"] == "JP"
    assert by_id[transfer_id]["auto_transfer"] == metadata
    assert by_id[transfer_id]["price_pending"] is True
    assert by_id[transfer_id]["departure_label"] == "Терминал"
    assert by_id[transfer_id]["arrival_label"] == "Гостиница"
    assert saved["calculation"]["cost_total"] == "120.00"
    copied = authenticated.post(path + "/duplicate", headers=HEADERS).json()
    flight = next(item for item in copied["items"] if item["type"] == "flight")
    transfer = next(item for item in copied["items"] if item["type"] == "transfer")
    assert flight["departure_city"] == "Москва" and flight["arrival_city"] == "Токио"
    assert transfer["price_pending"] is True
    assert transfer["departure_label"] == "Терминал" and transfer["arrival_label"] == "Гостиница"
    assert transfer["auto_transfer"] == {**metadata, "from_key": f"item:{flight['id']}:end"}
    assert authenticated.get(f"/api/trips/{copied['id']}").json() == copied
    preview = authenticated.get(path + "/preview").text
    assert "auto_transfer" not in preview and "source_signature" not in preview
    assert "price_pending" not in preview
    priced = editable(saved)
    priced_transfer = next(item for item in priced["items"] if item["id"] == transfer_id)
    priced_transfer.update(price_pending=False, included=True, unit_price="50")
    response = authenticated.put(path, headers=HEADERS, json=priced)
    assert response.status_code == 200, response.text
    assert response.json()["calculation"]["cost_total"] == "170.00"
    legacy = editable(response.json())
    legacy_transfer = next(item for item in legacy["items"] if item["id"] == transfer_id)
    legacy_transfer["auto_transfer"]["source_signature"] = f"legacy:item:{flight_id}:end"
    response = authenticated.put(path, headers=HEADERS, json=legacy)
    assert response.status_code == 200, response.text
    copied_response = authenticated.post(path + "/duplicate", headers=HEADERS)
    assert copied_response.status_code == 201, copied_response.text
    copied = copied_response.json()
    transfer = next(item for item in copied["items"] if item["type"] == "transfer")
    assert transfer["auto_transfer"]["source_signature"] == ""


def test_flight_and_auto_transfer_invalid_data_rejected_atomically(authenticated):
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    base = editable(trip)
    item = {"day_id": trip["days"][0]["id"], "type": "transfer", "subtype": "walk",
            "calculation_mode": "fixed", "title": "Walk", "currency": "RUB"}
    metadata = {"from_key": "day:start", "to_key": "day:end", "mode": "walk",
                "duration_seconds": 540, "source_signature": "snapshot"}
    changes = [
        {"departure_country_code": []}, {"departure_country_code": "ZZ"},
        {"arrival_country_code": "rus"}, {"arrival_country_code": "ru"},
        {"departure_city": "x" * 121}, {"arrival_city": "bad\x00city"},
        {"price_pending": True, "included": True},
        *[{"auto_transfer": {**metadata, **change}} for change in (
            {"from_key": "item:bad:start"}, {"to_key": "day:start"}, {"mode": "transit"},
            {"duration_seconds": -1}, {"duration_seconds": "NaN"},
            {"duration_seconds": True}, {"duration_seconds": 1.5},
            {"source_signature": "x" * 2001}, {"source_signature": "bad\x00signature"},
        )],
    ]
    for change in changes:
        payload = {**base, "items": [{**item, **change}]}
        response = authenticated.put(path, headers=HEADERS, json=payload)
        assert response.status_code == 422, (change, response.text)
        assert authenticated.get(path).json() == trip
    accepted = authenticated.put(path, headers=HEADERS, json={**base, "items": [item]})
    assert accepted.status_code == 200, accepted.text
    saved = accepted.json()["items"][0]
    assert saved["auto_transfer"] is None and saved["price_pending"] is False
    assert saved["departure_country_code"] is None and saved["arrival_city"] == ""


def test_map_places_and_day_preferences_roundtrip_and_duplicate(authenticated):
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    place = {
        "name": "Hotel", "address": "Tokyo", "latitude": 35.68, "longitude": 139.76,
        "provider": "manual", "source_url": "https://example.com/place",
    }
    destination = {**place, "name": "Airport", "longitude": 140.39}
    item_id = str(uuid4())
    payload["days"][0].update(
        map_start=place, map_end=destination,
        map_leg_modes=[
            {"from_key": "day:start", "to_key": f"item:{item_id}:start", "mode": "walk"},
            {"from_key": f"item:{item_id}:end", "to_key": "day:end", "mode": "transit"},
        ],
    )
    payload["items"] = [{
        "id": item_id, "day_id": trip["days"][0]["id"], "type": "flight",
        "calculation_mode": "fixed", "title": "Flight", "currency": "RUB",
        "unit_price": "120", "map_place": place, "map_end_place": destination,
        "start_time": "23:00", "end_time": "02:00",
    }]
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    saved = response.json()
    assert saved["items"][0]["map_place"]["latitude"] == 35.68
    assert saved["items"][0]["map_end_place"]["name"] == "Airport"
    assert saved["calculation"]["cost_total"] == "120.00"
    assert authenticated.get(path).json() == saved
    repeated = authenticated.put(path, headers=HEADERS, json=editable(saved))
    assert repeated.status_code == 200, repeated.text
    saved = repeated.json()
    copied_response = authenticated.post(path + "/duplicate", headers=HEADERS)
    assert copied_response.status_code == 201, copied_response.text
    copied = copied_response.json()
    copied_item = copied["items"][0]
    assert copied_item["id"] != item_id
    assert copied_item["map_place"] == saved["items"][0]["map_place"]
    assert copied_item["map_end_place"] == saved["items"][0]["map_end_place"]
    assert copied["days"][0]["map_start"] == saved["days"][0]["map_start"]
    assert copied["days"][0]["map_end"] == saved["days"][0]["map_end"]
    assert copied["days"][0]["map_leg_modes"] == [
        {"from_key": "day:start", "to_key": f"item:{copied_item['id']}:start", "mode": "walk"},
        {"from_key": f"item:{copied_item['id']}:end", "to_key": "day:end", "mode": "transit"},
    ]
    assert copied["calculation"]["cost_total"] == "120.00"
    preview = authenticated.get(path + "/preview").text
    assert "map_place" not in preview and "map_start" not in preview


@pytest.mark.parametrize("field", ["map_start", "map_end", "map_leg_modes"])
def test_map_only_day_removal_needs_confirmation_and_preserves_other_days(authenticated, field):
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    place = {
        "name": "Hotel", "address": "", "latitude": 35, "longitude": 139,
        "provider": "manual",
    }
    value = ([{"from_key": "day:start", "to_key": "day:end", "mode": "drive"}]
             if field == "map_leg_modes" else place)
    payload["days"][4][field] = value
    payload["days"][0]["map_start"] = place
    saved_response = authenticated.put(path, headers=HEADERS, json=payload)
    assert saved_response.status_code == 200, saved_response.text
    saved = saved_response.json()
    shortened = editable(saved)
    shortened.update(end_date="2026-10-03", days=[])
    rejected = authenticated.put(path, headers=HEADERS, json=shortened)
    assert rejected.status_code == 409, rejected.text
    assert rejected.json()["code"] == "DATE_REMOVAL_REQUIRED"
    assert rejected.json()["details"]["dates"] == ["2026-10-05"]
    assert authenticated.get(path).json() == saved
    confirmed = authenticated.put(
        path + "?confirm_date_removal=true", headers=HEADERS, json=shortened
    )
    assert confirmed.status_code == 200, confirmed.text
    assert len(confirmed.json()["days"]) == 3
    assert confirmed.json()["days"][0]["map_start"] == saved["days"][0]["map_start"]


def test_map_validation_rejects_invalid_places_and_preferences_atomically(authenticated):
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    base = editable(trip)
    place = {
        "name": "Hotel", "address": "", "latitude": 35, "longitude": 139,
        "provider": "manual",
    }
    for change in (
        {"name": ""}, {"name": " "}, {"name": "x" * 201}, {"address": "x" * 501},
        {"latitude": 91}, {"longitude": -181}, {"latitude": "NaN"},
        {"longitude": "Infinity"}, {"latitude": True}, {"latitude": "35"},
        {"provider": "unknown"}, {"provider_place_id": "x" * 301},
        {"source_url": "javascript:alert(1)"}, {"source_url": "https:///missing"},
        {"source_url": "https://user:password@example.com"},
        {"source_url": "https://example.com/" + "x" * 2000},
        {"source_url": "https://example.com/\x00"},
    ):
        payload = deepcopy(base)
        payload["days"][0]["map_start"] = {**place, **change}
        rejected = authenticated.put(path, headers=HEADERS, json=payload)
        assert rejected.status_code == 422, (change, rejected.text)
        assert authenticated.get(path).json() == trip

    leg = {"from_key": "day:start", "to_key": "day:end", "mode": "walk"}
    for modes in (
        [leg, {**leg, "mode": "drive"}], [leg] * 20003,
        [{**leg, "mode": "airplane"}], [{**leg, "to_key": "day:start"}],
        [{**leg, "from_key": "item:invalid:start"}],
    ):
        payload = deepcopy(base)
        payload["days"][0]["map_leg_modes"] = modes
        rejected = authenticated.put(path, headers=HEADERS, json=payload)
        assert rejected.status_code == 422, rejected.text
        assert authenticated.get(path).json() == trip

    # Stale identities can result from deleting or moving an event: keep the harmless preference.
    stale_key = f"item:{uuid4()}:end"
    base["days"][0]["map_leg_modes"] = [{**leg, "from_key": stale_key}]
    accepted = authenticated.put(path, headers=HEADERS, json=base)
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["days"][0]["map_leg_modes"][0]["from_key"] == stale_key


def test_meal_subtype_roundtrip_and_client_preview(authenticated):
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    payload["items"] = [{
        "day_id": trip["days"][0]["id"],
        "type": "meal", "subtype": "restaurant", "calculation_mode": "per_person",
        "title": "Ужин", "currency": "RUB", "unit_price": "350",
    }]
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    item = response.json()["items"][0]
    assert item["type"] == "meal"
    assert item["subtype"] == "restaurant"
    assert response.json()["calculation"]["by_type"]["meal"] == "1750.00"
    assert response.json()["calculation"]["cost_total"] == "1750.00"
    assert authenticated.get(path).json()["items"][0] == item
    preview = authenticated.get(path + "/preview").json()["days"][0]["items"][0]
    assert preview["type"] == "meal"
    assert preview["subtype"] == "restaurant"
    assert "unit_price" not in preview
    assert "normalized_amount" not in preview


def test_item_subtype_and_airport_minutes_validation(authenticated):
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    base = editable(trip)
    base["items"] = [{
        "day_id": trip["days"][0]["id"], "type": "flight",
        "calculation_mode": "fixed", "title": "Рейс", "currency": "RUB",
    }]
    saved = authenticated.put(path, headers=HEADERS, json=base)
    assert saved.status_code == 200, saved.text
    flight = saved.json()["items"][0]
    assert flight["subtype"] is None
    assert (flight["airport_before_minutes"], flight["airport_after_minutes"]) == (180, 60)

    for invalid in (
        {"subtype": "restaurant"},
        {"airport_before_minutes": -1},
        {"airport_after_minutes": 1441},
        {"airport_after_minutes": None},
    ):
        payload = editable(saved.json())
        payload["items"][0].update(invalid)
        assert authenticated.put(path, headers=HEADERS, json=payload).status_code == 422

    payload = editable(saved.json())
    payload["items"][0].update({"airport_before_minutes": 0, "airport_after_minutes": 1440})
    changed = authenticated.put(path, headers=HEADERS, json=payload)
    assert changed.status_code == 200, changed.text
    assert changed.json()["items"][0]["airport_before_minutes"] == 0
    assert changed.json()["items"][0]["airport_after_minutes"] == 1440
    duplicate = authenticated.post(path + "/duplicate", headers=HEADERS)
    assert duplicate.status_code == 201, duplicate.text
    assert duplicate.json()["items"][0]["airport_before_minutes"] == 0
    assert duplicate.json()["items"][0]["airport_after_minutes"] == 1440


def test_schedule_fields_survive_save_reopen_duplicate_and_keep_preview_private(authenticated):
    client = authenticated
    trip = create_trip(client)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    payload["days"][0]["status"] = "День вылета"
    payload["days"][1]["status"] = "День прилёта"
    payload["items"] = [
        {
            "id": str(uuid4()), "day_id": trip["days"][0]["id"],
            "end_day_id": trip["days"][1]["id"], "type": "flight",
            "calculation_mode": "fixed", "title": "Ночной рейс", "currency": "RUB",
            "unit_price": "120", "start_time": "23:00", "end_time": "02:00",
            "external_url": "https://example.com/ticket", "publish_external_url": True,
        },
        {
            "id": str(uuid4()), "day_id": trip["days"][1]["id"],
            "type": "hotel", "calculation_mode": "hotel", "title": "Отель",
            "currency": "RUB", "unit_price": "100", "capacity": 2,
            "check_in": "2026-10-02", "check_in_time": "15:00",
            "check_out": "2026-10-04", "check_out_time": "11:00",
            "external_url": "https://example.com/hotel",
        },
    ]
    response = client.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    saved = response.json()
    assert [day["status"] for day in saved["days"][:2]] == ["День вылета", "День прилёта"]
    flight = next(item for item in saved["items"] if item["type"] == "flight")
    hotel = next(item for item in saved["items"] if item["type"] == "hotel")
    assert flight["end_day_id"] == trip["days"][1]["id"]
    assert flight["external_url"] == "https://example.com/ticket"
    assert flight["publish_external_url"] is True
    assert hotel["publish_external_url"] is False
    assert hotel["check_in_time"] == "15:00:00"
    assert hotel["check_out_time"] == "11:00:00"
    assert saved["calculation"]["cost_total"] == "720.00"
    assert client.get(path).json() == saved
    duplicate = client.post(path + "/duplicate", headers=HEADERS)
    assert duplicate.status_code == 201, duplicate.text
    copied = duplicate.json()
    assert copied["id"] != saved["id"]
    assert [day["status"] for day in copied["days"]] == [day["status"] for day in saved["days"]]
    copied_flight = next(item for item in copied["items"] if item["type"] == "flight")
    copied_hotel = next(item for item in copied["items"] if item["type"] == "hotel")
    assert copied_flight["end_day_id"] == copied["days"][1]["id"]
    assert copied_flight["end_day_id"] != flight["end_day_id"]
    assert copied_flight["start_time"] == "23:00:00"
    assert copied_flight["end_time"] == "02:00:00"
    assert copied_flight["external_url"] == "https://example.com/ticket"
    assert copied_flight["publish_external_url"] is True
    assert copied_hotel["publish_external_url"] is False
    assert copied_hotel["check_in_time"] == "15:00:00"
    assert copied_hotel["check_out_time"] == "11:00:00"
    assert copied_hotel["external_url"] == "https://example.com/hotel"
    assert copied["calculation"]["cost_total"] == "720.00"
    assert client.get(f"/api/trips/{copied['id']}").json() == copied
    assert client.get(path).json() == saved
    preview = client.get(path + "/preview").json()
    assert "status" not in preview["days"][0]
    assert "end_day_id" not in preview["days"][0]["items"][0]
    assert "external_url" not in preview["days"][0]["items"][0]


def test_schedule_rejects_invalid_end_day_time_and_link_without_changing_trip(authenticated):
    client = authenticated
    trip = create_trip(client)
    other = create_trip(client)
    path = f"/api/trips/{trip['id']}"
    base = editable(trip)
    base["items"] = [{
        "id": str(uuid4()), "day_id": trip["days"][1]["id"],
        "type": "flight", "calculation_mode": "fixed", "title": "Рейс",
        "currency": "RUB", "unit_price": "50", "start_time": "18:00",
        "end_time": "20:00",
    }]
    for changes in (
        {"end_day_id": other["days"][2]["id"]},
        {"end_day_id": trip["days"][0]["id"]},
        {"end_day_id": trip["days"][1]["id"], "end_time": "17:00"},
        {"external_url": "javascript:alert(1)"},
        {"external_url": "https:///missing-host"},
        {"external_url": "https://example.com/has space"},
    ):
        invalid = deepcopy(base)
        invalid["items"][0].update(changes)
        response = client.put(path, headers=HEADERS, json=invalid)
        assert response.status_code == 422, response.text
        assert client.get(path).json() == trip
    # Older overnight records have no end_day_id and remain editable.
    base["items"][0].update(start_time="23:00", end_time="02:00")
    accepted = client.put(path, headers=HEADERS, json=base)
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["items"][0]["end_day_id"] is None
    assert accepted.json()["calculation"]["cost_total"] == "50.00"


def test_end_day_outside_trip_range_is_rejected_by_save_and_calculate(authenticated):
    client = authenticated
    trip = create_trip(client)
    path = f"/api/trips/{trip['id']}"
    invalid = editable(trip)
    outside = {**invalid["days"][4], "id": str(uuid4()), "date": "2026-10-06"}
    invalid["days"].append(outside)
    invalid["items"] = [{
        "id": str(uuid4()), "day_id": trip["days"][0]["id"],
        "end_day_id": outside["id"], "type": "flight", "calculation_mode": "fixed",
        "title": "Рейс", "currency": "RUB", "unit_price": "50",
        "start_time": "23:00", "end_time": "02:00",
    }]
    saved = client.put(path + "?confirm_date_removal=true", headers=HEADERS, json=invalid)
    assert saved.status_code == 422, saved.text
    assert client.get(path).json() == trip
    calculation = client.post(
        "/api/trips/calculate", headers=HEADERS,
        json={key: value for key, value in invalid.items() if key != "version"},
    )
    assert calculation.status_code == 422, calculation.text
    assert "день окончания" in calculation.json()["message"]


@pytest.mark.parametrize(("mode", "cost"), [("hotel", "420.00"), ("per_person_per_day", "1620.00")])
def test_shortening_trip_confirms_removal_of_end_day_and_crossing_hotel(authenticated, mode, cost):
    client = authenticated
    trip = create_trip(client)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    payload["items"] = [
        {"id": str(uuid4()), "day_id": trip["days"][0]["id"],
         "end_day_id": trip["days"][4]["id"], "type": "flight",
         "calculation_mode": "fixed", "title": "Рейс", "currency": "RUB",
         "unit_price": "120", "start_time": "23:00", "end_time": "02:00"},
        {"id": str(uuid4()), "day_id": trip["days"][1]["id"],
         "type": "hotel", "calculation_mode": mode, "title": "Отель", "duration_days": 3,
         "currency": "RUB", "unit_price": "100", "capacity": 5,
         "check_in": "2026-10-02", "check_out": "2026-10-05"},
    ]
    saved = client.put(path, headers=HEADERS, json=payload).json()
    assert saved["calculation"]["cost_total"] == cost
    shorter = editable(saved)
    shorter["end_date"] = "2026-10-03"
    refused = client.put(path, headers=HEADERS, json=shorter)
    assert refused.status_code == 409
    assert refused.json()["code"] == "DATE_REMOVAL_REQUIRED"
    assert refused.json()["details"]["dates"] == ["2026-10-04", "2026-10-05"]
    assert client.get(path).json() == saved
    confirmed = client.put(path + "?confirm_date_removal=true", headers=HEADERS, json=shorter)
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["items"] == []
    assert confirmed.json()["calculation"]["cost_total"] == "0.00"
    assert client.get(path).json() == confirmed.json()


def test_shortening_trip_requires_confirmation_when_only_event_end_day_is_removed(authenticated):
    client = authenticated
    trip = create_trip(client)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    payload["items"] = [{
        "id": str(uuid4()), "day_id": trip["days"][0]["id"],
        "end_day_id": trip["days"][4]["id"], "type": "flight",
        "calculation_mode": "fixed", "title": "Night flight", "currency": "RUB",
        "unit_price": "120", "start_time": "23:00", "end_time": "02:00",
    }]
    response = client.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    saved = response.json()

    shortened = editable(saved)
    shortened["end_date"] = "2026-10-04"
    refused = client.put(path, headers=HEADERS, json=shortened)
    assert refused.status_code == 409, refused.text
    assert refused.json()["code"] == "DATE_REMOVAL_REQUIRED"
    assert refused.json()["details"]["dates"] == ["2026-10-05"]
    assert client.get(path).json() == saved

    invalid = deepcopy(shortened)
    invalid["items"][0]["external_url"] = "javascript:alert(1)"
    rejected = client.put(path + "?confirm_date_removal=true", headers=HEADERS, json=invalid)
    assert rejected.status_code == 422, rejected.text
    assert client.get(path).json() == saved

    confirmed = client.put(path + "?confirm_date_removal=true", headers=HEADERS, json=shortened)
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["items"] == []
    assert confirmed.json()["calculation"]["cost_total"] == "0.00"
    assert client.get(path).json() == confirmed.json()


def test_trip_aggregate_crud_duplicate_preview_and_reopen(authenticated):
    client = authenticated
    trip = create_trip(client, internal_note="СЕКРЕТ поездки", client_note="Заметка клиенту")
    assert len(trip["days"]) == 5 and trip["version"] == 1
    assert trip["calculation"]["cost_total"] == "0.00"
    payload = editable(trip)
    payload["days"][0].update(
        country="Япония", city="Токио", internal_note="СЕКРЕТ дня", client_note="Дневная заметка"
    )
    payload["rates"] = [{"currency": "EUR", "rate": "96.20"}]
    payload["items"] = [
        {
            "id": str(uuid4()),
            "day_id": trip["days"][0]["id"],
            "type": "flight",
            "calculation_mode": "fixed",
            "title": "Ночной рейс",
            "unit_price": "10",
            "quantity": "2",
            "currency": "EUR",
            "position": 3,
            "internal_note": "СЕКРЕТ элемента",
            "client_note": "Окно",
            "start_time": "23:00",
            "end_time": "02:00",
        }
    ]
    response = client.put(f"/api/trips/{trip['id']}", headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    saved = response.json()
    assert saved["version"] == 2 and saved["calculation"]["cost_total"] == "1924.00"
    assert saved["items"][0]["original_amount"] == "20.00"
    assert saved["items"][0]["normalized_amount"] == "1924.00"
    reopened = client.get(f"/api/trips/{trip['id']}").json()
    assert reopened == saved
    listed = client.get("/api/trips").json()[0]
    assert listed["countries"] == ["Япония"] and listed["cities"] == ["Токио"]
    preview = client.get(f"/api/trips/{trip['id']}/preview")
    assert preview.status_code == 200 and "СЕКРЕТ" not in preview.text
    assert preview.json()["client_note"] == "Заметка клиенту"
    assert preview.json()["days"][0]["client_note"] == "Дневная заметка"
    assert preview.json()["days"][0]["items"][0]["client_note"] == "Окно"
    forbidden = {"unit_price", "rates", "cost_total", "profit", "internal_note", "pricing_percent"}
    assert not any(f'"{key}"' in preview.text for key in forbidden)
    duplicate = client.post(f"/api/trips/{trip['id']}/duplicate", headers=HEADERS)
    assert duplicate.status_code == 201, duplicate.text
    copy = duplicate.json()
    assert copy["version"] == 1 and copy["id"] != trip["id"]
    assert copy["internal_title"] == "Маршрут — копия"
    assert {day["id"] for day in copy["days"]}.isdisjoint(day["id"] for day in trip["days"])
    assert copy["items"][0]["id"] != saved["items"][0]["id"]
    changed = editable(copy)
    changed["status"] = "archived"
    changed["items"][0]["unit_price"] = "1"
    assert client.put(f"/api/trips/{copy['id']}", headers=HEADERS, json=changed).status_code == 200
    assert client.get(f"/api/trips/{trip['id']}").json() == saved
    assert client.delete(f"/api/trips/{copy['id']}", headers=HEADERS).status_code == 204
    assert client.get(f"/api/trips/{copy['id']}").status_code == 404


def test_multi_day_api_totals_survive_reopen_and_recalculate_without_double_count(authenticated):
    client = authenticated
    trip = create_trip(client, participants=5)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    payload["items"] = [
        {
            "id": str(uuid4()),
            "day_id": trip["days"][0]["id"],
            "type": "insurance",
            "calculation_mode": "per_person_per_day",
            "title": "Страховка на три дня",
            "currency": "RUB",
            "unit_price": "1.00",
            "quantity": "2",
            "duration_days": 3,
        }
    ]
    saved_response = client.put(path, headers=HEADERS, json=payload)
    assert saved_response.status_code == 200, saved_response.text
    saved = saved_response.json()
    assert saved["calculation"]["cost_total"] == "30.00"
    assert [day["total"] for day in saved["calculation"]["days"]] == [
        "10.00", "10.00", "10.00", "0.00", "0.00"
    ]
    assert client.get(path).json() == saved
    changed = editable(saved)
    changed["participants"] = 9
    grown_response = client.put(path, headers=HEADERS, json=changed)
    assert grown_response.status_code == 200, grown_response.text
    grown = grown_response.json()
    assert grown["calculation"]["cost_total"] == "54.00"
    assert [day["total"] for day in grown["calculation"]["days"]] == [
        "18.00", "18.00", "18.00", "0.00", "0.00"
    ]
    invalid = editable(grown)
    invalid["items"][0]["duration_days"] = 6
    rejected = client.put(path, headers=HEADERS, json=invalid)
    assert rejected.status_code == 422
    assert "число дней" in rejected.json()["message"]
    assert client.get(path).json() == grown
    shortened = editable(grown)
    shortened["end_date"] = "2026-10-02"
    rejected_shrink = client.put(
        path + "?confirm_date_removal=true", headers=HEADERS, json=shortened
    )
    assert rejected_shrink.status_code == 422
    assert "число дней" in rejected_shrink.json()["message"]
    assert client.get(path).json() == grown


def test_saved_legacy_overflow_stays_readable_until_admin_repairs_it(authenticated, db):
    client = authenticated
    trip = create_trip(client)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    payload["items"] = [{
        "id": str(uuid4()), "day_id": trip["days"][2]["id"], "type": "rental",
        "calculation_mode": "per_day", "title": "Старый многодневный расход",
        "currency": "RUB", "unit_price": "1", "quantity": "1", "duration_days": 3,
    }]
    saved = client.put(path, headers=HEADERS, json=payload).json()
    stored = db.get(TripItem, UUID(saved["items"][0]["id"]))
    stored.day_id = UUID(trip["days"][4]["id"])
    db.commit()
    legacy = client.get(path)
    assert legacy.status_code == 200
    assert [day["total"] for day in legacy.json()["calculation"]["days"]] == [
        "0.00", "0.00", "0.00", "0.00", "3.00"
    ]
    assert client.put(path, headers=HEADERS, json=editable(legacy.json())).status_code == 422
    corrected = editable(legacy.json())
    corrected["items"][0]["day_id"] = trip["days"][2]["id"]
    repaired = client.put(path, headers=HEADERS, json=corrected)
    assert repaired.status_code == 200, repaired.text
    assert [day["total"] for day in repaired.json()["calculation"]["days"]] == [
        "0.00", "0.00", "1.00", "1.00", "1.00"
    ]


def test_versions_date_removal_and_omitted_days_protect_saved_data(authenticated):
    client = authenticated
    trip = create_trip(client)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    payload["days"][4]["client_note"] = "Нельзя потерять"
    saved = client.put(path, headers=HEADERS, json=payload).json()
    conflict = client.put(path, headers=HEADERS, json=payload)
    assert conflict.status_code == 409 and conflict.json()["code"] == "VERSION_CONFLICT"
    assert client.get(path).json() == saved
    cleared = editable(saved)
    cleared["end_date"] = "2026-10-03"
    cleared["days"][4]["client_note"] = ""
    rejected = client.put(path, headers=HEADERS, json=cleared)
    assert rejected.status_code == 409
    shortened = editable(saved)
    shortened.update(end_date="2026-10-03", days=[])
    rejected = client.put(path, headers=HEADERS, json=shortened)
    assert rejected.status_code == 409, rejected.text
    assert rejected.json()["code"] == "DATE_REMOVAL_REQUIRED"
    assert rejected.json()["details"]["dates"] == ["2026-10-05"]
    assert client.get(path).json() == saved
    omitted = editable(saved)
    omitted["days"] = []
    unchanged = client.put(path, headers=HEADERS, json=omitted).json()
    assert unchanged["days"][4]["client_note"] == "Нельзя потерять"
    shortened["version"] = unchanged["version"]
    response = client.put(path + "?confirm_date_removal=true", headers=HEADERS, json=shortened)
    assert response.status_code == 200, response.text
    assert len(response.json()["days"]) == 3
    expanded = editable(response.json())
    expanded["end_date"] = "2026-10-06"
    response = client.put(path, headers=HEADERS, json=expanded)
    assert response.status_code == 200 and len(response.json()["days"]) == 6


def test_nested_ownership_validation_and_all_routes_require_session(authenticated):
    client = authenticated
    first = create_trip(client)
    second = create_trip(client)
    path = f"/api/trips/{second['id']}"
    payload = editable(second)
    payload["days"][0]["id"] = first["days"][0]["id"]
    response = client.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 422
    assert client.get(path).json() == second
    payload = editable(second)
    payload["items"] = [
        {
            "id": str(uuid4()),
            "day_id": first["days"][0]["id"],
            "type": "other",
            "calculation_mode": "manual",
            "title": "Неверный день",
            "currency": "RUB",
            "unit_price": "100",
        }
    ]
    assert client.put(path, headers=HEADERS, json=payload).status_code == 422
    payload["items"][0].update(day_id=second["days"][0]["id"], currency="EUR")
    assert client.put(path, headers=HEADERS, json=payload).status_code == 422
    assert client.get(path).json() == second
    assert client.post("/api/auth/logout", headers=HEADERS).status_code == 204
    for method, route, body in [
        ("GET", "/api/trips", None),
        ("GET", path, None),
        ("GET", path + "/preview", None),
        ("POST", path + "/duplicate", None),
        ("DELETE", path, None),
        ("PUT", path, editable(second)),
        (
            "POST",
            "/api/trips",
            {
                "internal_title": "X",
                "start_date": "2026-10-01",
                "end_date": "2026-10-01",
                "participants": 1,
            },
        ),
        (
            "POST",
            "/api/trips/calculate",
            {key: value for key, value in editable(second).items() if key != "version"},
        ),
    ]:
        assert client.request(method, route, headers=HEADERS, json=body).status_code == 401


def test_validation_details_are_actionable_russian(authenticated):
    client = authenticated
    payload = editable(create_trip(client))
    payload.pop("version")
    for field, value, expected in [
        ("participants", 0, "Введите число больше 0"),
        ("participants", "пять", "Введите целое число"),
        ("internal_title", "", "Введите не меньше 1 символов"),
        ("base_currency", "EURO", "Введите код валюты из трёх заглавных латинских букв"),
        ("start_date", "не дата", "Введите дату в формате ГГГГ-ММ-ДД"),
        ("end_date", "2026-09-01", "Дата окончания должна быть не раньше даты начала"),
        ("pricing_percent", "NaN", "Введите конечное число"),
        ("pricing_percent", 1.5, "Передайте денежное значение строкой, например 100.00"),
    ]:
        invalid = {**payload, field: value}
        response = client.post("/api/trips/calculate", headers=HEADERS, json=invalid)
        assert response.status_code == 422, response.text
        assert response.json()["details"][0]["message"] == expected


def test_persisted_recalculation_people_rates_dates_modes_and_order(authenticated):
    client = authenticated
    saved = create_trip(client)
    path = f"/api/trips/{saved['id']}"
    payload = editable(saved)
    person_id, hotel_id, fixed_id = (str(uuid4()) for _ in range(3))
    payload["rates"] = [{"currency": "EUR", "rate": "100"}]
    payload["items"] = [
        {
            "id": person_id,
            "day_id": saved["days"][0]["id"],
            "start_time": "08:00",
            "end_time": "10:00",
            "position": 1,
            "title": "Билеты",
            "type": "flight",
            "calculation_mode": "per_person",
            "currency": "EUR",
            "unit_price": "10",
            "quantity": "2",
        },
        {
            "id": hotel_id,
            "day_id": saved["days"][0]["id"],
            "position": 0,
            "title": "Отель",
            "type": "hotel",
            "calculation_mode": "hotel",
            "currency": "EUR",
            "unit_price": "10",
            "capacity": 2,
            "check_in": "2026-10-01",
            "check_out": "2026-10-05",
            "check_in_time": "15:00",
            "check_out_time": "11:00",
        },
        {
            "id": fixed_id,
            "title": "Сбор",
            "type": "other",
            "calculation_mode": "fixed",
            "currency": "RUB",
            "unit_price": "30",
        },
    ]

    def save(expected):
        nonlocal payload
        response = client.put(path, headers=HEADERS, json=payload)
        assert response.status_code == 200, response.text
        result = response.json()
        assert result["calculation"]["cost_total"] == expected
        assert client.get(path).json() == result
        listed = next(row for row in client.get("/api/trips").json() if row["id"] == saved["id"])
        assert listed["cost_total"] == expected
        payload = editable(result)
        return result

    saved = save("22030.00")
    assert [item["id"] for item in saved["items"] if item["day_id"]] == [hotel_id, person_id]
    payload["participants"] = 3
    save("14030.00")
    payload["rates"][0]["rate"] = "80"
    save("11230.00")
    hotel = next(item for item in payload["items"] if item["id"] == hotel_id)
    hotel.update(check_in="2026-10-02", day_id=saved["days"][1]["id"])
    save("9630.00")
    person = next(item for item in payload["items"] if item["id"] == person_id)
    person.update(calculation_mode="manual", day_id=saved["days"][1]["id"], position=0)
    next(item for item in payload["items"] if item["id"] == hotel_id)["position"] = 1
    saved = save("5630.00")
    assert [item["id"] for item in saved["items"] if item["day_id"]] == [person_id, hotel_id]
    next(item for item in payload["items"] if item["id"] == hotel_id)["included"] = False
    saved = save("830.00")
    assert (
        next(item for item in saved["items"] if item["id"] == hotel_id)["normalized_amount"]
        == "4800.00"
    )
    payload.update(
        base_currency="USD",
        rates=[
            {"currency": "EUR", "rate": "2"},
            {"currency": "RUB", "rate": "0.01"},
        ],
    )
    saved = save("20.30")
    person = next(item for item in saved["items"] if item["id"] == person_id)
    assert person["original_amount"] == "10.00" and person["normalized_amount"] == "20.00"
    assert person["rate_used"] == "2.00000000"
    payload.update(pricing_mode="target_margin", pricing_percent="20")
    saved = save("20.30")
    assert saved["calculation"]["client_price"] == "25.38"
    assert saved["calculation"]["profit"] == "5.08"


def test_new_schedule_event_requires_both_times_on_update(authenticated):
    client = authenticated
    trip = create_trip(client)
    payload = editable(trip)
    payload["items"] = [{
        "id": str(uuid4()), "day_id": trip["days"][0]["id"], "type": "activity",
        "title": "Activity", "calculation_mode": "fixed", "currency": "RUB", "unit_price": "10",
    }]
    payload["validate_event_schedule"] = True
    response = client.put(f"/api/trips/{trip['id']}", headers=HEADERS, json=payload)
    assert response.status_code == 422
    assert "укажите дату и время начала и завершения расписания" in response.text


def test_legacy_update_without_schedule_marker_keeps_incomplete_event_editable(authenticated):
    client = authenticated
    trip = create_trip(client)
    payload = editable(trip)
    payload["items"] = [{
        "id": str(uuid4()), "day_id": trip["days"][0]["id"], "type": "excursion",
        "title": "Excursion", "calculation_mode": "fixed", "currency": "RUB", "unit_price": "10",
    }]
    response = client.put(f"/api/trips/{trip['id']}", headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    issue = next(
        issue for issue in client.get(f"/api/trips/{trip['id']}/validation").json()["issues"]
        if issue["code"] == "missing_required_schedule"
    )
    assert issue["affects_publication"] is True


def test_invalid_hotel_dates_fx_and_subgroup_never_change_saved_trip(authenticated):
    client = authenticated
    trip = create_trip(client)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    payload["rates"] = [{"currency": "EUR", "rate": "100"}]
    payload["items"] = [
        {
            "id": str(uuid4()),
            "title": "Проживание",
            "type": "hotel",
            "calculation_mode": "hotel",
            "currency": "EUR",
            "unit_price": "10",
            "capacity": 2,
            "participants_override": 3,
            "check_in": "2026-10-01",
            "check_out": "2026-10-06",
        }
    ]
    response = client.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    saved = response.json()
    # Checkout on the day after the trip is valid and does not add a sixth day.
    assert len(saved["calculation"]["days"]) == 5
    assert saved["calculation"]["cost_total"] == "10000.00"
    for item_changes, trip_changes in [
        ({"check_in": "2026-09-30"}, {}),
        ({"check_out": "2026-10-07"}, {}),
        ({"check_out": "2026-10-01"}, {}),
        ({"check_out": None}, {}),
        ({"day_id": saved["days"][1]["id"]}, {}),
        ({"capacity": 0}, {}),
        ({}, {"participants": 2}),
        ({}, {"rates": []}),
        ({}, {"base_currency": "USD", "rates": []}),
        ({}, {"rates": [{"currency": "EUR", "rate": "0"}]}),
        ({}, {"rates": [{"currency": "EUR", "rate": "NaN"}]}),
        ({}, {"rates": [{"currency": "EUR", "rate": "100"}, {"currency": "RUB", "rate": "2"}]}),
    ]:
        invalid = editable(saved)
        invalid["items"][0].update(item_changes)
        invalid.update(trip_changes)
        rejected = client.put(path + "?confirm_date_removal=true", headers=HEADERS, json=invalid)
        assert rejected.status_code == 422, rejected.text
        assert client.get(path).json() == saved
    # Removing a general hotel from a shortened trip also requires explicit consent.
    shortened = editable(saved)
    shortened.update(end_date="2026-10-03", items=[])
    rejected = client.put(path, headers=HEADERS, json=shortened)
    assert rejected.status_code == 409 and rejected.json()["code"] == "DATE_REMOVAL_REQUIRED"
    assert rejected.json()["details"]["dates"] == ["2026-10-04", "2026-10-05"]
    assert client.get(path).json() == saved
    confirmed = client.put(path + "?confirm_date_removal=true", headers=HEADERS, json=shortened)
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["calculation"]["cost_total"] == "0.00"


@pytest.mark.parametrize(
    "case", json.loads(VECTORS.read_text(encoding="utf-8"))["cases"], ids=lambda case: case["name"]
)
def test_shared_examples_persist_through_http_and_postgres(authenticated, case):
    client = authenticated
    source = deepcopy(case["input"])
    created = create_trip(
        client,
        **{
            key: source[key]
            for key in ("internal_title", "start_date", "end_date", "participants", "base_currency")
        },
    )
    path = f"/api/trips/{created['id']}"
    response = client.put(path, headers=HEADERS, json={**source, "version": created["version"]})
    assert response.status_code == 200, response.text
    saved = response.json()
    assert client.get(path).json() == saved
    for field, expected in case["expected"].items():
        assert Decimal(saved["calculation"][field]) == Decimal(expected), field
    assert sum(Decimal(day["total"]) for day in saved["calculation"]["days"]) + Decimal(
        saved["calculation"]["general_total"]
    ) == Decimal(saved["calculation"]["cost_total"])


def test_event_stages_roundtrip_and_cost(authenticated):
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    stages = [{"id": str(uuid4()), "title": "Island", "start_time": "10:00",
               "end_time": "11:00", "notes": "Swim", "location": "Maya Bay",
               "address": "Krabi, Thailand", "map_url": "https://example.org/bay"},
              {"id": str(uuid4()), "title": "Legacy", "start_time": None,
               "end_time": None, "notes": ""}]
    payload["items"] = [{"id": str(uuid4()), "day_id": trip["days"][0]["id"],
                         "type": "excursion", "title": "Boat trip", "calculation_mode": "fixed",
                         "currency": "RUB", "unit_price": "100", "stages": stages}]
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    saved = response.json()
    assert saved["items"][0]["stages"] == stages
    assert saved["calculation"]["cost_total"] == "100.00"
    assert authenticated.get(path).json()["items"][0]["stages"] == stages
    copied = authenticated.post(path + "/duplicate", headers=HEADERS).json()
    for original_stage, copied_stage in zip(stages, copied["items"][0]["stages"], strict=True):
        assert copied_stage["id"] != original_stage["id"]
        assert {k: v for k, v in copied_stage.items() if k != "id"} == {
            k: v for k, v in original_stage.items() if k != "id"
        }
    assert authenticated.get(path + "/preview").json()["days"][0]["items"][0]["stages"] == stages


def test_new_item_empty_price_roundtrips_and_invalid_price_is_rejected(authenticated):
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    payload["items"] = [{"type": "other", "title": "Free", "calculation_mode": "fixed",
                         "currency": "RUB", "unit_price": ""}]
    response = authenticated.put(path, headers=HEADERS, json=payload)
    assert response.status_code == 200, response.text
    assert authenticated.get(path).json()["items"][0]["unit_price"] == "0.00"
    saved = editable(response.json())
    for value in ("invalid", "-1"):
        saved["items"][0]["unit_price"] = value
        assert authenticated.put(path, headers=HEADERS, json=saved).status_code == 422


def test_duplicate_work_entry_options_and_draft(authenticated):
    trip = create_trip(authenticated, status="archived")
    path = f"/api/trips/{trip['id']}"
    payload = editable(trip)
    payload["notes"] = [{"id": str(uuid4()), "text": "Private note"}]
    payload["tasks"] = [{"id": str(uuid4()), "text": "Task", "done": True}]
    payload["contacts"] = [{"id": str(uuid4()), "name": "Guide", "role": "", "details": ""}]
    saved = authenticated.put(path, headers=HEADERS, json=payload)
    assert saved.status_code == 200, saved.text
    default = authenticated.post(path + "/duplicate", headers=HEADERS).json()
    assert default["status"] == "draft"
    assert default["notes"][0]["id"] != payload["notes"][0]["id"]
    assert default["tasks"] == [] and default["contacts"] == []
    response = authenticated.post(
        path + "/duplicate?include_tasks=true&include_contacts=true", headers=HEADERS
    )
    assert response.status_code == 201, response.text
    copy = response.json()
    assert copy["tasks"][0]["done"] is False
    assert copy["tasks"][0]["id"] != payload["tasks"][0]["id"]
    assert copy["contacts"][0]["id"] != payload["contacts"][0]["id"]
