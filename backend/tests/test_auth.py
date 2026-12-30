from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from threading import Event
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import delete, event, select, update
from sqlalchemy.orm import Session as DatabaseSession
from starlette.requests import Request

from app.config import Settings, get_settings
from app.models import LoginAttempt, Session, User
from tests.conftest import FIXTURE_PASSWORD

HEADERS = {"X-Requested-With": "TravelClub", "Origin": "http://localhost:3000"}


def test_login_session_and_logout(client, admin):
    assert client.get("/api/auth/me").status_code == 401
    response = client.post(
        "/api/auth/login",
        headers=HEADERS,
        json={"login": " FIXTURE-ADMIN ", "password": FIXTURE_PASSWORD},
    )
    assert response.status_code == 200
    assert response.json() == {"id": str(admin.id), "login": "fixture-admin"}
    cookie = response.headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=lax" in cookie and "Max-Age=43200" in cookie
    assert client.get("/api/auth/me").json()["id"] == str(admin.id)
    token = client.cookies.get("travel_session")
    assert client.post("/api/auth/logout", headers=HEADERS).status_code == 204
    client.cookies.set("travel_session", token)
    assert client.get("/api/auth/me").status_code == 401


def test_change_password_keeps_current_session_and_revokes_other_sessions(client, admin):
    assert (
        client.post(
            "/api/auth/login",
            headers=HEADERS,
            json={"login": admin.login, "password": FIXTURE_PASSWORD},
        ).status_code
        == 200
    )
    current_token = client.cookies.get("travel_session")

    with TestClient(client.app) as other_browser:
        assert (
            other_browser.post(
                "/api/auth/login",
                headers=HEADERS,
                json={"login": admin.login, "password": FIXTURE_PASSWORD},
            ).status_code
            == 200
        )

        response = client.post(
            "/api/auth/password",
            headers=HEADERS,
            json={"current_password": FIXTURE_PASSWORD, "new_password": "TEST-ONLY-NEW-123"},
        )

        assert response.status_code == 204
        assert response.content == b""
        assert client.cookies.get("travel_session") == current_token
        assert client.get("/api/auth/me").status_code == 200
        assert other_browser.get("/api/auth/me").status_code == 401
        assert (
            other_browser.post(
                "/api/auth/login",
                headers=HEADERS,
                json={"login": admin.login, "password": "TEST-ONLY-NEW-123"},
            ).status_code
            == 200
        )
        wrong_current = client.post(
            "/api/auth/password",
            headers=HEADERS,
            json={"current_password": FIXTURE_PASSWORD, "new_password": "ANOTHER-TEST-ONLY-456"},
        )
        assert wrong_current.status_code == 400
        assert wrong_current.json()["message"] == "Текущий пароль неверен"
        assert client.get("/api/auth/me").status_code == 200
        assert other_browser.get("/api/auth/me").status_code == 200

        restore = client.post(
            "/api/auth/password",
            headers=HEADERS,
            json={"current_password": "TEST-ONLY-NEW-123", "new_password": FIXTURE_PASSWORD},
        )
        assert restore.status_code == 204


def test_change_password_requires_authentication_and_valid_length(client, admin):
    payload = {"current_password": FIXTURE_PASSWORD, "new_password": "TEST-ONLY-12"}
    unauthenticated = client.post("/api/auth/password", headers=HEADERS, json=payload)
    assert unauthenticated.status_code == 401

    assert (
        client.post(
            "/api/auth/login",
            headers=HEADERS,
            json={"login": admin.login, "password": FIXTURE_PASSWORD},
        ).status_code
        == 200
    )
    for invalid_password in ("x" * 11, "x" * 1025):
        invalid = client.post(
            "/api/auth/password",
            headers=HEADERS,
            json={"current_password": FIXTURE_PASSWORD, "new_password": invalid_password},
        )
        assert invalid.status_code == 422
        assert any(
            item["field"] == "body.new_password"
            and any(limit in item["message"] for limit in ("12", "1024"))
            for item in invalid.json()["details"]
        )
        assert client.get("/api/auth/me").status_code == 200

    changed = client.post(
        "/api/auth/password",
        headers=HEADERS,
        json={"current_password": FIXTURE_PASSWORD, "new_password": "TEST-ONLY-12"},
    )
    assert changed.status_code == 204
    restored = client.post(
        "/api/auth/password",
        headers=HEADERS,
        json={"current_password": "TEST-ONLY-12", "new_password": FIXTURE_PASSWORD},
    )
    assert restored.status_code == 204


def test_password_change_refreshes_previously_loaded_user(client, admin, db):
    from app.auth import change_password, password_hasher
    from app.schemas import PasswordChangeInput

    assert client.post(
        "/api/auth/login", headers=HEADERS,
        json={"login": admin.login, "password": FIXTURE_PASSWORD},
    ).status_code == 200
    token = client.cookies.get("travel_session")
    old_hash = admin.password_hash
    db.execute(
        update(User).where(User.id == admin.id)
        .values(password_hash=password_hasher.hash("OTHER-TEST-PASSWORD-123"))
        .execution_options(synchronize_session=False)
    )
    assert admin.password_hash == old_hash
    request = Request({
        "type": "http", "headers": [(b"cookie", f"travel_session={token}".encode())],
    })
    with pytest.raises(HTTPException) as error:
        change_password(
            PasswordChangeInput(
                current_password=FIXTURE_PASSWORD, new_password="NEW-TEST-PASSWORD-123"
            ),
            request, admin, db,
        )
    assert error.value.status_code == 400


def test_login_and_password_change_serialize_session_revocation(monkeypatch):
    from app.auth import password_hasher
    from app.db import engine
    from app.main import create_app

    login_name = f"concurrent-{uuid4()}"
    new_password = "NEW-TEST-PASSWORD-123"
    with DatabaseSession(engine) as db:
        user = User(login=login_name, password_hash=password_hasher.hash(FIXTURE_PASSWORD))
        db.add(user)
        db.commit()
        user_id = user.id

    login_verifying = Event()
    release_login = Event()
    password_lock_requested = Event()
    original_verify = password_hasher.verify

    def controlled_verify(self, hash_value, password):
        if not login_verifying.is_set():
            login_verifying.set()
            assert release_login.wait(10)
        return original_verify(hash_value, password)

    def observe_lock(conn, cursor, statement, parameters, context, executemany):
        if login_verifying.is_set() and "FOR UPDATE" in statement:
            password_lock_requested.set()

    def login_in_thread():
        with TestClient(create_app()) as browser:
            response = browser.post(
                "/api/auth/login", headers=HEADERS,
                json={"login": login_name, "password": FIXTURE_PASSWORD},
            )
            return response.status_code, browser.cookies.get("travel_session")

    def change_in_thread(token):
        with TestClient(create_app()) as browser:
            browser.cookies.set("travel_session", token)
            return browser.post(
                "/api/auth/password", headers=HEADERS,
                json={"current_password": FIXTURE_PASSWORD, "new_password": new_password},
            ).status_code

    try:
        with TestClient(create_app()) as browser:
            assert browser.post(
                "/api/auth/login", headers=HEADERS,
                json={"login": login_name, "password": FIXTURE_PASSWORD},
            ).status_code == 200
            token = browser.cookies.get("travel_session")
        monkeypatch.setattr(type(password_hasher), "verify", controlled_verify)
        event.listen(engine, "before_cursor_execute", observe_lock)
        with ThreadPoolExecutor(max_workers=1, thread_name_prefix="auth-login") as login_pool:
            with ThreadPoolExecutor(max_workers=1) as password_pool:
                login_future = login_pool.submit(login_in_thread)
                assert login_verifying.wait(10)
                password_future = password_pool.submit(change_in_thread, token)
                assert password_lock_requested.wait(10)
                assert not password_future.done()
                release_login.set()
                login_status, new_token = login_future.result(timeout=10)
                assert login_status == 200
                assert password_future.result(timeout=10) == 204
        with TestClient(create_app()) as browser:
            browser.cookies.set("travel_session", new_token)
            assert browser.get("/api/auth/me").status_code == 401
    finally:
        release_login.set()
        if event.contains(engine, "before_cursor_execute", observe_lock):
            event.remove(engine, "before_cursor_execute", observe_lock)
        with DatabaseSession(engine) as db:
            db.execute(delete(User).where(User.id == user_id))
            db.execute(delete(LoginAttempt).where(LoginAttempt.login == login_name))
            db.commit()


def test_normalized_login_length_is_rejected_before_database_access(client):
    response = client.post(
        "/api/auth/login",
        headers=HEADERS,
        json={"login": "İ" * 120, "password": "fictional-wrong"},
    )
    assert response.status_code == 422
    assert "логин" in response.json()["message"].lower()


def test_csrf_rejects_missing_header_and_foreign_origin(client, admin):
    payload = {"login": admin.login, "password": FIXTURE_PASSWORD}
    password_payload = {"current_password": FIXTURE_PASSWORD, "new_password": "TEST-ONLY-12"}
    assert client.post("/api/auth/login", json=payload).status_code == 403
    assert client.post("/api/auth/password", json=password_payload).status_code == 403
    assert (
        client.post(
            "/api/auth/login",
            json=payload,
            headers={**HEADERS, "Origin": "https://untrusted.example"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/auth/password",
            json=password_payload,
            headers={**HEADERS, "Origin": "https://untrusted.example"},
        ).status_code
        == 403
    )
    assert client.post("/api/auth/login", json=payload, headers=HEADERS).status_code == 200


@pytest.mark.parametrize(
    "origin",
    [
        "https://public.example",
        "https://research.example",
        "http://localhost:3300",
        "http://127.0.0.1:3300",
        "http://localhost:3101",
        "http://127.0.0.1:3101",
        "http://localhost:3102",
        "http://127.0.0.1:3102",
    ],
)
def test_csrf_accepts_exact_configured_app_origins(client, admin, monkeypatch, origin):
    settings = Settings(
        postgres_password="test-only-password",
        allowed_origin="https://public.example",
        research_origin="https://research.example",
        additional_allowed_origins=(
            "http://localhost:3300,http://127.0.0.1:3300,"
            "http://localhost:3101,http://127.0.0.1:3101,"
            "http://localhost:3102,http://127.0.0.1:3102"
        ),
    )
    monkeypatch.setattr("app.main.get_settings", lambda: settings)

    response = client.post(
        "/api/auth/login",
        headers={"X-Requested-With": "TravelClub", "Origin": origin},
        json={"login": admin.login, "password": FIXTURE_PASSWORD},
    )

    assert response.status_code == 200


@pytest.mark.parametrize(
    "origin",
    [
        "http://localhost:3301",
        "https://localhost:3300",
        "http://localhost.evil.example:3101",
        "http://localhost:3101.attacker.example",
        "http://localhost:3103",
    ],
)
def test_csrf_rejects_origins_that_only_look_like_allowed_apps(client, monkeypatch, origin):
    settings = Settings(
        postgres_password="test-only-password",
        allowed_origin="https://public.example",
        research_origin="https://research.example",
        additional_allowed_origins=(
            "http://localhost:3300,http://127.0.0.1:3300,"
            "http://localhost:3101,http://127.0.0.1:3101,"
            "http://localhost:3102,http://127.0.0.1:3102"
        ),
    )
    monkeypatch.setattr("app.main.get_settings", lambda: settings)

    response = client.post(
        "/api/auth/login",
        headers={"X-Requested-With": "TravelClub", "Origin": origin},
        json={"login": "untrusted-origin", "password": "fictional-password"},
    )

    assert response.status_code == 403
    assert response.json()["code"] == "CSRF_REJECTED"


def test_login_attempts_limited_by_login_across_ips(client, admin):
    for attempt in range(5):
        response = client.post(
            "/api/auth/login",
            headers={**HEADERS, "X-Forwarded-For": f"198.51.100.{attempt}"},
            json={"login": admin.login, "password": "fictional-wrong"},
        )
        assert response.status_code == 401
    response = client.post(
        "/api/auth/login",
        headers=HEADERS,
        json={"login": admin.login, "password": FIXTURE_PASSWORD},
    )
    assert response.status_code == 429
    assert int(response.headers["Retry-After"]) > 0


def test_ip_limit_cannot_be_bypassed_by_forwarded_header(client):
    for attempt in range(20):
        response = client.post(
            "/api/auth/login",
            headers={**HEADERS, "X-Forwarded-For": f"198.51.100.{attempt}"},
            json={"login": f"nonexistent-{attempt}", "password": "fictional-wrong"},
        )
        assert response.status_code == 401
    assert (
        client.post(
            "/api/auth/login",
            headers=HEADERS,
            json={"login": "another", "password": "fictional-wrong"},
        ).status_code
        == 429
    )


@pytest.mark.parametrize(
    ("peer", "header", "expected"),
    [
        ("172.19.0.4", "198.51.100.1", "198.51.100.1"),
        ("172.19.0.4", "198.51.100.2", "198.51.100.2"),
        ("172.19.0.5", "198.51.100.1", "172.19.0.5"),
        ("172.19.0.4", "198.51.100.1, 198.51.100.2", "172.19.0.4"),
    ],
)
def test_login_client_address_requires_exact_gateway_and_single_ip(
    monkeypatch, peer, header, expected
):
    from app.auth import login_client_ip

    monkeypatch.setattr(get_settings(), "trusted_gateway_ip", "172.19.0.4")
    request = Request({
        "type": "http", "client": (peer, 1234),
        "headers": [(b"x-travel-client-ip", header.encode())],
    })
    assert login_client_ip(request) == expected


def test_gateway_clients_have_independent_login_limits(client, monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "trusted_gateway_ip", "172.19.0.4")
    monkeypatch.setattr(settings, "login_limit_per_ip", 2)

    async def gateway_peer(scope, receive, send):
        scope = {**scope, "client": ("172.19.0.4", 1234)}
        await client.app(scope, receive, send)

    with TestClient(gateway_peer) as browser:
        for index, address in enumerate(("198.51.100.1", "198.51.100.2") * 2):
            response = browser.post(
                "/api/auth/login",
                headers={**HEADERS, "X-Travel-Client-IP": address},
                json={"login": f"unknown-client-{index}", "password": "fictional-wrong"},
            )
            assert response.status_code == 401
        response = browser.post(
            "/api/auth/login",
            headers={**HEADERS, "X-Travel-Client-IP": "198.51.100.1"},
            json={"login": "another-client", "password": "fictional-wrong"},
        )
        assert response.status_code == 429


def test_expired_sessions_rejected_and_tokens_not_stored(client, admin, db):
    client.post(
        "/api/auth/login",
        headers=HEADERS,
        json={"login": admin.login, "password": FIXTURE_PASSWORD},
    )
    saved = db.scalar(select(Session))
    assert saved.token_digest != client.cookies.get("travel_session")
    assert len(saved.token_digest) == 64
    db.execute(update(Session).values(expires_at=datetime.now(UTC) - timedelta(seconds=1)))
    db.commit()
    assert client.get("/api/auth/me").status_code == 401


def test_secure_cookie_and_no_credential_disclosure(client, admin, monkeypatch):
    unknown = client.post(
        "/api/auth/login", headers=HEADERS, json={"login": "unknown", "password": "fictional-wrong"}
    )
    wrong = client.post(
        "/api/auth/login",
        headers=HEADERS,
        json={"login": admin.login, "password": "fictional-wrong"},
    )
    assert unknown.json() == wrong.json()
    monkeypatch.setattr(get_settings(), "cookie_secure", True)
    response = client.post(
        "/api/auth/login",
        headers=HEADERS,
        json={"login": admin.login, "password": FIXTURE_PASSWORD},
    )
    assert "; Secure" in response.headers["set-cookie"]
    assert "password" not in response.text and "hash" not in response.text
    with pytest.raises(ValidationError, match="Production requires"):
        Settings(app_env="production", cookie_secure=False)


def test_bootstrap_prompts_create_hashed_admin_and_duplicate_is_rejected(client, db, monkeypatch):
    from app import bootstrap

    @contextmanager
    def local_session():
        yield db

    monkeypatch.setattr(bootstrap, "SessionLocal", local_session)
    monkeypatch.setattr("builtins.input", lambda _: "  NEW-FIXTURE-ADMIN  ")
    monkeypatch.setattr(bootstrap.getpass, "getpass", lambda _: FIXTURE_PASSWORD)
    assert bootstrap.main() == 0
    user = db.scalar(select(User).where(User.login == "new-fixture-admin"))
    assert user.password_hash.startswith("$argon2id$")
    assert FIXTURE_PASSWORD not in user.password_hash
    assert (
        client.post(
            "/api/auth/login",
            headers=HEADERS,
            json={"login": user.login, "password": FIXTURE_PASSWORD},
        ).status_code
        == 200
    )
    assert bootstrap.main() == 1
