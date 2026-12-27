from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from threading import Barrier, BrokenBarrierError, Event, Lock
from types import SimpleNamespace
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from app import static_map_render as render
from app import static_maps
from app.auth import require_admin
from app.db import Base, engine, get_db
from app.main import create_app
from app.models import TripStaticMap, User
from app.static_map_inputs import MapScope
from tests.test_auth import HEADERS
from tests.test_trips import authenticated as authenticated_fixture
from tests.test_trips import create_trip, editable

authenticated = authenticated_fixture


def png(size=(800, 600), **kwargs):
    image = Image.new("RGB", size, "#1868a0")
    image.putpixel((0, 0), (255, 255, 255))
    buf = BytesIO()
    image.save(buf, format="PNG", **kwargs)
    return buf.getvalue()


def confirm(authenticated, base, source, monkeypatch):
    from app import maps

    monkeypatch.setattr(maps, "provider_json", lambda path, params: {"results": [
        {"name": "Berlin", "formatted": "Berlin", "lat": 52.52, "lon": 13.4},
    ]})
    proof = authenticated.get(base + "/search", params={"source_key": source["source_key"],
                                                       "q": "Berlin"}).json()["results"][0]
    return {**source, "confirmation": proof["confirmation"]}


def test_committed_map_survives_new_app_and_trip_deletion_cascades(monkeypatch):
    schema = f"test_static_map_persistence_{uuid4().hex}"
    isolated = engine.execution_options(schema_translate_map={None: schema})
    with engine.begin() as connection:
        connection.execute(CreateSchema(schema))
    try:
        Base.metadata.create_all(isolated)
        with Session(isolated, expire_on_commit=False) as db:
            user = User(login="static-map-persistence", password_hash="fixture-only")
            db.add(user)
            db.commit()

        def independent_db():
            with Session(isolated) as session:
                yield session

        def application():
            app = create_app()
            app.dependency_overrides[get_db] = independent_db
            app.dependency_overrides[require_admin] = lambda: user
            return app

        calls = []
        monkeypatch.setattr(render, "fetch_png", lambda params: calls.append(params) or png())
        with TestClient(application()) as client:
            trip = create_trip(client)
            path = f"/api/trips/{trip['id']}"
            base = path + "/static-maps/overview"
            edit = editable(trip)
            edit["days"][0]["city"] = "Berlin"
            assert client.put(path, headers=HEADERS, json=edit).status_code == 200
            candidate = client.get(base).json()["candidates"][0]
            source = {k: candidate[k] for k in ("source_key", "source_hash")}
            source = confirm(client, base, source, monkeypatch)
            assert client.put(base + "/selection", headers=HEADERS,
                              json={"stops": [source]}).status_code == 200
            assert client.post(base + "/generate", headers=HEADERS).json()["status"] == "current"
            original = client.get(base + "/image").content
            assert original.startswith(b"\x89PNG")
            assert len(calls) == 1

        engine.dispose()
        with TestClient(application()) as reopened:
            assert reopened.get(path).status_code == 200
            assert reopened.get(base).json()["status"] == "current"
            image = reopened.get(base + "/image")
            assert image.status_code == 200 and image.content == original
            assert len(calls) == 1
            assert reopened.delete(path, headers=HEADERS).status_code == 204

        with Session(isolated) as db:
            row = db.scalar(select(TripStaticMap).where(TripStaticMap.trip_id == trip["id"]))
            assert row is None
    finally:
        with engine.begin() as connection:
            connection.execute(DropSchema(schema, cascade=True))


def test_repeated_source_rejects_conflicting_places_without_changing_selection(
    authenticated, db, monkeypatch,
):
    from app import maps

    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    base = path + "/static-maps/overview"
    edit = editable(trip)
    edit["days"][0]["city"] = "Berlin"
    assert authenticated.put(path, headers=HEADERS, json=edit).status_code == 200
    candidate = authenticated.get(base).json()["candidates"][0]
    source = {k: candidate[k] for k in ("source_key", "source_hash")}
    monkeypatch.setattr(maps, "provider_json", lambda path, params: {"results": [
        {"name": "First", "formatted": "First", "lat": 52.52, "lon": 13.4},
        {"name": "Second", "formatted": "Second", "lat": 52.53, "lon": 13.41},
    ]})
    results = authenticated.get(base + "/search", params={"source_key": source["source_key"],
                                                        "q": "Berlin"}).json()["results"]
    first, second = [{**source, "confirmation": result["confirmation"]} for result in results]

    def save(stops):
        return authenticated.put(base + "/selection", headers=HEADERS, json={"stops": stops})

    assert save([first, first]).status_code == 200
    row = db.scalar(select(TripStaticMap).where(TripStaticMap.trip_id == trip["id"]))
    original = row.stops
    response = save([first, second])
    assert response.status_code == 422
    assert "одно и то же место" in response.json()["message"]
    db.refresh(row)
    assert row.stops == original

    # Old data could already contain distinct confirmations; saving must not collapse them.
    from app.static_map_inputs import confirmed_point
    other = confirmed_point(row.proof_key, candidate, second["confirmation"])
    row.stops = [original[0], {**original[1], "point": other}]
    db.commit()
    response = save([source, source])
    assert response.status_code == 422
    db.refresh(row)
    assert [entry["point"]["name"] for entry in row.stops] == ["First", "Second"]
    assert save([first, first]).status_code == 200
    assert save([source, source]).status_code == 200
    db.refresh(row)
    assert [entry["point"]["name"] for entry in row.stops] == ["First", "First"]


def test_png_optimizes_without_pixel_changes_or_upscaling():
    original = png(compress_level=0)
    optimized = render.optimize_png(original)
    assert len(optimized) < 10000 < len(original)
    assert Image.open(BytesIO(original)).tobytes() == Image.open(BytesIO(optimized)).tobytes()
    for invalid in (png((1, 1)), original[:-16], b'{"error":"bad png"}'):
        with pytest.raises(render.MapFailure):
            render.optimize_png(invalid)


def test_overview_requires_explicit_selection_and_forward_confirmation(
    authenticated, monkeypatch,
):
    from app import maps, trips

    monkeypatch.setattr(trips, "publication_readiness", lambda db, trip: {
        "ready": True, "blockers": [], "issues": [], "version": trip.version,
    })

    trip = create_trip(authenticated)
    path = "/api/trips/" + trip["id"]
    base = path + "/static-maps/overview"
    edit = editable(trip)
    day = edit["days"][0]
    day["city"] = "Berlin"
    day["map_start"] = {
        "name": "Private start", "latitude": 52, "longitude": 13, "address": "",
        "provider": "manual",
    }
    assert authenticated.put(path, headers=HEADERS, json=edit).status_code == 200
    initial = authenticated.get(base).json()
    assert initial["status"] == "missing"
    [candidate] = initial["candidates"]
    assert candidate["label"] == "Berlin"
    source = {k: candidate[k] for k in ("source_key", "source_hash")}

    def save(*stops):
        return authenticated.put(base + "/selection", headers=HEADERS, json={"stops": stops})

    assert save(source).json()["status"] == "needs_confirmation"
    assert save({**source, "latitude": 52, "longitude": 13}).status_code == 422
    assert save({**source, "confirmation": "invented"}).status_code == 422
    assert authenticated.post(base + "/generate", headers=HEADERS).json()["status"] == (
        "needs_confirmation"
    )
    monkeypatch.setattr(maps, "provider_json", lambda path, params: {"results": [
        {"name": "Berlin", "formatted": "Berlin, Germany", "lat": 52.52, "lon": 13.40,
         "place_id": "fixture123"},
    ]})
    result = authenticated.get(base + "/search", params={"source_key": source["source_key"],
                                                       "q": "Berlin"}).json()["results"][0]
    assert save({**source, "confirmation": result["confirmation"]}).json()["status"] == "missing"
    calls = []
    monkeypatch.setattr(render, "fetch_png", lambda params: calls.append(params) or png())
    assert authenticated.post(base + "/generate", headers=HEADERS).json()["status"] == "current"
    version = authenticated.get(path).json()["version"]
    issued = authenticated.post(path + "/public-link", headers=HEADERS,
                                params={"expected_version": version}).json()
    public = "/api/public/trips/" + issued["token"]
    assert issued.get("map_warning") is None
    assert len(calls) == 1
    assert authenticated.post(base + "/generate", headers=HEADERS).json()["status"] == "current"
    assert authenticated.get(public).json()["overview_map"]["labels"] == ["Berlin"]
    revision = authenticated.get(public).json()["media_revision"]
    image_url = public + "/static-maps/overview/image?revision=" + revision
    image = authenticated.get(image_url)
    assert image.content.startswith(b"\x89PNG")
    assert image.headers["cache-control"] == "private, no-store"
    assert len(calls) == 1
    rotated = authenticated.post(path + "/public-link/rotate", headers=HEADERS,
                                 params={"expected_version": version}).json()
    assert authenticated.get(image_url).status_code == 404
    public = "/api/public/trips/" + rotated["token"]
    image_url = public + "/static-maps/overview/image?revision=" + revision
    assert authenticated.get(image_url).status_code == 200
    assert len(calls) == 1
    edit = editable(authenticated.get(path).json())
    edit["days"][0]["city"] = "Paris"
    assert authenticated.put(path, headers=HEADERS, json=edit).status_code == 200
    assert authenticated.get(image_url).status_code == 200
    assert authenticated.get(public).json()["overview_map"]["labels"] == ["Berlin"]
    assert save({**source, "confirmation": result["confirmation"]}).status_code == 409
    assert len(calls) == 1


def test_forged_geoapify_requires_confirmation(authenticated, db, monkeypatch):
    from app import trips

    monkeypatch.setattr(trips, "publication_readiness", lambda db, trip: {
        "ready": True, "blockers": [], "issues": [], "version": trip.version,
    })
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    base = path + "/static-maps/overview"
    edit = editable(trip)
    point = {"name": "Berlin", "address": "Berlin", "latitude": 52.52, "longitude": 13.4,
             "provider": "geoapify", "provider_place_id": "geo-1"}
    edit["items"] = [{"id": str(uuid4()), "day_id": trip["days"][0]["id"], "type": "flight",
                      "calculation_mode": "fixed", "title": "Flight", "currency": "RUB",
                      "unit_price": "120", "map_place": point,
                      "map_end_place": {**point, "name": "Manual", "provider": "manual"}}]
    assert authenticated.put(path, headers=HEADERS, json=edit).status_code == 200
    candidates = authenticated.get(base).json()["candidates"]
    trusted = next(c for c in candidates if c["label"] == "Berlin")
    manual = next(c for c in candidates if c["label"] == "Manual")
    def fields(candidate):
        return {k: candidate[k] for k in ("source_key", "source_hash")}

    selected = authenticated.put(base + "/selection", headers=HEADERS,
                                 json={"stops": [fields(trusted), fields(manual)]})
    assert selected.json()["status"] == "needs_confirmation"
    selected = authenticated.put(base + "/selection", headers=HEADERS,
                                 json={"stops": [fields(trusted)]})
    assert selected.json()["status"] == "needs_confirmation"
    calls = []
    monkeypatch.setattr(render, "fetch_png", lambda _: calls.append(1) or png())
    assert authenticated.post(base + "/generate", headers=HEADERS).json()["status"] == (
        "needs_confirmation")
    assert calls == []
    trusted_confirmation = confirm(authenticated, base, fields(trusted), monkeypatch)
    assert authenticated.put(base + "/selection", headers=HEADERS,
                             json={"stops": [trusted_confirmation]}).json()["status"] == "missing"
    row = db.scalar(select(TripStaticMap).where(TripStaticMap.trip_id == trip["id"]))
    row.stops = [{**row.stops[0], "point": {"provider": "geoapify", "latitude": 52.52,
                                             "longitude": 13.4}}]
    db.commit()
    assert authenticated.get(base).json()["status"] == "needs_confirmation"
    assert authenticated.put(base + "/selection", headers=HEADERS,
                             json={"stops": [fields(trusted)]}).json()["status"] == (
                                 "needs_confirmation")
    assert authenticated.put(base + "/selection", headers=HEADERS,
                             json={"stops": [trusted_confirmation]}).json()["status"] == "missing"
    calls = []

    def fail(_):
        calls.append(1)
        raise render.MapFailure("offline")

    monkeypatch.setattr(render, "fetch_png", fail)
    assert authenticated.post(base + "/generate", headers=HEADERS).json()["status"] != "current"
    version = authenticated.get(path).json()["version"]
    params = {"expected_version": version}
    result = authenticated.post(path + "/public-link", headers=HEADERS, params=params)
    assert result.status_code == 200 and result.json()["map_warning"]
    assert authenticated.get("/api/public/trips/" + result.json()["token"]).status_code == 200
    assert authenticated.post(path + "/public-link", headers=HEADERS,
                              params=params).status_code == 200
    assert authenticated.post(path + "/public-link/rotate", headers=HEADERS,
                              params=params).status_code == 200
    assert calls == [1]


def test_edit_during_generation_does_not_publish_obsolete_map(authenticated, monkeypatch):
    trip = create_trip(authenticated)
    path = f"/api/trips/{trip['id']}"
    base = path + "/static-maps/overview"
    edit = editable(trip)
    edit["items"] = [{"id": str(uuid4()), "day_id": trip["days"][0]["id"], "type": "flight",
                      "calculation_mode": "fixed", "title": "Flight", "currency": "RUB",
                      "unit_price": "120", "map_place": {"name": "Berlin", "address": "",
                          "latitude": 52.52, "longitude": 13.4, "provider": "geoapify"}}]
    assert authenticated.put(path, headers=HEADERS, json=edit).status_code == 200
    candidate = next(c for c in authenticated.get(base).json()["candidates"]
                     if c["label"] == "Berlin")
    source = {k: candidate[k] for k in ("source_key", "source_hash")}
    source = confirm(authenticated, base, source, monkeypatch)
    assert authenticated.put(base + "/selection", headers=HEADERS,
                             json={"stops": [source]}).status_code == 200

    def fetch(_):
        retry = authenticated.post(base + "/generate", headers=HEADERS)
        assert retry.json()["status"] == "generating"
        updated = editable(authenticated.get(path).json())
        updated["items"][0]["map_place"]["name"] = "Paris"
        assert authenticated.put(path, headers=HEADERS, json=updated).status_code == 200
        return png()

    monkeypatch.setattr(render, "fetch_png", fetch)
    result = authenticated.post(base + "/generate", headers=HEADERS)
    assert result.json()["status"] == "needs_confirmation"
    assert authenticated.get(base + "/image").status_code == 404


def test_parallel_sessions_reuse_lease_and_reject_concurrent_edit(monkeypatch):
    schema = f"test_static_map_race_{uuid4().hex}"
    isolated = engine.execution_options(schema_translate_map={None: schema})
    with engine.begin() as db:
        db.execute(CreateSchema(schema))
    try:
        Base.metadata.create_all(isolated)
        with Session(isolated, expire_on_commit=False) as db:
            user = User(login="static-map-race", password_hash="fixture-only")
            db.add(user)
            db.commit()

        def independent_db():
            with Session(isolated) as session:
                yield session

        app = create_app()
        app.dependency_overrides[get_db] = independent_db
        app.dependency_overrides[require_admin] = lambda: user
        started, release = Event(), Event()
        calls = []

        def fetch(params):
            calls.append(params)
            started.set()
            assert release.wait(10)
            return png()

        monkeypatch.setattr(render, "fetch_png", fetch)
        with TestClient(app) as first, TestClient(app) as second:
            trip = create_trip(first)
            path = f"/api/trips/{trip['id']}"
            base = path + "/static-maps/overview"
            edit = editable(trip)
            edit["days"][0]["city"] = "Berlin"
            assert first.put(path, headers=HEADERS, json=edit).status_code == 200
            candidate = first.get(base).json()["candidates"][0]
            source = {k: candidate[k] for k in ("source_key", "source_hash")}
            source = confirm(first, base, source, monkeypatch)
            assert first.put(base + "/selection", headers=HEADERS,
                             json={"stops": [source]}).status_code == 200
            with ThreadPoolExecutor(max_workers=2) as pool:
                future = pool.submit(first.post, base + "/generate", headers=HEADERS)
                try:
                    assert started.wait(10)
                    assert second.post(base + "/generate", headers=HEADERS).json()["status"] == (
                        "generating")
                    changed = editable(second.get(path).json())
                    changed["days"][0]["city"] = "Paris"
                    assert second.put(path, headers=HEADERS, json=changed).status_code == 200
                finally:
                    release.set()
                assert future.result(timeout=15).json()["status"] == "needs_confirmation"
            assert len(calls) == 1
            assert second.get(base + "/image").status_code == 404
    finally:
        with engine.begin() as db:
            db.execute(DropSchema(schema, cascade=True))


def test_simultaneous_generation_requires_trip_lock(monkeypatch):
    schema = f"test_static_map_start_{uuid4().hex}"
    isolated = engine.execution_options(schema_translate_map={None: schema})
    with engine.begin() as db:
        db.execute(CreateSchema(schema))
    try:
        Base.metadata.create_all(isolated)
        with Session(isolated, expire_on_commit=False) as db:
            user = User(login="static-map-start", password_hash="fixture-only")
            db.add(user)
            db.commit()

        def independent_db():
            with Session(isolated) as session:
                yield session

        app = create_app()
        app.dependency_overrides[get_db] = independent_db
        app.dependency_overrides[require_admin] = lambda: user

        def run_race(client, use_lock):
            trip = create_trip(client)
            path = f"/api/trips/{trip['id']}"
            base = path + "/static-maps/overview"
            edit = editable(trip)
            edit["days"][0]["city"] = "Berlin"
            assert client.put(path, headers=HEADERS, json=edit).status_code == 200
            candidate = client.get(base).json()["candidates"][0]
            source = {k: candidate[k] for k in ("source_key", "source_hash")}
            source = confirm(client, base, source, monkeypatch)
            assert client.put(base + "/selection", headers=HEADERS,
                              json={"stops": [source]}).status_code == 200
            scope = MapScope(UUID(trip["id"]))
            start, after_read = Barrier(2), Barrier(2)
            counter_lock, calls, entries = Lock(), [], []
            original_lock, original_init = static_maps.lock_trip, static_maps.MapState.__init__

            def synchronized_lock(db, scope, *, write=False):
                with counter_lock:
                    initial = len(entries) < 2
                    if initial:
                        entries.append(1)
                if initial:
                    start.wait(timeout=10)
                if use_lock:
                    original_lock(db, scope, write=write)

            state_count = []

            def synchronized_state(state, db, scope, *, create=False):
                original_init(state, db, scope, create=create)
                with counter_lock:
                    initial = len(state_count) < 2
                    if initial:
                        state_count.append(1)
                if initial:
                    try:
                        after_read.wait(timeout=1)
                    except BrokenBarrierError:
                        pass

            def fetch(params):
                calls.append(params)
                Event().wait(2)
                return png()

            def generate():
                with Session(isolated) as db:
                    return static_maps.generate_or_reuse(db, scope)

            with monkeypatch.context() as patch:
                patch.setattr(static_maps, "lock_trip", synchronized_lock)
                patch.setattr(static_maps.MapState, "__init__", synchronized_state)
                patch.setattr(render, "fetch_png", fetch)
                with ThreadPoolExecutor(max_workers=2) as pool:
                    futures = [pool.submit(generate) for _ in range(2)]
                    results = [future.result(timeout=15) for future in futures]
            with Session(isolated) as db:
                row = db.scalar(select(TripStaticMap).where(TripStaticMap.trip_id == scope.trip_id))
                assert row.lease is None and row.lease_until is None
            return len(calls), [result["status"] for result in results]

        with TestClient(app) as client:
            calls, statuses = run_race(client, use_lock=True)
            assert calls == 1
            assert sorted(statuses) == ["current", "generating"]
            unlocked_calls, _ = run_race(client, use_lock=False)
            assert unlocked_calls == 2
    finally:
        with engine.begin() as db:
            db.execute(DropSchema(schema, cascade=True))


@pytest.mark.parametrize("status,content_type,oversize", [
    (401, "image/png", False), (403, "image/png", False), (429, "image/png", False),
    (500, "image/png", False), (200, "text/html", False), (200, "image/png", True),
])
def test_provider_rejects_bad_status_mime_and_size(monkeypatch, status, content_type, oversize):
    original_client = httpx.Client
    body = b"x" * (render.MAX_RESPONSE + 1) if oversize else b"bad"
    transport = httpx.MockTransport(lambda request: httpx.Response(
        status, headers={"Content-Type": content_type}, stream=httpx.ByteStream(body)))
    monkeypatch.setattr(render.httpx, "Client", lambda **kw: original_client(transport=transport))
    monkeypatch.setattr(render, "get_settings", lambda: SimpleNamespace(
        geoapify_api_key=SimpleNamespace(get_secret_value=lambda: "fixture-only")))
    with pytest.raises(render.MapFailure):
        render.fetch_png({"width": 800})


def test_provider_timeout_is_sanitized(monkeypatch):
    original_client = httpx.Client

    def fail(request):
        raise httpx.ReadTimeout("fixture-secret", request=request)

    transport = httpx.MockTransport(fail)
    monkeypatch.setattr(render.httpx, "Client", lambda **kw: original_client(transport=transport))
    monkeypatch.setattr(render, "get_settings", lambda: SimpleNamespace(
        geoapify_api_key=SimpleNamespace(get_secret_value=lambda: "fixture-only")))
    with pytest.raises(render.MapFailure) as error:
        render.fetch_png({"width": 800})
    assert "fixture-secret" not in str(error.value)


def test_widely_separated_stops_need_a_supported_zoom():
    with pytest.raises(render.MapFailure, match="масштаб"):
        render.map_params([{"longitude": 0, "latitude": -80}, {"longitude": 0, "latitude": 80}])


def test_numbered_markers_use_white_text_directly_on_blue_including_returns():
    berlin = {"longitude": 13.4, "latitude": 52.52}
    paris = {"longitude": 2.35, "latitude": 48.86}
    marker = render.map_params([berlin, paris, berlin])["marker"]
    pins = [dict(part.split(":", 1) for part in pin.split(";")) for pin in marker.split("|")]
    assert [pin["text"] for pin in pins] == ["1/3", "2"]
    for pin in pins:
        assert pin["color"] == "#184970"
        assert pin["contentcolor"] == "#ffffff"
        assert pin.get("whitecircle") == "no"


def test_oversized_encoded_get_request_stops_before_provider(monkeypatch):
    monkeypatch.setattr(render, "get_settings", lambda: SimpleNamespace(
        geoapify_api_key=SimpleNamespace(get_secret_value=lambda: "fixture-only")))
    monkeypatch.setattr(render.httpx, "Client", lambda **_: pytest.fail("provider called"))
    with pytest.raises(render.MapFailure, match="Слишком длинный запрос"):
        render.fetch_png({"marker": "|" * 700})


def test_selection_order_replaces_one_image_for_active_link(authenticated, db, monkeypatch):
    from app import maps, trips

    monkeypatch.setattr(trips, "publication_readiness", lambda db, trip: {
        "ready": True, "blockers": [], "issues": [], "version": trip.version,
    })

    def publish(path):
        version = authenticated.get(path).json()["version"]
        return authenticated.post(path + "/public-link", headers=HEADERS,
                                  params={"expected_version": version}).json()

    calls = []
    monkeypatch.setattr(render, "fetch_png", lambda params: calls.append(params) or png())
    cities = {"Berlin": (52.52, 13.4), "Paris": (48.86, 2.35)}

    def search(path, params):
        assert path == "geocode/search"
        city = params["text"]
        lat, lon = cities[city]
        return {"results": [{"name": city, "formatted": city, "lat": lat, "lon": lon}]}

    monkeypatch.setattr(maps, "provider_json", search)
    trip = create_trip(authenticated)
    path = "/api/trips/" + trip["id"]
    base = path + "/static-maps/overview"
    image_path = "/static-maps/overview/image"
    membership = publish(path)
    public = "/api/public/trips/" + membership["token"]
    image_path += "?revision=" + authenticated.get(public).json()["media_revision"]
    other = create_trip(authenticated)
    other_link = publish("/api/trips/" + other["id"])
    edit = editable(trip)
    edit["days"][0]["city"], edit["days"][1]["city"] = cities
    assert authenticated.put(path, headers=HEADERS, json=edit).status_code == 200
    chosen = []
    for stop in authenticated.get(base).json()["candidates"]:
        key = stop["source_key"]
        proof = authenticated.get(base + "/search", params={"source_key": key, "q": stop["label"]})
        chosen.append({"source_key": key, "source_hash": stop["source_hash"],
                       "confirmation": proof.json()["results"][0]["confirmation"]})

    def save(stops):
        return authenticated.put(base + "/selection", headers=HEADERS, json={"stops": stops})

    assert save(chosen).json()["status"] == "missing"
    assert authenticated.get(public + image_path).status_code == 404
    assert calls == []
    with monkeypatch.context() as legacy:
        legacy.setattr(render, "RENDER_VERSION", 1)
        assert authenticated.post(base + "/generate", headers=HEADERS).json()["status"] == "current"
    assert authenticated.get(base).json()["status"] == "stale"
    assert authenticated.get(public + image_path).status_code == 404
    assert len(calls) == 1
    assert authenticated.post(base + "/generate", headers=HEADERS).json()["status"] == "current"
    assert len(calls) == 2
    assert authenticated.get(public + image_path).status_code == 404
    publish(path)
    image_path = ("/static-maps/overview/image?revision=" +
                  authenticated.get(public).json()["media_revision"])
    assert authenticated.get(public).json()["overview_map"]["labels"] == ["Berlin", "Paris"]
    map_ids = select(TripStaticMap.id).where(TripStaticMap.trip_id == trip["id"])
    row_id = db.scalars(map_ids).one()
    other_image = "/api/public/trips/" + other_link["token"] + image_path
    assert authenticated.get(other_image).status_code == 404
    edit = editable(authenticated.get(path).json())
    edit["client_note"] = "Only the text changed"
    assert authenticated.put(path, headers=HEADERS, json=edit).status_code == 200
    assert authenticated.get(public + image_path).status_code == 200
    assert authenticated.post(base + "/generate", headers=HEADERS).json()["status"] == "current"
    assert save(chosen[::-1]).json()["status"] == "stale"
    assert authenticated.get(public + image_path).status_code == 200
    assert len(calls) == 2
    assert authenticated.post(base + "/generate", headers=HEADERS).json()["status"] == "current"
    assert authenticated.get(public).json()["overview_map"]["labels"] == ["Berlin", "Paris"]
    publish(path)
    image_path = ("/static-maps/overview/image?revision=" +
                  authenticated.get(public).json()["media_revision"])
    assert authenticated.get(public).json()["overview_map"]["labels"] == ["Paris", "Berlin"]
    assert calls[1]["marker"] != calls[2]["marker"]
    assert db.scalars(map_ids).one() == row_id
    version = authenticated.get(path).json()["version"]
    assert authenticated.delete(path + "/public-link", headers=HEADERS,
                                params={"expected_version": version}).status_code == 204
    assert authenticated.get(public + image_path).status_code == 404
    authenticated.cookies.clear()
    assert authenticated.get(base + "/image").status_code == 401
    assert authenticated.post(base + "/generate", headers=HEADERS).status_code == 401
    assert len(calls) == 3
