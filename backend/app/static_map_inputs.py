"""Ordered public overview stops and proofs of independent forward geocoding."""

import base64
import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from fastapi import HTTPException
from pydantic import Field, ValidationError
from sqlalchemy import select

from app import static_map_render as render
from app.models import TripDay, TripItem
from app.schemas import DTO, MapPlace


@dataclass(frozen=True)
class MapScope:
    trip_id: UUID
    kind: Literal["overview", "day"] = "overview"
    day_id: UUID | None = None


class StopInput(DTO):
    source_key: str = Field(min_length=1, max_length=100)
    source_hash: str = Field(pattern=r"^[0-9a-f]{64}$")
    confirmation: str | None = Field(default=None, max_length=8192)


class Selection(DTO):
    stops: list[StopInput] = Field(max_length=render.MAX_STOPS)


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"),
                      allow_nan=False).encode()


def digest(value):
    return hashlib.sha256(encode(value)).hexdigest()


def candidates(db, scope):
    """A strict subset of PublicDay and PublicItem. No automatic movements or day pins."""
    if scope.kind != "overview":
        raise ValueError("Day selection is not implemented")
    result = {}

    def add(key, label, context):
        if label and label.strip():
            result[key] = {"source_key": key, "label": label.strip(),
                           "source_hash": digest([key, label.strip(), context])}

    days = db.execute(select(TripDay.id, TripDay.date, TripDay.country, TripDay.city, TripDay.place)
                      .where(TripDay.trip_id == scope.trip_id).order_by(TripDay.date)).all()
    day_context = {day.id: [str(day.date), day.country, day.city] for day in days}
    for day in days:
        for field in ("city", "place") if day.city or day.place else ("country",):
            add(f"day:{day.id}:{field}", getattr(day, field), day_context[day.id])
    items = db.execute(select(
        TripItem.id, TripItem.day_id, TripItem.end_day_id, TripItem.type, TripItem.auto_transfer,
        TripItem.map_place, TripItem.map_end_place, TripItem.departure_city,
        TripItem.arrival_city, TripItem.departure_country_code, TripItem.arrival_country_code,
    ).where(TripItem.trip_id == scope.trip_id)
        .order_by(TripItem.position, TripItem.id)).all()
    for item in items:
        if item.auto_transfer is not None:
            continue
        context = [item.type, day_context.get(item.day_id), day_context.get(item.end_day_id)]
        if item.type == "flight":
            for side in ("departure", "arrival"):
                add(f"item:{item.id}:{side}", getattr(item, f"{side}_city"),
                    [context, getattr(item, f"{side}_country_code")])
        for field in ("map_place", "map_end_place"):
            raw = getattr(item, field)
            if not raw:
                continue
            try:
                place = MapPlace.model_validate(raw)
            except ValidationError:
                continue
            add(f"item:{item.id}:{field}", place.name, [context, place.model_dump()])
    return result


def issue_proof(key, source, place):
    # Per-scope random server key binds even identical-looking stops to the correct trip.
    point = {"latitude": place.latitude, "longitude": place.longitude,
             "provider": "geoapify_forward", "provider_place_id": place.provider_place_id,
             "name": place.name}
    body = encode([source["source_hash"], int(time.time()) + 3600, point])
    return (base64.urlsafe_b64encode(body).decode() + "."
            + hmac.digest(key, body, "sha256").hex())


def confirmed_point(key, source, token):
    try:
        data, sig = token.split(".")
        body = base64.b64decode(data, altchars=b"-_", validate=True)
        if not hmac.compare_digest(hmac.digest(key, body, "sha256").hex(), sig):
            raise ValueError
        source_hash, expires, point = json.loads(body)
        if source_hash != source["source_hash"] or expires < time.time():
            raise ValueError
        return point
    except (ValueError, TypeError, UnicodeError):
        raise HTTPException(422, "Результат поиска устарел. Найдите и подтвердите место снова.")


def prepare(scope, saved, sources):
    stops = []
    points = []
    for entry in saved:
        source = sources.get(entry["source_key"])
        point = entry.get("point")
        valid = bool(source and source["source_hash"] == entry["source_hash"]
                     and point and point.get("provider") == "geoapify_forward")
        stops.append({k: entry[k] for k in ("source_key", "source_hash", "label")}
                     | {"confirmed": valid})
        if valid:
            points.append({**source, **entry["point"]})
    if not points or len(points) != len(stops):
        return stops, [], None
    fingerprint = digest({
        "scope": [str(scope.trip_id), scope.kind, str(scope.day_id)], "points": points,
        "settings": render.SETTINGS, "render_version": render.RENDER_VERSION,
        "selection_version": 1, "viewport": "mercator-padding80", "lines": False,
    })
    return stops, points, fingerprint
