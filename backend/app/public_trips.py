"""Client-facing snapshots and their admin-managed bearer links."""

import json
import re
import secrets
from collections import defaultdict
from datetime import UTC, date, datetime, time, timedelta
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException, Response
from pydantic import Field, ValidationError, field_validator
from sqlalchemy import select
from sqlalchemy.orm.attributes import flag_modified

from app.auth import Admin, Database
from app.models import PublishedTrip, PublishedTripPhoto, Trip, TripDay, TripItem, TripStaticMap
from app.photo_storage import uploaded_photos
from app.schemas import DTO, AutoTransfer, ItemInput, ItemSubtype, ItemType
from app.static_map_inputs import MapScope
from app.static_maps import public_metadata
from app.trip_history import require_version
from app.trip_photos import PhotoId

router = APIRouter(tags=["trip sharing"])
ADMIN_PATH = "/api/trips/{trip_id}/public-link"
# A shared lock pins the saved aggregate while its days and events are read.
ITINERARY_TRIP = select(
    Trip.id,
    Trip.client_title,
    Trip.start_date,
    Trip.end_date,
    Trip.participants,
    Trip.client_note,
    Trip.cover_photo_id,
    Trip.client_intro_color,
    Trip.client_background,
).with_for_update(read=True)


class PublicLink(DTO):
    token: str
    map_warning: str | None = None
    published_version: int
    published_at: datetime


class PublicLinkStatus(DTO):
    active: bool
    token: str | None
    published_version: int | None = None
    published_at: datetime | None = None
    has_changes: bool = False


class PublicPoint(DTO):
    name: str = Field(min_length=1, max_length=200)
    latitude: float = Field(ge=-90, le=90, allow_inf_nan=False, strict=True)
    longitude: float = Field(ge=-180, le=180, allow_inf_nan=False, strict=True)

    @field_validator("name")
    @classmethod
    def valid_name(cls, value: str) -> str:
        if not value.strip() or "\x00" in value:
            raise ValueError("Invalid place name")
        return value


def public_point(value) -> PublicPoint | None:
    if not isinstance(value, dict):
        return None
    try:
        fields = {key: value.get(key) for key in ("name", "latitude", "longitude")}
        return PublicPoint.model_validate(fields)
    except ValidationError:
        return None


class PublicMovement(DTO):
    mode: Literal["drive", "walk"]
    duration_seconds: int


class PublicStage(DTO):
    title: str
    start_time: str | None = None
    end_time: str | None = None
    notes: str = ""
    location: str = ""
    address: str = ""
    map_url: str | None = None


class PublicItem(DTO):
    stages: list[PublicStage] = []
    movement: PublicMovement | None = None
    type: ItemType
    subtype: ItemSubtype | None
    title: str
    description: str
    location: str
    departure_city: str
    arrival_city: str
    departure_label: str
    arrival_label: str
    client_note: str
    client_meeting_instructions: str | None = None
    client_icon: str | None = None
    client_icon_color: str | None = None
    client_text_color: str | None = None
    map_place: PublicPoint | None
    map_end_place: PublicPoint | None
    external_url: str | None
    map_url: str | None
    booking_url: str | None
    start_time: time | None
    end_time: time | None
    end_date: date | None = None
    departure_utc_offset_minutes: int | None
    arrival_utc_offset_minutes: int | None
    check_in: date | None
    check_out: date | None
    check_in_time: time | None
    check_out_time: time | None


class PublicDay(DTO):
    date: date
    photo_id: PhotoId | None
    country: str
    city: str
    place: str
    title: str
    client_note: str
    items: list[PublicItem]


class PublicOverviewMap(DTO):
    width: int
    height: int
    labels: list[str]


class PublicItinerary(DTO):
    client_title: str
    cover_photo_id: PhotoId | None
    start_date: date
    end_date: date
    participants: int
    client_note: str
    client_intro_color: str | None = None
    client_background: str | None = None
    days: list[PublicDay]
    general_items: list[PublicItem]
    overview_map: PublicOverviewMap | None = None
    media_revision: UUID | None = None


class EditorDayIds(DTO):
    id: UUID
    items: list[UUID]


class EditorIds(DTO):
    days: list[EditorDayIds]
    general_items: list[UUID]


class EditorPreview(DTO):
    trip: PublicItinerary
    editor_ids: EditorIds


@router.get(ADMIN_PATH)
def link_status(trip_id: UUID, user: Admin, db: Database) -> PublicLinkStatus:
    trip = db.scalar(select(Trip).where(Trip.id == trip_id).with_for_update(read=True))
    if trip is None:
        raise HTTPException(404, "Поездка не найдена")
    publication = db.get(PublishedTrip, trip_id)
    current = public_itinerary(db, trip).model_dump(mode="json") if publication else None
    if current is not None:
        current["media_revision"] = publication.document.get("media_revision")
    changed = bool(publication and current != publication.document)
    return PublicLinkStatus(active=bool(trip.public_link_token and publication),
                            token=trip.public_link_token if publication else None,
                            published_version=publication.source_version if publication else None,
                            published_at=publication.published_at if publication else None,
                            has_changes=changed)


def locked_link(db: Database, trip_id: UUID, expected_version: int | None) -> Trip:
    if expected_version is None:
        raise HTTPException(422, "expected_version is required")
    trip = db.scalar(select(Trip).where(Trip.id == trip_id).with_for_update())
    if trip is None:
        raise HTTPException(404, "Поездка не найдена")
    require_version(trip.version, expected_version)
    return trip


def publish_link(
    db: Database, trip_id: UUID, *, user, expected_version: int | None,
) -> PublicLink:
    from app.trips import publication_readiness

    trip = locked_link(db, trip_id, expected_version)
    readiness = publication_readiness(db, trip)
    if not readiness["ready"]:
        raise HTTPException(422, {
            "code": "PUBLICATION_NOT_READY",
            "message": "Проверьте замечания перед публикацией",
            "details": readiness,
        })
    document = public_itinerary(db, trip).model_dump(mode="json")
    media_revision = uuid4()
    document["media_revision"] = str(media_revision)
    ids = {document["cover_photo_id"]} | {day["photo_id"] for day in document["days"]}
    ids = {value for value in ids if value and value.startswith("upload-")}
    photos = db.execute(select(uploaded_photos.c.id, uploaded_photos.c.content).where(
        uploaded_photos.c.trip_id == trip_id, uploaded_photos.c.id.in_(ids))).all()
    if len(photos) != len(ids):
        raise HTTPException(422, {
            "code": "PHOTO_UNAVAILABLE", "message": "Не удалось подготовить фотографию",
        })
    map_content = None
    if document["overview_map"]:
        map_content = db.scalar(select(TripStaticMap.content).where(
            TripStaticMap.trip_id == trip_id, TripStaticMap.kind == "overview"))
        if not map_content:
            document["overview_map"] = None
    warning = (None if document["overview_map"] else
               "Обзорная карта недоступна; маршрут опубликован без карты.")
    publication = db.get(PublishedTrip, trip_id)
    if publication is None:
        publication = PublishedTrip(trip_id=trip_id, source_version=trip.version,
                                    published_by=user.id, document=document)
        db.add(publication)
    else:
        publication.photos.clear()
        db.flush()
        publication.source_version = trip.version
        publication.published_by = user.id
        publication.document = document
    publication.published_at = datetime.now(UTC)
    publication.media_revision = media_revision
    publication.map_content = map_content
    publication.photos = [
        PublishedTripPhoto(photo_id=photo.id, content=photo.content) for photo in photos
    ]
    if not trip.public_link_token:
        trip.public_link_token = secrets.token_urlsafe(32)
    flag_modified(trip, "updated_at")
    db.commit()
    return PublicLink(token=trip.public_link_token, map_warning=warning,
                      published_version=publication.source_version,
                      published_at=publication.published_at)


@router.post(ADMIN_PATH)
def issue_link(
    trip_id: UUID, user: Admin, db: Database, expected_version: int | None = None,
) -> PublicLink:
    return publish_link(db, trip_id, user=user, expected_version=expected_version)


@router.post(ADMIN_PATH + "/rotate")
def rotate_link(
    trip_id: UUID, user: Admin, db: Database, expected_version: int | None = None,
) -> PublicLink:
    trip = locked_link(db, trip_id, expected_version)
    publication = db.get(PublishedTrip, trip_id)
    if publication is None or not trip.public_link_token:
        raise HTTPException(409, "Нет активной публикации")
    trip.public_link_token = secrets.token_urlsafe(32)
    flag_modified(trip, "updated_at")
    db.commit()
    return PublicLink(token=trip.public_link_token, published_version=publication.source_version,
                      published_at=publication.published_at)


@router.delete(ADMIN_PATH, status_code=204)
def revoke_link(trip_id: UUID, user: Admin, db: Database, expected_version: int | None = None):
    trip = locked_link(db, trip_id, expected_version)
    trip.public_link_token = None
    flag_modified(trip, "updated_at")
    db.commit()
    return Response(status_code=204)


def public_item(row, dates: dict[UUID, date]) -> PublicItem:
    values = dict(row._mapping)
    values["title"] = (
        values["client_title"] if values["client_title"] is not None else values["title"]
    )
    values["description"] = (
        values["client_description"] if values["client_description"] is not None
        else values["description"]
    )
    stages = []
    for stage in values["stages"] or []:
        clean = {key: stage.get(key) for key in PublicStage.model_fields if key in stage}
        try:
            clean["map_url"] = (
                ItemInput.valid_external_url(clean.get("map_url"))
                if values["publish_external_url"] else None
            )
        except (ValueError, TypeError):
            clean["map_url"] = None
        stages.append(clean)
    values["stages"] = stages
    values["map_place"] = public_point(values["map_place"])
    values["map_end_place"] = public_point(values["map_end_place"])
    for field in ("external_url", "map_url", "booking_url"):
        try:
            values[field] = (
                ItemInput.valid_external_url(values[field])
                if values["publish_external_url"]
                else None
            )
        except (ValueError, TypeError):
            values[field] = None
    item = PublicItem.model_validate({key: values.get(key) for key in PublicItem.model_fields})
    # The editor can retain the previous type's hidden fields in the saved item.
    if item.type == "flight":
        # A flight's hidden location has no provenance, even when both cities are empty.
        item.location = ""
    else:
        item.departure_city = item.arrival_city = ""
    if item.type not in {"transfer", "train_bus", "rental"}:
        item.departure_label = item.arrival_label = ""
    if item.type not in {"flight", "train_bus", "transfer"}:
        item.departure_utc_offset_minutes = item.arrival_utc_offset_minutes = None
    if item.type != "hotel":
        item.check_in = item.check_out = item.check_in_time = item.check_out_time = None
    elif item.check_in or item.check_out:
        item.start_time = item.end_time = None
        return item

    start = dates.get(row.day_id)
    item.end_date = dates.get(row.end_day_id, start)
    if (
        not row.end_day_id
        and start
        and start < date.max
        and item.departure_utc_offset_minutes is None
        and item.start_time
        and item.end_time
        and item.end_time < item.start_time
    ):
        item.end_date = start + timedelta(days=1)
    return item


def day_item_minute(item: PublicItem, day: date) -> int:
    clock = item.start_time
    if item.type == "hotel" and (item.check_in or item.check_out):
        clock = item.check_out_time if item.check_out == day else item.check_in_time
    return clock.hour * 60 + clock.minute if clock is not None else 24 * 60


def current_movement(row, day, rows, trip, days=None) -> PublicMovement | None:
    """Validate saved route provenance against the current itinerary before publication."""
    try:
        meta = AutoTransfer.model_validate(row.auto_transfer)
        signature = json.loads(meta.source_signature)
        if not isinstance(signature, dict) or row.type != "transfer":
            return None
        if row.subtype != ("walk" if meta.mode == "walk" else "taxi"):
            return None
        all_days = days or [day]
        by_date = {value.date.isoformat(): value for value in all_days}
        by_id = {value.id: value for value in all_days}
        source_date = signature["from"]["date"]
        # buildDayRoute creates connection legs from one day's nodes. The saved
        # signature has no route-day or intervening-node history for sources on
        # different dates, so their original adjacency cannot be established.
        # A transfer itself may still depart on the preceding day.
        if source_date != signature["to"]["date"] or source_date not in by_date:
            return None
        route_day = by_date[source_date]
        transport = {"flight", "train_bus", "transfer"}

        def clock(value):
            return value.strftime("%H:%M") if value else None

        def equivalent_clock(value, expected):
            if value is None or expected is None:
                return value is None and expected is None
            return isinstance(value, str) and value in {expected, expected + ":00"}

        def absolute(day_value, value):
            if value is None:
                return None
            return (day_value - date(1970, 1, 1)).days * 1440 + value.hour * 60 + value.minute

        def end_date(item):
            start = by_id.get(item.day_id)
            if start is None:
                return None
            if item.end_day_id:
                target = by_id.get(item.end_day_id)
                return target.date if target else None
            if (
                item.start_time
                and item.end_time
                and item.end_time < item.start_time
                and (
                    item.departure_utc_offset_minutes is None
                    or item.arrival_utc_offset_minutes is None
                )
            ):
                return start.date + timedelta(days=1)
            return start.date

        def resolve(key, side, saved):
            match = re.fullmatch(r"item:([0-9a-f-]{36}):(start|end)", key)
            source = next((item for item in rows if match and str(item.id) == match[1]), None)
            if match and (source is None or source.id == row.id):
                return None
            if not match:
                if key not in {"day:start", "day:end"}:
                    return None
                point = public_point(
                    route_day.map_start if key == "day:start" else route_day.map_end
                )
                actual = {
                    "date": source_date,
                    "time": None,
                    "available": None,
                    "point": [point.latitude, point.longitude] if point else None,
                    "schedule": [],
                }
            else:
                endpoint = match[2]
                point = public_point(
                    source.map_place
                    if endpoint == "start"
                    else source.map_end_place
                    or (None if source.type in transport else source.map_place)
                )
                if not point:
                    return None
                if source.type == "hotel":
                    if (
                        not source.check_in
                        or not source.check_out
                        or not source.check_in <= route_day.date <= source.check_out
                    ):
                        return None
                    event_date = route_day.date
                    event_time = (
                        source.check_out_time
                        if side == "from" and event_date == source.check_out
                        else source.check_in_time
                        if side == "to" and event_date == source.check_in
                        else None
                    )
                    available = absolute(event_date, event_time)
                else:
                    start_day = by_id.get(source.day_id)
                    finish = end_date(source)
                    if not start_day or not finish:
                        return None
                    event_date = finish if endpoint == "end" else start_day.date
                    event_time = source.end_time if endpoint == "end" else source.start_time
                    available = absolute(event_date, event_time)
                    if side == "from":
                        available = absolute(finish, source.end_time) or absolute(
                            start_day.date, source.start_time
                        )
                    if source.type == "flight":
                        both = source.start_time and source.end_time
                        offsets = (
                            source.departure_utc_offset_minutes is not None
                            and source.arrival_utc_offset_minutes is not None
                        )
                        valid = not both or (
                            (
                                absolute(finish, source.end_time)
                                - absolute(start_day.date, source.start_time)
                                + (
                                    source.departure_utc_offset_minutes
                                    - source.arrival_utc_offset_minutes
                                    if offsets
                                    else 0
                                )
                            )
                            > 0
                        )
                        duration = (
                            source.airport_after_minutes
                            if side == "from"
                            else source.airport_before_minutes
                        )
                        anchor = (
                            absolute(finish, source.end_time)
                            if side == "from"
                            else absolute(start_day.date, source.start_time)
                        )
                        if valid and anchor is not None and 0 < duration <= 1440:
                            available = anchor + duration if side == "from" else anchor - duration
                start, finish_time = clock(source.start_time), clock(source.end_time)
                schedule = [
                    source.type,
                    start,
                    finish_time,
                    source.check_in.isoformat() if source.check_in else None,
                    source.check_out.isoformat() if source.check_out else None,
                    clock(source.check_in_time),
                    clock(source.check_out_time),
                    source.airport_before_minutes,
                    source.airport_after_minutes,
                ]
                if (
                    source.departure_utc_offset_minutes is not None
                    and source.arrival_utc_offset_minutes is not None
                ):
                    schedule += [
                        source.departure_utc_offset_minutes,
                        source.arrival_utc_offset_minutes,
                    ]
                actual = {
                    "date": event_date.isoformat(),
                    "time": clock(event_time),
                    "available": available,
                    "point": [point.latitude, point.longitude],
                    "schedule": schedule,
                }
            if not point or not isinstance(saved, dict):
                return None
            # The editor can hold either HH:MM or the API's HH:MM:SS representation.
            saved_schedule = saved.get("schedule")
            if not isinstance(saved_schedule, list) or len(saved_schedule) != len(
                actual["schedule"]
            ):
                return None
            for index, value in enumerate(actual["schedule"]):
                if index in {1, 2, 5, 6}:
                    if not equivalent_clock(saved_schedule[index], value):
                        return None
                elif saved_schedule[index] != value:
                    return None
            if (
                saved.get("date") != actual["date"]
                or not equivalent_clock(saved.get("time"), actual["time"])
                or saved.get("available") != actual["available"]
                or saved.get("point") != actual["point"]
                or set(saved) != set(actual)
            ):
                return None
            return source, point, actual

        first = resolve(meta.from_key, "from", signature["from"])
        second = resolve(meta.to_key, "to", signature["to"])
        if not first or not second or signature.get("v") != 1 or signature.get("mode") != meta.mode:
            return None
        if signature.get("bounds") != [trip.start_date.isoformat(), trip.end_date.isoformat()]:
            return None
        preference = next(
            (
                leg.get("mode")
                for leg in (route_day.map_leg_modes or [])
                if isinstance(leg, dict)
                and leg.get("from_key") == meta.from_key
                and leg.get("to_key") == meta.to_key
            ),
            "drive",
        )
        if preference != meta.mode:
            return None

        # Reconstruct the ordered event nodes on the selected day. Auto transfers
        # are excluded so that their original connection can be checked.
        groups = []
        for item in rows:
            if item.id == row.id or item.type in {"hotel", "insurance"}:
                continue
            if item.type == "other" and not (
                item.start_time or item.map_place or item.map_end_place
            ):
                continue
            start_day = by_id.get(item.day_id)
            finish = end_date(item)
            if not start_day or not finish:
                continue
            nodes = []
            if start_day.date == route_day.date:
                nodes.append((f"item:{item.id}:start", item.start_time))
            if finish == route_day.date and (
                item.type in transport or finish != start_day.date or item.map_end_place
            ):
                nodes.append((f"item:{item.id}:end", item.end_time))
            if nodes:
                groups.append((nodes[0][1] or time.max, item.position, str(item.id), nodes))
        groups.sort(key=lambda group: group[:3])
        event_keys = [key for group in groups for key, _ in group[3]]

        def boundary(side):
            manual = route_day.map_start if side == "start" else route_day.map_end
            if manual:
                return f"day:{side}"
            candidates = []
            for item in rows:
                if item.id == row.id:
                    continue
                finish = end_date(item)
                start_day = by_id.get(item.day_id)
                if (
                    item.type in transport
                    and start_day
                    and finish
                    and start_day.date < route_day.date < finish
                ):
                    # The route starts/ends in transit and has no usable point.
                    return None
                if (
                    item.type in transport
                    and start_day
                    and finish
                    and finish != start_day.date
                    and (
                        finish == route_day.date
                        if side == "start"
                        else start_day.date == route_day.date
                    )
                ):
                    candidates.append(f"item:{item.id}:{'end' if side == 'start' else 'start'}")
            if not candidates:
                candidates = [
                    f"item:{item.id}:start"
                    for item in rows
                    if item.type == "hotel"
                    and item.check_in
                    and item.check_out
                    and item.check_out > item.check_in
                    and (
                        item.check_in < route_day.date <= item.check_out
                        if side == "start"
                        else item.check_in <= route_day.date < item.check_out
                    )
                ]
            return candidates[0] if len(candidates) == 1 else None

        start_key, end_key = boundary("start"), boundary("end")
        nodes = (
            [start_key] + [key for key in event_keys if key not in {start_key, end_key}] + [end_key]
        )
        if not any(a == meta.from_key and b == meta.to_key for a, b in zip(nodes, nodes[1:])):
            return None
        row_start, row_end = public_point(row.map_place), public_point(row.map_end_place)
        if not row_start or not row_end or row_start != first[1] or row_end != second[1]:
            return None
        start_day, finish_day = (
            by_id.get(row.day_id),
            by_id.get(row.end_day_id) if row.end_day_id else by_id.get(row.day_id),
        )
        if not start_day or not finish_day or not row.start_time or not row.end_time:
            return None
        departure, arrival = (
            absolute(start_day.date, row.start_time),
            absolute(finish_day.date, row.end_time),
        )
        target_available = second[2]["available"]
        expected_arrival_day = (
            target_available // 1440
            if target_available is not None
            else (route_day.date - date(1970, 1, 1)).days
        )
        if (
            arrival - departure != (meta.duration_seconds + 59) // 60
            or (first[2]["available"] is not None and departure < first[2]["available"])
            or arrival // 1440 != expected_arrival_day
            or (target_available is not None and arrival > target_available)
        ):
            return None
        return PublicMovement(mode=meta.mode, duration_seconds=meta.duration_seconds)
    except (
        ValueError,
        TypeError,
        KeyError,
        AttributeError,
        StopIteration,
        ValidationError,
        OverflowError,
    ):
        return None


def public_itinerary(db: Database, trip, editor_ids: dict | None = None) -> PublicItinerary:
    day_rows = db.execute(
        select(
            TripDay.id,
            TripDay.date,
            TripDay.country,
            TripDay.city,
            TripDay.place,
            TripDay.title,
            TripDay.client_title,
            TripDay.client_note,
            TripDay.photo_id,
            TripDay.map_leg_modes,
            TripDay.map_start,
            TripDay.map_end,
        )
        .where(TripDay.trip_id == trip.id)
        .order_by(TripDay.date)
    ).all()
    dates = {day.id: day.date for day in day_rows}
    by_day: dict[UUID | None, list[PublicItem]] = defaultdict(list)
    item_ids: dict[int, UUID] = {}
    item_fields = [
        getattr(TripItem, key)
        for key in PublicItem.model_fields
        if key not in {"end_date", "movement"}
    ]
    item_rows = db.execute(
        select(
            TripItem.id,
            TripItem.day_id,
            TripItem.end_day_id,
            TripItem.position,
            TripItem.auto_transfer,
            TripItem.airport_before_minutes,
            TripItem.airport_after_minutes,
            TripItem.publish_external_url,
            TripItem.client_title,
            TripItem.client_description,
            *item_fields,
        )
        .where(TripItem.trip_id == trip.id)
        .order_by(TripItem.position, TripItem.id)
    )
    item_rows = item_rows.all()
    days_by_id = {day.id: day for day in day_rows}
    for row in item_rows:
        item = public_item(row, dates)
        if row.auto_transfer is not None:
            if row.day_id not in days_by_id:
                continue
            item.movement = current_movement(row, days_by_id[row.day_id], item_rows, trip, day_rows)
            if item.movement is None:
                continue
        by_day[row.day_id].append(item)
        item_ids[id(item)] = row.id
    sorted_items = {
        day.id: sorted(by_day[day.id], key=lambda item: day_item_minute(item, day.date))
        for day in day_rows
    }
    if editor_ids is not None:
        editor_ids.update({
            "days": [
                {"id": day.id, "items": [item_ids[id(item)] for item in sorted_items[day.id]]}
                for day in day_rows
            ],
            "general_items": [item_ids[id(item)] for item in by_day[None]],
        })
    return PublicItinerary(
        client_title=trip.client_title,
        start_date=trip.start_date,
        end_date=trip.end_date,
        participants=trip.participants,
        client_note=trip.client_note,
        cover_photo_id=trip.cover_photo_id,
        days=[
            PublicDay(
                date=day.date,
                country=day.country,
                city=day.city,
                place=day.place,
                title=day.client_title if day.client_title is not None else day.title,
                client_note=day.client_note,
                photo_id=day.photo_id,
                items=sorted_items[day.id],
            )
            for day in day_rows
        ],
        general_items=by_day[None],
        client_intro_color=trip.client_intro_color,
        client_background=trip.client_background,
        overview_map=public_metadata(db, MapScope(trip.id)),
    )


@router.get("/api/trips/{trip_id}/public-preview")
def preview_public_trip(
    trip_id: UUID, user: Admin, db: Database, expected_version: int | None = None,
    editor: bool = False,
) -> PublicItinerary | EditorPreview:
    query = ITINERARY_TRIP.add_columns(Trip.version).where(Trip.id == trip_id)
    trip = db.execute(query).one_or_none()
    if trip is None:
        raise HTTPException(404, "Поездка не найдена")
    require_version(trip.version, expected_version)
    if editor:
        editor_ids: dict = {}
        itinerary = public_itinerary(db, trip, editor_ids)
        return EditorPreview(trip=itinerary, editor_ids=EditorIds.model_validate(editor_ids))
    return public_itinerary(db, trip)


@router.get("/api/public/trips/{token}")
def read_public_trip(token: str, db: Database, response: Response) -> PublicItinerary:
    response.headers["Cache-Control"] = "private, no-store"
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
        raise HTTPException(404, "Маршрут недоступен")
    publication = db.scalar(select(PublishedTrip).join(Trip).where(Trip.public_link_token == token))
    if publication is None:
        raise HTTPException(404, "Маршрут недоступен")
    return PublicItinerary.model_validate(publication.document)
