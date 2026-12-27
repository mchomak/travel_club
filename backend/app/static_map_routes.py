"""Authenticated selection and token-protected delivery of overview maps."""

import re
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response
from sqlalchemy import select

from app.auth import Admin, Database
from app.models import PublishedTrip, Trip
from app.static_map_inputs import MapScope, Selection
from app.static_maps import (
    PRIVATE,
    current_image,
    forward_search,
    generate_or_reuse,
    get_status,
    save_selection,
)

router = APIRouter(tags=["static maps"])
BASE = "/api/trips/{trip_id}/static-maps/overview"


@router.get(BASE)
def status(trip_id: UUID, user: Admin, db: Database):
    return get_status(db, MapScope(trip_id))


@router.put(BASE + "/selection")
def selection(trip_id: UUID, payload: Selection, user: Admin, db: Database):
    return save_selection(db, MapScope(trip_id), payload)


@router.post(BASE + "/generate")
def generate(trip_id: UUID, user: Admin, db: Database):
    return generate_or_reuse(db, MapScope(trip_id))


@router.get(BASE + "/search")
def search(trip_id: UUID, user: Admin, db: Database, source_key: str = Query(max_length=100),
           q: str = Query(min_length=2, max_length=500)):
    return forward_search(db, MapScope(trip_id), source_key, q)


@router.get(BASE + "/image")
def admin_image(trip_id: UUID, user: Admin, db: Database):
    return Response(current_image(db, MapScope(trip_id)), media_type="image/png", headers=PRIVATE)


@router.get("/api/public/trips/{token}/static-maps/overview/image")
def public_image(token: str, db: Database, revision: UUID | None = None):
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
        raise HTTPException(404, "Карта недоступна", headers=PRIVATE)
    content = db.scalar(select(PublishedTrip.map_content).join(Trip).where(
        Trip.public_link_token == token, PublishedTrip.media_revision == revision))
    if not content:
        raise HTTPException(404, "Карта недоступна", headers=PRIVATE)
    return Response(content, media_type="image/png", headers=PRIVATE)
