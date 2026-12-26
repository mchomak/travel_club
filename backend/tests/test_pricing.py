import json
from copy import deepcopy
from decimal import Decimal
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.pricing import PricingError, calculate_trip
from app.schemas import Calculation, ItemInput, TripInput

VECTORS = Path(__file__).resolve().parents[2] / "shared" / "pricing-vectors.json"


def test_event_stages_validate_and_do_not_change_item_cost():
    data = {"type": "excursion", "title": "Boat trip", "calculation_mode": "fixed",
            "currency": "RUB", "unit_price": "100"}
    stage = {"title": "Island", "start_time": "10:00", "notes": "Swim"}
    item = ItemInput.model_validate({**data, "stages": [stage]})
    assert item.stages[0].title == "Island"
    assert ItemInput.model_validate(data).stages == []
    with pytest.raises(ValidationError):
        ItemInput.model_validate({**data, "stages": [{**stage, "start_time": "25:00"}]})
    trip = {"internal_title": "Trip", "start_date": "2026-10-01", "end_date": "2026-10-01",
            "participants": 2, "days": [{"date": "2026-10-01"}],
            "items": [{**data, "stages": [stage]}]}
    assert calculate_trip(TripInput.model_validate(trip)).cost_total == Decimal("100.00")


def test_typed_event_links_require_safe_http_urls():
    data = {"type": "excursion", "title": "Boat trip", "calculation_mode": "fixed",
            "currency": "RUB", "map_url": "https://example.com/map",
            "booking_url": "https://example.com/book"}
    item = ItemInput.model_validate(data)
    assert item.map_url == data["map_url"]
    assert item.booking_url == data["booking_url"]
    for field in ("map_url", "booking_url"):
        with pytest.raises(ValidationError):
            ItemInput.model_validate({**data, field: "javascript:alert(1)"})


def test_calculation_contract_requires_complete_category_and_type_totals():
    empty = next(
        case["input"]
        for case in json.loads(VECTORS.read_text(encoding="utf-8"))["cases"]
        if case["name"] == "empty"
    )
    actual = calculate_trip(TripInput.model_validate(empty)).model_dump(mode="json")
    assert len(actual["by_type"]) == 10
    assert all(len(day["groups"]) == 4 for day in actual["days"])
    missing_type = deepcopy(actual)
    del missing_type["by_type"]["flight"]
    with pytest.raises(ValidationError):
        Calculation.model_validate(missing_type)
    missing_group = deepcopy(actual)
    del missing_group["days"][0]["groups"]["transport"]
    with pytest.raises(ValidationError):
        Calculation.model_validate(missing_group)


def test_shared_pricing_vectors():
    for case in json.loads(VECTORS.read_text(encoding="utf-8"))["cases"]:
        result = calculate_trip(TripInput.model_validate(case["input"]))
        for field, expected in case["expected"].items():
            assert getattr(result, field) == Decimal(expected), (case["name"], field)
        if "day_totals" in case:
            assert [day.total for day in result.days] == [
                Decimal(value) for value in case["day_totals"]
            ], case["name"]
        if "day_groups" in case:
            assert [day.groups for day in result.days] == [
                {key: Decimal(value) for key, value in groups.items()}
                for groups in case["day_groups"]
            ], case["name"]
        assert sum(day.total for day in result.days) + result.general_total == result.cost_total


def test_distribution_validation_and_extreme_calendar_boundaries():
    vectors = json.loads(VECTORS.read_text(encoding="utf-8"))["cases"]
    for name, portions in [
        ("hotel_five_people_four_nights", ["30000", "30000", "30000", "30000", "0"]),
        ("tiny_hotel_0.02_4_nights", ["0", "0", "0", "0.02", "0"]),
        ("tiny_hotel_0.03_5_nights", ["0", "0", "0", "0", "0.03"]),
    ]:
        value = next(case["input"] for case in vectors if case["name"] == name)
        result = calculate_trip(TripInput.model_validate(value))
        assert [day.total for day in result.days] == [Decimal(amount) for amount in portions]
    initial = deepcopy(vectors[0]["input"])
    for field, value in [
        ("unit_price", "-1"),
        ("unit_price", "NaN"),
        ("unit_price", "Infinity"),
        ("unit_price", 1.2),
        ("quantity", "0"),
        ("capacity", 0),
        ("participants_override", 0),
    ]:
        invalid = deepcopy(initial)
        invalid["items"][0][field] = value
        with pytest.raises(ValidationError):
            TripInput.model_validate(invalid)
    for updates in [
        {"calculation_mode": "capacity"},
        {"participants_override": 4},
        {"currency": "EUR"},
        {"calculation_mode": "hotel"},
        {"unit_price": "999999999999", "quantity": "10000"},
    ]:
        invalid = deepcopy(initial)
        invalid["items"][0].update(updates)
        if "quantity" in updates:
            invalid["participants"] = 10000
        with pytest.raises(PricingError):
            calculate_trip(TripInput.model_validate(invalid))
    invalid = deepcopy(initial)
    invalid.update(pricing_mode="target_margin", pricing_percent="100")
    with pytest.raises(ValidationError):
        TripInput.model_validate(invalid)
    # A hotel-type manual item belongs wholly to its selected day, without hotel-date validation.
    value = deepcopy(initial)
    value["items"][0].update(
        type="hotel",
        calculation_mode="manual",
        unit_price="100",
        check_in="2020-01-01",
        check_out="2020-01-02",
        quantity="50",
    )
    result = calculate_trip(TripInput.model_validate(value))
    assert result.days[0].groups["accommodation"] == Decimal("100")
    # datetime.date's maximum must not overflow when checking checkout against end+1.
    value.update(start_date="9999-12-30", end_date="9999-12-31")
    value["days"][0]["date"] = "9999-12-30"
    value["days"].append(
        {**value["days"][0], "id": "00000000-0000-4000-8000-000000000099", "date": "9999-12-31"}
    )
    value["items"][0].update(
        calculation_mode="hotel", capacity=2, check_in="9999-12-30", check_out="9999-12-31"
    )
    assert calculate_trip(TripInput.model_validate(value)).cost_total == Decimal("200")


def test_multi_day_cost_cannot_extend_beyond_trip_even_when_excluded():
    value = next(
        case["input"]
        for case in json.loads(VECTORS.read_text(encoding="utf-8"))["cases"]
        if case["name"] == "tiny_multi_day_last_cent"
    )
    value = deepcopy(value)
    value["items"][0]["day_id"] = value["days"][1]["id"]
    value["items"][0]["included"] = False
    with pytest.raises(PricingError, match="Малая аренда.*число дней.*пределы поездки"):
        calculate_trip(TripInput.model_validate(value))


def test_empty_price_and_pending_estimate():
    item = {"type": "other", "title": "Item", "calculation_mode": "fixed",
            "currency": "RUB"}
    assert ItemInput.model_validate(item).unit_price == Decimal(0)
    assert ItemInput.model_validate({**item, "unit_price": ""}).unit_price == Decimal(0)
    for value in ("invalid", "-1"):
        with pytest.raises(ValidationError):
            ItemInput.model_validate({**item, "unit_price": value})
    trip = TripInput.model_validate({
        "internal_title": "Trip", "start_date": "2026-10-01", "end_date": "2026-10-01",
        "participants": 1, "days": [{"date": "2026-10-01"}],
        "items": [{**item, "unit_price": "100", "price_pending": True, "included": False}],
    })
    assert calculate_trip(trip).cost_total == Decimal("0.00")


def test_pending_price_defensively_excluded_even_if_included():
    trip = TripInput.model_validate({
        "internal_title": "Trip", "start_date": "2026-10-01", "end_date": "2026-10-01",
        "participants": 1, "days": [{"date": "2026-10-01"}],
        "items": [{"type": "other", "title": "Item", "calculation_mode": "fixed",
                   "currency": "RUB", "unit_price": "100", "included": False,
                   "price_pending": True}],
    })
    trip.items[0] = trip.items[0].model_copy(update={"included": True})
    assert calculate_trip(trip).cost_total == Decimal("0.00")


def test_budget_reference_examples():
    base = {"internal_title": "Trip", "start_date": "2026-10-01", "end_date": "2026-10-03",
            "participants": 4, "days": [{"date": f"2026-10-0{day}"} for day in (1, 2, 3)]}
    vehicle = {"type": "transfer", "title": "Car", "calculation_mode": "capacity",
               "currency": "RUB", "unit_price": "100", "capacity": 4}
    for people, expected in ((4, "100.00"), (5, "200.00")):
        trip = TripInput.model_validate({**base, "participants": people, "items": [vehicle]})
        assert calculate_trip(trip).cost_total == Decimal(expected)
    hotel = {"type": "hotel", "title": "Hotel", "calculation_mode": "hotel",
             "currency": "RUB", "unit_price": "100", "capacity": 2,
             "check_in": "2026-10-01", "check_out": "2026-10-04"}
    trip = TripInput.model_validate({**base, "participants": 5, "items": [hotel]})
    assert calculate_trip(trip).cost_total == Decimal("900.00")
    fixed = {"type": "other", "title": "Cost", "calculation_mode": "fixed",
             "currency": "RUB", "unit_price": "1000"}
    for mode, expected in (("markup", "1200.00"), ("target_margin", "1250.00")):
        trip = TripInput.model_validate({**base, "items": [fixed], "pricing_mode": mode,
                                        "pricing_percent": "20"})
        assert calculate_trip(trip).client_price == Decimal(expected)
