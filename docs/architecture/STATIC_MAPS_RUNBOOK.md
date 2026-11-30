# Static overview maps: operations

Identify the local release candidate with `git rev-parse HEAD` after the checks. Deployment is requested; server access is not yet available. Preflight and backup must be completed before deployment. Live API verification is deferred to the server.

## Preparation and migration

Before deployment, identify the exact approved SHA and environment, verify backup and restore procedures, available PostgreSQL space, and a rollback owner. Preserve current data and secrets. Backend configuration uses `GEOAPIFY_API_KEY` for static maps and forward geocoding, and `GEOAPIFY_MAPS_API_KEY` for browser tiles; set values through the server secret mechanism, never logs or source control. Check `APP_ENV`, `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `ALLOWED_ORIGIN`, and `COOKIE_SECURE` against the intended deployment.

The internal backend migration `f31a6c72bd04` creates `trip_static_maps`. After a verified backup, the existing backend startup applies migrations; verify Alembic current is head and backend readiness using the deployment's existing health checks. Confirm normal authenticated and public trip access. Watch for `Unable to render overview map`, `Unable to prepare overview map after issuing a trip link`, and `Unable to check overview map after issuing a trip link`; these warnings intentionally avoid provider details. Do not log provider URLs, API keys or share tokens.

## Controlled live check

Only after server access, preflight, backup, and deployment, use a synthetic demo trip and the production backend's allowed egress IP with a suitably restricted key. Select published stops, independently confirm any unverified coordinates, generate once and inspect the image and attribution. Repeat generation unchanged and check provider usage does not increase; open and reload the shared overview and verify no generation occurs. Change a selected stop and verify the stale map is not served. Verify graceful fallback from provider failure using a local mock or an isolated environment; do not disrupt the production provider. Check access with revoked or rotated links and confirm no-store on images. Record provider call counts and artifact size without recording secrets or tokens. A local mock result does not prove a live Geoapify response.

## Disable and rollback

There is no dedicated feature flag in this candidate. Operationally stop initiating generation and use the fallback if the provider fails; removing the map key prevents new provider rendering but also affects any other functionality sharing that key, so assess impact first. For code rollback, deploy the previously verified compatible application version according to the server's existing rollback procedure. Do not downgrade the database automatically: migration downgrade drops stored map data. Restore from a verified backup only under an explicit recovery plan, accounting for writes since backup. No production changes, redeployment, or rollback were performed during local acceptance.

## Local verification, 2026-11-30

- `backend/tests/test_static_maps.py`: 15 passed using isolated PostgreSQL container `travel-static-maps-backend-test-1130`, test credentials injected into process environment and `Settings.model_config['env_file'] = None`. The persistence check opens new app and database connections after mocked map generation and verifies no further provider call; it does not restart an OS process or container. Live provider calls were not made.
- A new empty database in that test container upgraded to `f31a6c72bd04` head. A separate database `static_maps_acceptance_upgrade_1130` upgraded from `e72d48a2c501` to head with a synthetic user row preserved.
- Lint, typecheck and builds passed for all apps. Constructor full Vitest: 424 passed and 4 failed initially; three pre-existing missing-label/combobox failures repeated, and the timeout passed on rerun. Gateway: 10/10 passed; Interviews: 51/51 passed.
- Both isolated browser mock checks passed: `node e2e/static-maps-browser-check.mjs` from `apps/trip-constructor` checks a component fixture, and `npm.cmd exec --prefix apps/website -- playwright test --config apps/website/e2e/static-overview-map.config.ts` checks synthetic UI at five widths. Neither validates the real provider or server.
- Production and live server verification were not run because requested access is missing. No claim of full acceptance or production readiness is made.
