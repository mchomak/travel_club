import pytest

TRIP = "00000000-0000-4000-8000-000000000001"
OTHER = "00000000-0000-4000-8000-000000000002"


@pytest.mark.parametrize("path", [
    "/api/auth/me",
    "/api/trips",
    f"/api/trips/{TRIP}",
    f"/api/trips/{TRIP}/operations/{OTHER}",
    f"/api/trips/{TRIP}/history",
    f"/api/trips/{TRIP}/validation",
    f"/api/trips/{TRIP}/preview",
    f"/api/trips/{TRIP}/public-preview",
    f"/api/trips/{TRIP}/public-link",
    f"/api/trips/{TRIP}/reimport/backups",
    f"/api/trips/{TRIP}/static-maps/overview",
    f"/api/trips/{TRIP}/static-maps/overview/search?q=Place",
    f"/api/trips/{TRIP}/static-maps/overview/image",
    f"/api/trips/{TRIP}/photos/upload-example",
    "/api/import-drafts",
    f"/api/import-drafts/{OTHER}",
    "/api/maps/config",
    "/api/maps/search?q=Place",
    "/api/maps/reverse?latitude=1&longitude=2",
])
def test_constructor_read_endpoints_require_admin(client, path):
    response = client.get(path)
    assert response.status_code == 401, path
