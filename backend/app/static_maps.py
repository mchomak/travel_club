"""Static map persistence, source-bound confirmation and generation orchestration."""

import logging
import re
import secrets
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select

from app import maps
from app import static_map_render as render
from app.models import Trip, TripStaticMap
from app.static_map_inputs import MapScope, candidates, confirmed_point, issue_proof, prepare

logger = logging.getLogger(__name__)
PRIVATE = {"Cache-Control": "private, no-store"}


def lock_trip(db, scope, *, write=False):
    query = select(Trip.id).where(Trip.id == scope.trip_id).with_for_update(read=not write)
    if db.scalar(query) is None:
        raise HTTPException(404, "Поездка не найдена", headers=PRIVATE)


def scope_record(db, scope, *, create=False):
    # Callers hold the parent lock for reading or, when creating/updating, writing.
    row = db.scalar(select(TripStaticMap).where(
        TripStaticMap.trip_id == scope.trip_id, TripStaticMap.kind == scope.kind,
        TripStaticMap.day_id == scope.day_id,
    ).execution_options(populate_existing=True))
    if row is None and create:
        row = TripStaticMap(trip_id=scope.trip_id, kind=scope.kind, day_id=scope.day_id,
                            stops=[], proof_key=secrets.token_bytes(32))
        db.add(row)
        db.flush()
    return row


class MapState:
    def __init__(self, db, scope, *, create=False):
        self.row = scope_record(db, scope, create=create)
        self.sources = candidates(db, scope)
        self.stops, self.points, self.fingerprint = prepare(
            scope, self.row.stops if self.row else [], self.sources)

    @property
    def current(self):
        return bool(self.fingerprint and self.row.input_hash == self.fingerprint)

    @property
    def busy(self):
        return bool(self.row and self.row.lease and self.row.lease_until > datetime.now(UTC))

    def status(self):
        if self.current:
            status, message = "current", None
        elif self.busy:
            status, message = "generating", "Карта создаётся."
        elif self.stops and not self.points:
            status, message = "needs_confirmation", "Подтвердите выбранные остановки."
        elif self.fingerprint and self.row.failed_hash == self.fingerprint:
            status, message = "error", self.row.error
        elif self.row and self.row.input_hash:
            status, message = "stale", "Карта устарела. Обновите её после проверки остановок."
        else:
            status = "missing"
            message = None if self.points else "Выберите и подтвердите обзорные остановки."
        return {
            "status": status, "message": message,
            "candidates": list(self.sources.values()),
            "stops": self.stops, "size_bytes": self.row.size_bytes if self.current else None,
            "generated_at": self.row.generated_at if self.current else None,
        }


def get_status(db, scope):
    lock_trip(db, scope)
    return MapState(db, scope).status()


def save_selection(db, scope, selection):
    lock_trip(db, scope, write=True)
    state = MapState(db, scope, create=True)
    old = {}
    for saved in state.row.stops:
        if saved.get("point") and saved["point"].get("provider") == "geoapify_forward":
            key = (saved["source_key"], saved["source_hash"])
            old.setdefault(key, []).append(saved["point"])
    updated = []
    chosen = {}
    conflict = "Для повторной остановки выберите одно и то же место и подтвердите его снова."
    for entry in selection.stops:
        source = state.sources.get(entry.source_key)
        if not source or source["source_hash"] != entry.source_hash:
            raise HTTPException(409, "Маршрут изменился. Обновите список остановок.")
        if entry.confirmation:
            point = confirmed_point(state.row.proof_key, source, entry.confirmation)
        else:
            previous = old.get((entry.source_key, entry.source_hash), [])
            if previous and any(point != previous[0] for point in previous[1:]):
                raise HTTPException(422, conflict)
            point = previous[0] if previous else None
        key = (entry.source_key, entry.source_hash)
        if point is not None and key in chosen and point != chosen[key]:
            raise HTTPException(422, conflict)
        if point is not None:
            chosen[key] = point
        updated.append({**source, "point": point})
    state.row.stops = updated
    db.flush()
    result = MapState(db, scope).status()
    db.commit()
    return result


def forward_search(db, scope, source_key, query):
    query = query.strip()
    if (len(query) < 2 or not any(ch.isalpha() for ch in query) or "://" in query
            or re.search(r"[-+]?\d+\.\d+\s*[,; ]\s*[-+]?\d+\.\d+", query)
            or any(ord(ch) < 32 for ch in query)):
        raise HTTPException(422, "Введите название города или адрес.")
    lock_trip(db, scope, write=True)
    state = MapState(db, scope, create=True)
    source = state.sources.get(source_key)
    if not source:
        raise HTTPException(409, "Этой остановки больше нет в опубликованном маршруте.")
    key = state.row.proof_key
    db.commit()  # The external call must not hold an itinerary lock.
    raw = maps.provider_json("geocode/search", {"text": query, "format": "json", "limit": 5})
    return {"results": [
        {"name": p.name, "address": p.address, "confirmation": issue_proof(key, source, p)}
        for p in maps.geocoded_places(raw, 5)
    ]}


def generate_or_reuse(db, scope):
    lock_trip(db, scope, write=True)
    state = MapState(db, scope)
    if state.current or state.busy or not state.fingerprint:
        result = state.status()
        db.commit()
        return result
    fingerprint, points = state.fingerprint, state.points
    lease = uuid4()
    state.row.lease = lease
    state.row.lease_until = datetime.now(UTC) + timedelta(seconds=90)
    db.commit()
    problem, content = None, None
    try:
        content = render.optimize_png(render.fetch_png(render.map_params(points)))
    except render.MapFailure as exc:
        problem = str(exc)
    except Exception:
        logger.warning("Unable to render overview map")
        problem = "Не удалось создать карту. Повторите попытку позже."
    lock_trip(db, scope, write=True)
    state = MapState(db, scope)
    row = state.row
    if row and row.lease == lease:
        row.lease = row.lease_until = None
        if fingerprint == state.fingerprint:
            row.failed_hash = fingerprint if problem else None
            row.error = problem
            if not problem:
                row.content, row.input_hash, row.size_bytes = content, fingerprint, len(content)
                row.width, row.height, row.mime_type = render.WIDTH, render.HEIGHT, "image/png"
                row.render_version, row.generated_at = render.RENDER_VERSION, datetime.now(UTC)
    result = state.status()
    db.commit()
    return result


def link_map_warning(db, trip_id):
    try:
        outcome = generate_or_reuse(db, MapScope(trip_id))
        if outcome["status"] == "current":
            return None
        return outcome["message"] or "Карта ещё не создана."
    except Exception:
        # Sharing has already committed. Do not log SQL parameters, HTTP URLs or tokens.
        db.rollback()
        logger.warning("Unable to prepare overview map after issuing a trip link")
        return "Не удалось подготовить карту. Повторите генерацию в конструкторе."


def existing_link_map_warning(db, trip_id):
    try:
        outcome = get_status(db, MapScope(trip_id))
        return None if outcome["status"] == "current" else (
            outcome["message"] or "Карта ещё не создана.")
    except Exception:
        db.rollback()
        logger.warning("Unable to check overview map after issuing a trip link")
        return "Не удалось проверить карту. Повторите попытку в конструкторе."


def public_metadata(db, scope):
    row = scope_record(db, scope)
    if not row or not row.input_hash:
        return None
    stops, _, fingerprint = prepare(scope, row.stops, candidates(db, scope))
    if fingerprint != row.input_hash:
        return None
    return {"width": row.width, "height": row.height, "labels": [s["label"] for s in stops]}


def current_image(db, scope):
    lock_trip(db, scope)
    state = MapState(db, scope)
    if not state.current:
        raise HTTPException(404, "Карта недоступна", headers=PRIVATE)
    return state.row.content
