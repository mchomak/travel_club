# Static overview maps: operations

Identify the local release candidate with `git rev-parse HEAD` after the checks. Deployment and live API verification from the production backend are a separate task under `TC_Codex_Static_Maps_Deployment.md`. Complete preflight and backup before deploying the approved candidate.

## Preparation and migration

Before deployment, identify the exact approved SHA and environment, verify backup and restore procedures, available PostgreSQL space, and a rollback owner. Preserve current data and secrets. Backend configuration uses `GEOAPIFY_API_KEY` for static maps and forward geocoding, and `GEOAPIFY_MAPS_API_KEY` for browser tiles; set values through the server secret mechanism, never logs or source control. Check `APP_ENV`, `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `ALLOWED_ORIGIN`, and `COOKIE_SECURE` against the intended deployment.

The internal backend migration `f31a6c72bd04` creates `trip_static_maps`. After a verified backup, the existing backend startup applies migrations; verify Alembic current is head and backend readiness using the deployment's existing health checks. Confirm normal authenticated and public trip access. Watch for `Unable to render overview map`, `Unable to prepare overview map after issuing a trip link`, and `Unable to check overview map after issuing a trip link`; these warnings intentionally avoid provider details. Do not log provider URLs, API keys or share tokens.

## Controlled live check

Only after server access, preflight, backup, and deployment, use a synthetic demo trip and the production backend's allowed egress IP with a suitably restricted key. Select published stops, independently confirm any unverified coordinates, generate once and inspect the image and attribution. Repeat generation unchanged and check provider usage does not increase; open and reload the shared overview and verify no generation occurs. Change a selected stop and verify the stale map is not served. Verify graceful fallback from provider failure using a local mock or an isolated environment; do not disrupt the production provider. Check access with revoked or rotated links and confirm no-store on images. Record provider call counts and artifact size without recording secrets or tokens. A local mock result does not prove a live Geoapify response.

## Disable and rollback

There is no dedicated feature flag in this candidate. Operationally stop initiating generation and use the fallback if the provider fails; removing the map key prevents new provider rendering but also affects any other functionality sharing that key, so assess impact first. For code rollback, deploy the previously verified compatible application version according to the server's existing rollback procedure. Do not downgrade the database automatically: migration downgrade drops stored map data. Restore from a verified backup only under an explicit recovery plan, accounting for writes since backup. No production changes, redeployment, or rollback were performed during local acceptance.

## Storage estimates

Each trip can retain one overview image. Regeneration replaces its content in the same row. Estimate image payload as the number of trips with a stored image multiplied by the average stored `size_bytes`. Use `SELECT sum(size_bytes) FROM trip_static_maps` for actual payload and `SELECT pg_total_relation_size('trip_static_maps')` for the on-disk table, indexes and TOAST storage. Allow additional space for WAL during updates and for retained backups. Measure representative live images before forecasting production disk usage.

Day maps are outside the current implementation. For a future version that stores one overview per mapped trip and one image per mapped day, estimate total image payload in bytes as `mapped trips × (1 + average number of days with maps per mapped trip) × average image size in bytes`. Include trips with zero mapped days in the day average and use the mean image size across both overview and day maps.

## Local verification, 2026-11-30

- The backend suite passed 359 tests and skipped one. All 18 static-map tests passed with a mocked provider. A separate container persistence check recovered the stored 2,322-byte synthetic image after restart.
- An empty disposable PostgreSQL database migrated to `f31a6c72bd04`. A database at previous head `e72d48a2c501` upgraded to the same revision and retained its synthetic data.
- Frontend lint, typecheck and production builds passed for all three apps. Three existing Constructor tests failed on label or combobox assertions. The targeted Constructor map and preview checks passed all 11 tests, and the targeted Website page and overview-map checks passed all 45.
- The Constructor browser fixture passed with `node e2e/static-maps-browser-check.mjs` from `apps/trip-constructor`. The Website browser fixture passed at 390, 768, 1280, 1440 and 1920 CSS pixels using `npm.cmd exec --prefix apps/website -- playwright test --config apps/website/e2e/static-overview-map.config.ts --timeout=120000`. Both fixtures used synthetic images.
- Live API verification is deferred to the server. Production image size, attribution, credit usage and provider response from the allowed egress IP remain unverified.
