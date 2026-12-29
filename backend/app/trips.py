"""Transactional trip aggregate API. Calculation snapshots are server owned."""

import base64
import binascii
import re
from datetime import UTC, datetime, timedelta
from typing import Literal
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

from fastapi import APIRouter, Header, HTTPException, Response
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from sqlalchemy import delete, func, insert, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import object_session

from app.auth import Admin, Database
from app.models import (
    Trip,
    TripCurrencyRate,
    TripDay,
    TripImportDraft,
    TripItem,
    TripOperationReceipt,
    TripRevision,
    TripWorkEntry,
)
from app.photo_storage import uploaded_photos
from app.photo_uploads import MAX_UPLOAD, normalize_image
from app.pricing import PricingError, calculate_trip
from app.schemas import (
    WORK_COLLECTIONS,
    Calculation,
    ClientPreview,
    CurrencyRateInput,
    DayInput,
    ItemDocument,
    ItemInput,
    PreviewDay,
    PreviewItem,
    TripCreate,
    TripDocument,
    TripExchange,
    TripInput,
    TripRestoreRequest,
    TripRevisionInfo,
    TripSummary,
    TripUpdate,
)
from app.trip_business_validation import validate_business_rules
from app.trip_history import (
    detailed_history_cutoff,
    find_operation,
    list_revisions,
    operation_revision,
    request_digest,
    require_version,
    revision,
)

router = APIRouter(prefix="/api/trips", tags=["trips"])


def get_trip(db, trip_id: UUID, *, lock=False, expected_version: int | None = None) -> Trip:
    query = select(Trip).where(Trip.id == trip_id).execution_options(populate_existing=True)
    # Readers hold a shared parent lock until all lazy-loaded children are read.
    # Writers already lock this row before replacing any part of the aggregate.
    query = query.with_for_update(read=not lock)
    trip = db.scalar(query)
    if trip is None:
        raise HTTPException(404, "Поездка не найдена")
    require_version(trip.version, expected_version)
    return trip


def read_input(trip: Trip) -> TripInput:
    fields = {key: getattr(trip, key) for key in TripCreate.model_fields}
    work = {kind: [] for kind in WORK_COLLECTIONS}
    for row in trip.work_entries:
        work[row.kind].append({**row.data, "id": row.id})
    return TripInput(
        **fields,
        **work,
        days=[DayInput.model_validate(day) for day in trip.days],
        items=[
            ItemInput.model_validate(item)
            for item in sorted(
                trip.items, key=lambda item: (str(item.day_id or ""), item.position, str(item.id))
            )
        ],
        rates=[
            CurrencyRateInput.model_validate(rate)
            for rate in sorted(trip.rates, key=lambda rate: rate.currency)
        ],
    )


def document(trip: Trip, payload: TripInput | None = None) -> TripDocument:
    if payload is None:
        payload = read_input(trip)
    # Old saved documents could exceed the range because prior allocation put the
    # full item in its anchor day. Keep them readable until an admin repairs them.
    calculation = calculate_trip(payload, allow_legacy_overflow=True)
    snapshots = {item.id: item for item in trip.items}
    fields = payload.model_dump(exclude={"items"})
    db = object_session(trip)
    source_id = db.scalar(select(TripImportDraft.id).where(
        TripImportDraft.trip_id == trip.id, TripImportDraft.unapplied != []
    ).limit(1)) if db else None
    return TripDocument(
        **fields,
        id=trip.id,
        version=trip.version,
        created_by=trip.created_by,
        created_at=trip.created_at,
        updated_at=trip.updated_at,
        unapplied_import_id=source_id,
        calculation=calculation,
        items=[
            ItemDocument(
                **item.model_dump(),
                original_amount=snapshots[item.id].original_amount,
                normalized_amount=snapshots[item.id].normalized_amount,
                rate_used=snapshots[item.id].rate_used,
            )
            for item in payload.items
        ],
    )


def calendar(payload: TripInput) -> TripInput:
    by_date = {day.date: day for day in payload.days}
    days = []
    for offset in range((payload.end_date - payload.start_date).days + 1):
        value = payload.start_date + timedelta(days=offset)
        days.append(by_date.get(value) or DayInput(date=value))
    return payload.model_copy(update={"days": days})


def validate_schedule(payload: TripInput) -> None:
    days = {day.id: day.date for day in payload.days}
    for item in payload.items:
        if item.departure_utc_offset_minutes is not None:
            if item.day_id not in days or (item.end_day_id and item.end_day_id not in days):
                raise PricingError(f"«{item.title}»: выберите дни отправления и прибытия")
            start_date = days[item.day_id]
            end_date = days[item.end_day_id] if item.end_day_id else start_date
            if not payload.start_date <= end_date <= payload.end_date:
                raise PricingError(f"«{item.title}»: день окончания вне дат поездки")
            if item.start_time is not None and item.end_time is not None:
                departure = datetime.combine(start_date, item.start_time) - timedelta(
                    minutes=item.departure_utc_offset_minutes
                )
                arrival = datetime.combine(end_date, item.end_time) - timedelta(
                    minutes=item.arrival_utc_offset_minutes
                )
                if arrival <= departure:
                    raise PricingError(
                        f"«{item.title}»: прибытие по UTC должно быть позже отправления"
                    )
            continue
        if item.end_day_id is None:
            continue
        if item.day_id is None or item.end_day_id not in days or item.day_id not in days:
            raise PricingError(f"«{item.title}»: выберите день окончания этой поездки")
        start_date, end_date = days[item.day_id], days[item.end_day_id]
        if not payload.start_date <= end_date <= payload.end_date:
            raise PricingError(f"«{item.title}»: день окончания вне дат поездки")
        if end_date < start_date or (
            end_date == start_date
            and item.start_time is not None
            and item.end_time is not None
            and item.end_time <= item.start_time
        ):
            raise PricingError(f"«{item.title}»: окончание должно быть позже начала")


def validate_explicit_schedules(payload: TripInput, original: TripInput | None = None) -> None:
    """Require complete schedules for new or schedule-edited events only."""
    previous = {item.id: item for item in original.items} if original else {}
    schedule_fields = (
        "type", "day_id", "end_day_id", "start_time", "end_time",
        "check_in", "check_out", "check_in_time", "check_out_time",
        "departure_utc_offset_minutes", "arrival_utc_offset_minutes",
    )
    for item in payload.items:
        if item.day_id is None and item.type in {"other", "insurance"}:
            continue
        old = previous.get(item.id)
        if old is not None and all(
            getattr(old, field) == getattr(item, field) for field in schedule_fields
        ):
            continue
        fields = (
            ("check_in", "check_out", "check_in_time", "check_out_time")
            if item.type == "hotel" else ("day_id", "start_time", "end_time")
        )
        complete = all(getattr(item, field) is not None for field in fields)
        if not complete:
            raise PricingError(
                f"«{item.title}»: укажите дату и время начала и завершения расписания"
            )


def shifted_program(original: TripInput, candidate: TripInput, offset: int) -> TripInput:
    if not offset:
        raise PricingError("Укажите другую дату начала программы")
    delta = timedelta(days=offset)
    try:
        days = [day.model_copy(update={"date": day.date + delta}) for day in original.days]
        items = [
            item.model_copy(update={
                "check_in": item.check_in + delta if item.check_in else None,
                "check_out": item.check_out + delta if item.check_out else None,
            })
            for item in original.items
        ]
        shifted_dates = {day.id: day.date for day in days}
        if not any(day.date == shifted_dates.get(day.id) for day in candidate.days):
            raise PricingError("Даты дней не соответствуют переносу программы")
        return original.model_copy(update={
            "start_date": original.start_date + delta,
            "end_date": original.end_date + delta,
            "days": days,
            "items": items,
        })
    except OverflowError:
        raise PricingError("Дата переноса вне допустимого диапазона") from None


def reconcile_dates(payload: TripInput, original: TripInput, confirmed: bool) -> TripInput:
    day_ids = [day.id for day in payload.days]
    day_dates = [day.date for day in payload.days]
    if len(set(day_ids)) != len(day_ids) or len(set(day_dates)) != len(day_dates):
        raise PricingError("Дни поездки не должны повторяться")
    existing = {day.id: day for day in original.days}
    for day in payload.days:
        if day.id in existing and day.date != existing[day.id].date:
            raise PricingError("Не меняйте дату существующего дня: измените диапазон поездки")
    all_days = [*original.days, *payload.days]
    original_day_ids = {day.id for day in original.days}
    supplied_dates = {day.id: day.date for day in payload.days}
    for item in payload.items:
        end_date = supplied_dates.get(item.end_day_id)
        if (
            end_date is not None
            and not payload.start_date <= end_date <= payload.end_date
            and item.end_day_id not in original_day_ids
        ):
            raise PricingError(f"«{item.title}»: день окончания вне дат поездки")
    removed = {
        day.id: day for day in all_days if not payload.start_date <= day.date <= payload.end_date
    }
    item_days = {
        day_id
        for item in [*original.items, *payload.items]
        for day_id in (item.day_id, item.end_day_id)
    }
    populated = {
        day.date
        for day in all_days
        if day.id in removed
        and (
            day.id in item_days
            or any(
                getattr(day, key)
                for key in (
                    "country", "city", "place", "title", "client_title", "status", "internal_note",
                    "client_note", "map_start", "map_end", "map_leg_modes", "photo_id",
                )
            )
        )
    }
    for item in [*original.items, *payload.items]:
        uses_stay_dates = item.type == "hotel" or item.calculation_mode == "hotel"
        if uses_stay_dates and item.check_in and item.check_out:
            populated.update(
                day.date
                for day in removed.values()
                if item.check_in <= day.date < item.check_out
            )
    if populated and not confirmed:
        raise HTTPException(
            409,
            {
                "code": "DATE_REMOVAL_REQUIRED",
                "message": "В удаляемых днях есть данные. Подтвердите их удаление",
                "details": {"dates": [value.isoformat() for value in sorted(populated)]},
            },
        )
    by_date = {day.date: day for day in original.days if day.id not in removed}
    by_date.update({day.date: day for day in payload.days if day.id not in removed})
    return calendar(
        payload.model_copy(
            update={
                "days": list(by_date.values()),
                "items": [
                    item for item in payload.items
                    if item.day_id not in removed
                    and item.end_day_id not in removed
                    and not (
                        (item.type == "hotel" or item.calculation_mode == "hotel")
                        and item.check_in and item.check_out
                        and any(
                            item.check_in <= day.date < item.check_out
                            for day in removed.values()
                        )
                        and (
                            item.check_in < payload.start_date
                            or item.check_out - timedelta(days=1) > payload.end_date
                        )
                    )
                ],
            }
        )
    )


def validate_ownership(db, trip_id: UUID, payload: TripInput) -> None:
    ids = {
        day.photo_id for day in payload.days
        if day.photo_id and day.photo_id.startswith("upload-")
    }
    if payload.cover_photo_id and payload.cover_photo_id.startswith("upload-"):
        ids.add(payload.cover_photo_id)
    if ids:
        owned = set(db.scalars(select(uploaded_photos.c.id).where(
            uploaded_photos.c.trip_id == trip_id, uploaded_photos.c.id.in_(ids)
        )))
        if owned != ids:
            raise PricingError("Фотография недоступна для этой поездки")
    for model, ids in (
        (TripDay, [day.id for day in payload.days]),
        (TripItem, [item.id for item in payload.items]),
    ):
        if ids and db.scalar(
            select(model.id)
            .where(
                model.id.in_(ids),
                model.trip_id != trip_id,
            )
            .limit(1)
        ):
            raise PricingError("Нельзя использовать день или элемент другой поездки")
    work_ids = [entry.id for kind in WORK_COLLECTIONS for entry in getattr(payload, kind)]
    if work_ids and db.scalar(select(TripWorkEntry.id).where(
        TripWorkEntry.id.in_(work_ids), TripWorkEntry.trip_id != trip_id,
    ).limit(1)):
        raise PricingError("Нельзя использовать заметку, задачу или контакт другой поездки")


def save_work_entries(trip: Trip, payload: TripInput) -> None:
    existing = {entry.id: entry for entry in trip.work_entries}
    entries = []
    for kind in WORK_COLLECTIONS:
        for position, record in enumerate(getattr(payload, kind)):
            entry = existing.get(record.id)
            if entry is None:
                entry = TripWorkEntry(id=record.id)
            entry.kind = kind
            entry.position = position
            entry.data = record.model_dump(mode="json", exclude={"id"})
            entries.append(entry)
    trip.work_entries = entries


def preserve_legacy_revision(db, trip: Trip):
    # A trip created before history was enabled still needs an undo point. Only v1 has
    # a known author. The caller holds the parent lock until both revisions are committed.
    if db.scalar(select(TripRevision.id).where(
        TripRevision.trip_id == trip.id, TripRevision.trip_version == trip.version,
    )) is None:
        # A cleaned historical version must not be recreated by the next edit.
        transaction_time = db.scalar(select(func.transaction_timestamp()))
        if trip.updated_at < detailed_history_cutoff(transaction_time):
            return
        author = trip.created_by if trip.version == 1 else None
        db.add(revision(trip, read_input(trip), author))


def persist(
    db, trip: Trip, payload: TripInput, *, editor_id: UUID | None = None, commit=True,
    operation_id: UUID | None = None, digest: str | None = None,
) -> TripDocument:
    try:
        _persist(db, trip, payload, increment_version=editor_id is not None)
        saved = read_input(trip)
        result = document(trip, saved)
        db.add(revision(trip, saved, editor_id or trip.created_by, operation_id, digest))
        if operation_id is not None:
            db.add(TripOperationReceipt(
                trip_id=trip.id, created_by=editor_id, operation_id=operation_id,
                trip_version=trip.version, request_digest=digest,
            ))
        if commit:
            db.commit()
        return result
    except IntegrityError:
        db.rollback()
        raise HTTPException(422, "Проверьте дни и элементы поездки") from None


def _persist(db, trip: Trip, payload: TripInput, *, increment_version: bool) -> None:
    validate_schedule(payload)
    calculation = calculate_trip(payload)
    if increment_version:
        preserve_legacy_revision(db, trip)
        trip.version += 1
    for key in TripCreate.model_fields:
        setattr(trip, key, getattr(payload, key))
    trip.cost_total = calculation.cost_total
    trip.client_price = calculation.client_price
    trip.profit = calculation.profit
    trip.updated_at = datetime.now(UTC)
    save_work_entries(trip, payload)
    db.add(trip)
    db.flush()
    existing_items = {item.id: item for item in trip.items}
    wanted_items = {item.id for item in payload.items}
    existing_rates = {rate.currency: rate for rate in trip.rates}
    wanted_rates = {rate.currency for rate in payload.rates}
    for item_id in existing_items.keys() - wanted_items:
        db.delete(existing_items[item_id])
    for currency in existing_rates.keys() - wanted_rates:
        db.delete(existing_rates[currency])
    # Keep retained days in place so day-scoped map selections and images survive a save.
    existing_days = {day.id: day for day in trip.days}
    removed_days = existing_days.keys() - {day.id for day in payload.days}
    if removed_days:
        # Detach retained items before deleting a day: both day FKs cascade.
        # Their requested references are restored after new days have been inserted.
        for item_id in existing_items.keys() & wanted_items:
            item = existing_items[item_id]
            if item.day_id in removed_days:
                item.day_id = None
            if item.end_day_id in removed_days:
                item.end_day_id = None
        db.flush()
        db.execute(delete(TripDay).where(TripDay.trip_id == trip.id, TripDay.id.in_(removed_days)))
    for day in payload.days:
        existing_day = existing_days.get(day.id)
        if existing_day is None:
            db.add(TripDay(trip_id=trip.id, **day.model_dump()))
        else:
            for field, value in day.model_dump(exclude={"id"}).items():
                setattr(existing_day, field, value)
    db.flush()
    for item, snapshot in zip(payload.items, calculation.items, strict=True):
        item_data = item.model_dump()
        item_data["stages"] = [stage.model_dump(mode="json") for stage in item.stages]
        item_data.update(snapshot.model_dump(exclude={"id"}))
        existing_item = existing_items.get(item.id)
        if existing_item is None:
            db.add(TripItem(trip_id=trip.id, **item_data))
        else:
            for field, value in item_data.items():
                if field != "id":
                    setattr(existing_item, field, value)
    for rate in payload.rates:
        existing_rate = existing_rates.get(rate.currency)
        if existing_rate is None:
            db.add(TripCurrencyRate(trip_id=trip.id, **rate.model_dump()))
        else:
            existing_rate.rate = rate.rate
    db.flush()
    db.refresh(trip)


@router.post("/calculate", response_model=Calculation)
def calculate(payload: TripInput, user: Admin):
    validate_schedule(payload)
    return calculate_trip(payload)


@router.get("", response_model=list[TripSummary])
def list_trips(user: Admin, db: Database):
    trips = db.scalars(
        select(Trip).order_by(Trip.updated_at.desc(), Trip.id).with_for_update(read=True)
    ).all()
    incomplete_ids = set(db.scalars(select(TripImportDraft.trip_id).where(
        TripImportDraft.trip_id.is_not(None), TripImportDraft.unapplied != []
    )))
    return [
        TripSummary(
            id=trip.id,
            internal_title=trip.internal_title,
            start_date=trip.start_date,
            end_date=trip.end_date,
            participants=trip.participants,
            base_currency=trip.base_currency,
            status=trip.status,
            countries=list(dict.fromkeys(day.country for day in trip.days if day.country)),
            cities=list(dict.fromkeys(day.city for day in trip.days if day.city)),
            cost_total=trip.cost_total,
            client_price=trip.client_price,
            estimate_incomplete=(trip.id in incomplete_ids or any(
                item.price_pending for item in trip.items
            )),
            updated_at=trip.updated_at,
            version=trip.version,
        )
        for trip in trips
    ]


@router.post("", response_model=TripDocument, status_code=201)
def create_trip(payload: TripCreate, user: Admin, db: Database):
    if payload.cover_photo_id and payload.cover_photo_id.startswith("upload-"):
        raise PricingError("Загруженные фотографии можно использовать только для дней")
    editable = calendar(TripInput(**payload.model_dump()))
    trip = Trip(created_by=user.id, version=1)
    return persist(db, trip, editable)


@router.post("/import", response_model=TripDocument, status_code=201)
def import_trip(payload: TripExchange, user: Admin, db: Database):
    return import_trip_document(payload, user, db)


def import_trip_document(payload: TripExchange, user, db, *, commit=True):
    ids = {
        day.photo_id for day in payload.trip.days
        if day.photo_id and day.photo_id.startswith("upload-")
    }
    if payload.trip.cover_photo_id and payload.trip.cover_photo_id.startswith("upload-"):
        ids.add(payload.trip.cover_photo_id)
    if ids != set(payload.photos):
        raise PricingError("В файле отсутствуют фотографии поездки или есть лишние фотографии")
    if sum(len(value) for value in payload.photos.values()) > 10 * 1024 * 1024:
        raise PricingError("Файл фотографий слишком большой")
    copies = {}
    for photo_id, encoded in payload.photos.items():
        try:
            content = base64.b64decode(encoded, validate=True)
            if len(content) > MAX_UPLOAD:
                raise ValueError("Image too large")
            copies[photo_id] = ("upload-" + uuid4().hex, normalize_image(content))
        except (ValueError, binascii.Error):
            raise PricingError("Не удалось прочитать фотографию в файле") from None
    for day in payload.trip.days:
        if day.photo_id in copies:
            day.photo_id = copies[day.photo_id][0]
    if payload.trip.cover_photo_id in copies:
        payload.trip.cover_photo_id = copies[payload.trip.cover_photo_id][0]
    prepared = prepare_import(payload.trip)
    trip = Trip(created_by=user.id, version=1, id=uuid4())
    if copies:
        for key in TripCreate.model_fields:
            setattr(trip, key, getattr(prepared, key))
        db.add(trip)
        db.flush()
        for photo_id, content in copies.values():
            db.execute(insert(uploaded_photos).values(
                id=photo_id, trip_id=trip.id, content=content
            ))
    return persist(db, trip, prepared, commit=commit)


@router.get("/{trip_id}", response_model=TripDocument)
def retrieve_trip(trip_id: UUID, user: Admin, db: Database, expected_version: int | None = None):
    return document(get_trip(db, trip_id, expected_version=expected_version))


@router.get("/{trip_id}/operations/{operation_id}")
def operation_receipt(
    trip_id: UUID, operation_id: UUID, user: Admin, db: Database,
    x_operation_receipt_version: str | None = Header(default=None),
):
    get_trip(db, trip_id)
    saved = find_operation(db, trip_id, user.id, operation_id)
    if saved is None:
        raise HTTPException(404, {
            "code": "OPERATION_NOT_FOUND", "message": "Сохранение не найдено",
        })
    detailed = operation_revision(db, saved)
    if detailed is None:
        if x_operation_receipt_version == "2":
            return {"status": "applied_history_expired", "version": saved.trip_version}
        raise expired_operation(saved.trip_version, status_code=410)
    return {"version": saved.trip_version, "trip": detailed.data}


def expired_operation(version: int, status_code: int = 409):
    return HTTPException(status_code, {
        "code": "OPERATION_HISTORY_EXPIRED",
        "message": "Сохранение выполнено, подробная версия недоступна",
        "details": {"version": version},
    })


@router.get("/{trip_id}/history", response_model=list[TripRevisionInfo])
def trip_history(trip_id: UUID, user: Admin, db: Database):
    get_trip(db, trip_id)
    return list_revisions(db, trip_id)


@router.post("/{trip_id}/history/{revision_id}/restore", response_model=TripDocument)
def restore_revision(
    trip_id: UUID, revision_id: UUID, payload: TripRestoreRequest, user: Admin, db: Database,
):
    trip = get_trip(db, trip_id, lock=True, expected_version=payload.expected_version)
    data = db.scalar(select(TripRevision.data).where(
        TripRevision.trip_id == trip_id, TripRevision.id == revision_id,
    ))
    if data is None:
        raise HTTPException(404, "Версия поездки не найдена")
    try:
        candidate = TripInput.model_validate(data)
    except ValidationError as error:
        raise RequestValidationError(error.errors()) from None
    editable = prepare_edit(db, trip, candidate, read_input(trip), payload.confirm_date_removal)
    return persist(db, trip, editable, editor_id=user.id)


def publication_readiness(db, trip: Trip) -> dict:
    """Revalidate the locked current aggregate; callers must hold the trip row lock.

    This is the server-side gate for publication, independent of stored UI status.
    """
    try:
        issues = validate_business_rules(read_input(trip))
    except ValidationError:
        issue = {
            "id": str(uuid5(NAMESPACE_URL, f"invalid_saved_trip:{trip.id}")),
            "code": "invalid_saved_trip", "category": "technical", "severity": "error",
            "title": "Некорректные данные поездки",
            "message": "Сохранённые данные поездки не прошли проверку.",
            "path": "/trip", "day_id": None, "item_id": None, "stage_id": None,
            "recommendation": "Обратитесь к администратору для исправления данных.",
            "can_ignore": False, "affects_import": False, "affects_calculation": True,
            "affects_publication": True,
        }
        return {"ready": False, "blockers": [issue], "issues": [issue],
                "version": trip.version}
    sources = db.scalars(select(TripImportDraft).where(
        TripImportDraft.trip_id == trip.id, TripImportDraft.unapplied != []
    )).all()
    for source in sources:
        for entry in source.unapplied:
            path, code = entry["path"], entry["code"]
            issues.append({
                "id": str(uuid5(NAMESPACE_URL, f"import:{source.id}:{path}:{code}")),
                "code": "unapplied_" + code, "category": "import", "severity": "error",
                "title": "Данные не применены при импорте",
                "message": "Исходное значение сохранено в черновике импорта.",
                "path": path, "day_id": None, "item_id": None, "stage_id": None,
                "recommendation": "Откройте исходный JSON и перенесите данные в поездку.",
                "can_ignore": False, "affects_import": False, "affects_calculation": True,
                "affects_publication": True,
            })
    blockers = [issue for issue in issues
                if issue["severity"] == "error" or issue.get("affects_publication")
                or issue["code"] == "validation_limit_reached"]
    return {"ready": not blockers, "blockers": blockers, "issues": issues,
            "version": trip.version}


@router.get("/{trip_id}/validation")
def validate_saved_trip(
    trip_id: UUID, user: Admin, db: Database,
    profile: Literal["standard", "draft", "detailed", "organized", "test"] = "standard",
):
    # Serialise with saves so a late check cannot mark findings on a newer document fixed.
    trip = get_trip(db, trip_id, lock=True)
    from app.validation_ignores import annotate_ignored, reconcile_findings

    readiness = publication_readiness(db, trip)
    issues = readiness["issues"] if profile == "standard" else validate_business_rules(
        read_input(trip), profile
    )
    issues = annotate_ignored(db, trip.id, issues)
    fixed = reconcile_findings(db, trip.id, issues) if profile == "standard" else []
    checked_at = datetime.now(UTC)
    db.commit()
    return {"trip_id": str(trip.id), "version": readiness["version"],
            "profile": profile, "issues": issues, "fixed_issues": fixed,
            "checked_at": checked_at, "ready_for_publication": readiness["ready"]}


@router.put("/{trip_id}", response_model=TripDocument)
def update_trip(
    trip_id: UUID,
    payload: TripUpdate,
    user: Admin,
    db: Database,
    confirm_date_removal: bool = False,
    operation_id: UUID | None = None,
):
    trip = get_trip(db, trip_id, lock=True)
    digest = None
    if operation_id is not None:
        digest = request_digest(payload, confirm_date_removal)
        previous = find_operation(db, trip_id, user.id, operation_id)
        if previous is not None:
            if previous.request_digest != digest:
                raise HTTPException(409, {
                    "code": "OPERATION_REUSED",
                    "message": "Этот идентификатор сохранения уже использован",
                })
            if operation_revision(db, previous) is None:
                raise expired_operation(previous.trip_version)
            # Never acknowledge a later editor's version as this operation. The original
            # accepted base remains available through the receipt even after further edits.
            require_version(trip.version, previous.trip_version)
            return document(trip)
    require_version(trip.version, payload.version)
    original = read_input(trip)
    preserve_omitted_fields(payload, original)
    try:
        editable = TripInput(**payload.model_dump(
            exclude={"version", "shift_program_days", "validate_event_schedule"}
        ))
    except ValidationError as error:
        raise RequestValidationError(error.errors()) from None
    reference = (
        shifted_program(original, editable, payload.shift_program_days)
        if payload.shift_program_days is not None else original
    )
    editable = prepare_edit(db, trip, editable, reference, confirm_date_removal)
    if payload.validate_event_schedule:
        validate_explicit_schedules(editable, reference)
    return persist(db, trip, editable, editor_id=user.id, operation_id=operation_id, digest=digest)


def prepare_edit(
    db, trip: Trip, candidate: TripInput, original: TripInput, confirmed: bool,
) -> TripInput:
    if candidate.status == "ready" and db.scalar(select(TripImportDraft.id).where(
        TripImportDraft.trip_id == trip.id, TripImportDraft.unapplied != []
    ).limit(1)):
        raise HTTPException(422, "Сначала исправьте неприменённые данные импорта")
    validate_ownership(db, trip.id, candidate)
    return reconcile_dates(candidate, original, confirmed)


def preserve_omitted_fields(payload: TripUpdate, original: TripInput) -> None:
    # An explicit null or empty list is a save. Older clients omit these fields entirely.
    def preserve(current, previous, fields):
        for field in fields:
            if field not in current.model_fields_set:
                setattr(current, field, getattr(previous, field))

    preserve(payload, original, (
        "cover_photo_id", "client_intro_color", "client_background", *WORK_COLLECTIONS,
    ))
    # A legacy edit can name an existing calendar day by date alone.
    day_ids_by_date = {day.date: day.id for day in original.days}
    for day in payload.days:
        if "id" not in day.model_fields_set and day.date in day_ids_by_date:
            day.id = day_ids_by_date[day.date]
    for rows, old_rows, fields in (
        (payload.days, original.days, ("photo_id", "client_title")),
        (payload.items, original.items, (
            "client_title", "client_description", "client_meeting_instructions",
            "client_icon", "client_icon_color", "client_text_color",
        )),
    ):
        by_id = {row.id: row for row in old_rows}
        for row in rows:
            if row.id in by_id:
                preserve(row, by_id[row.id], fields)


@router.delete("/{trip_id}", status_code=204)
def remove_trip(trip_id: UUID, user: Admin, db: Database, expected_version: int | None = None):
    trip = get_trip(db, trip_id, lock=True, expected_version=expected_version)
    db.delete(trip)
    db.commit()
    return Response(status_code=204)


def prepare_import(payload: TripInput) -> TripInput:
    day_ids_list = [day.id for day in payload.days]
    dates = [day.date for day in payload.days]
    item_ids_list = [item.id for item in payload.items]
    if (len(set(day_ids_list)) != len(day_ids_list) or len(set(dates)) != len(dates)
            or len(set(item_ids_list)) != len(item_ids_list)):
        raise PricingError("Дни и элементы поездки не должны повторяться")
    if any(not payload.start_date <= date <= payload.end_date for date in dates):
        raise PricingError("Дата дня находится за пределами поездки")
    if any(day_id is not None and day_id not in day_ids_list for item in payload.items
           for day_id in (item.day_id, item.end_day_id)):
        raise PricingError("Элемент ссылается на отсутствующий день")
    payload = calendar(payload)
    return remap_trip_ids(payload)


def remap_trip_ids(payload: TripInput) -> TripInput:
    day_ids = {day.id: uuid4() for day in payload.days}
    item_ids = {item.id: uuid4() for item in payload.items}

    def copied_node_key(key: str) -> str:
        if key.startswith("item:"):
            _, item_id, endpoint = key.split(":")
            # Harmless stale preferences remain stale; only existing items are remapped.
            return f"item:{item_ids.get(UUID(item_id), item_id)}:{endpoint}"
        return key

    payload = payload.model_copy(
        update={
            **{
                kind: [
                    entry.model_copy(update={"id": uuid4()}) for entry in getattr(payload, kind)
                ]
                for kind in WORK_COLLECTIONS
            },
            "days": [
                day.model_copy(update={
                    "id": day_ids[day.id],
                    "map_leg_modes": [
                        leg.model_copy(update={
                            "from_key": copied_node_key(leg.from_key),
                            "to_key": copied_node_key(leg.to_key),
                        })
                        for leg in day.map_leg_modes
                    ],
                })
                for day in payload.days
            ],
            "items": [
                item.model_copy(
                    update={
                        "id": item_ids[item.id],
                        "stages": [stage.model_copy(update={"id": uuid4()})
                                   for stage in item.stages],
                        "day_id": day_ids.get(item.day_id),
                        "end_day_id": day_ids.get(item.end_day_id),
                        "auto_transfer": (
                            item.auto_transfer.model_copy(update={
                                "from_key": copied_node_key(item.auto_transfer.from_key),
                                "to_key": copied_node_key(item.auto_transfer.to_key),
                                # Opaque legacy signatures may embed identities. Replacing
                                # UUIDs cannot prove freshness: force explicit recalculation.
                                "source_signature": "" if re.search(
                                    r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-"
                                    r"[0-9a-f]{4}-[0-9a-f]{12}",
                                    item.auto_transfer.source_signature, re.I,
                                ) else item.auto_transfer.source_signature,
                            }) if item.auto_transfer else None
                        ),
                    }
                )
                for item in payload.items
            ],
        }
    )
    return payload


@router.post("/{trip_id}/duplicate", response_model=TripDocument, status_code=201)
def duplicate_trip(
    trip_id: UUID, user: Admin, db: Database, expected_version: int | None = None,
    include_tasks: bool = False, include_contacts: bool = False,
):
    original = get_trip(db, trip_id, lock=True, expected_version=expected_version)
    original_source = db.scalar(select(TripImportDraft).where(
        TripImportDraft.trip_id == trip_id, TripImportDraft.unapplied != []
    ).limit(1))
    payload = read_input(original)
    payload = payload.model_copy(update={
        "internal_title": payload.internal_title[:192] + " \u2014 \u043a\u043e\u043f\u0438\u044f",
        "status": "draft",
        "tasks": [task.model_copy(update={"done": False}) for task in payload.tasks]
        if include_tasks else [],
        "contacts": payload.contacts if include_contacts else [],
    })
    new_trip = Trip(created_by=user.id, version=1, id=uuid4())
    copies = {}
    photo_ids = {day.photo_id for day in payload.days if day.photo_id}
    if payload.cover_photo_id:
        photo_ids.add(payload.cover_photo_id)
    for original_photo_id in photo_ids:
        if original_photo_id.startswith("upload-"):
            if original_photo_id not in copies:
                content = db.scalar(select(uploaded_photos.c.content).where(
                    uploaded_photos.c.id == original_photo_id, uploaded_photos.c.trip_id == trip_id
                ))
                if content is None:
                    raise PricingError("Фотография недоступна для этой поездки")
                copies[original_photo_id] = ("upload-" + uuid4().hex, content)
    for day in payload.days:
        if day.photo_id in copies:
            day.photo_id = copies[day.photo_id][0]
    if payload.cover_photo_id in copies:
        payload.cover_photo_id = copies[payload.cover_photo_id][0]
    # Flush the new trip before inserting its photo rows; the aggregate remains transactional.
    if copies:
        for key in TripCreate.model_fields:
            setattr(new_trip, key, getattr(payload, key))
        db.add(new_trip)
        db.flush()
        for photo_id, content in copies.values():
            db.execute(insert(uploaded_photos).values(
                id=photo_id, trip_id=new_trip.id, content=content
            ))
    if original_source is None:
        return persist(db, new_trip, remap_trip_ids(payload))
    try:
        result = persist(db, new_trip, remap_trip_ids(payload), commit=False)
        source_copy = TripImportDraft(
            created_by=user.id, source=original_source.source,
            original_source=original_source.original_source, trip_id=new_trip.id, version=1,
            unapplied=list(original_source.unapplied), normalized=list(original_source.normalized),
            resolved=list(original_source.resolved),
        )
        db.add(source_copy)
        db.flush()
        result = result.model_copy(update={"unapplied_import_id": source_copy.id})
        db.commit()
        return result
    except Exception:
        db.rollback()
        raise


@router.get("/{trip_id}/preview", response_model=ClientPreview)
def preview_trip(trip_id: UUID, user: Admin, db: Database, expected_version: int | None = None):
    trip = get_trip(db, trip_id, expected_version=expected_version)
    payload = read_input(trip)

    def preview_items(day_id):
        return [
            PreviewItem(**{key: getattr(item, key) for key in PreviewItem.model_fields})
            for item in payload.items
            if item.day_id == day_id
        ]

    return ClientPreview(
        id=trip.id,
        client_title=trip.client_title.strip() or "Маршрут поездки",
        start_date=trip.start_date,
        end_date=trip.end_date,
        participants=trip.participants,
        client_note=trip.client_note,
        days=[
            PreviewDay(
                **{key: getattr(day, key) for key in PreviewDay.model_fields if key != "items"},
                items=preview_items(day.id),
            )
            for day in payload.days
        ],
        general_items=preview_items(None),
    )
