# AGENTS.md — Travel Club

Project-level instructions for Codex. Keep this file compact: task-specific requirements belong in the user's current prompt, while this file defines durable project context, engineering constraints, and working style.

## 1. Project context

Travel Club is a custom travel-service website with two layers:

1. **Public website** — the future customer-facing brand site. It will present the company, services, open group trips, request forms, and potentially payments. The visual direction may later use rich photography, video, motion, and 3D.
2. **Private admin area** — an internal tool used by the founders to build, price, save, and edit travel itineraries.

Current priority: **build the technical foundation and the private trip-constructor first**. Public pages may exist as lightweight placeholders until explicitly requested.

Core business products:
- itinerary planning;
- turnkey trip organization;
- accompanied group trips.

The trip-constructor is the shared calculation foundation for all three products.

## 2. Current product scope

The internal constructor should eventually support:
- trips with arbitrary start/end dates;
- multiple countries and cities in one trip;
- day-by-day and time-based itinerary planning;
- flights, trains/buses, transfers, hotels, excursions, activities, transport rental, insurance, and custom items;
- notes for the whole trip, each day, and each itinerary item;
- participant count;
- multiple currencies with manually entered exchange rates;
- automatic cost calculation;
- markup or target margin calculation;
- saved trips in PostgreSQL;
- reopening, editing, duplicating, archiving, and deleting trips;
- a client preview that hides internal pricing and notes;
- protected access through admin authentication.

Do not implement future business systems unless explicitly requested. Examples of out-of-scope features by default:
- real payment integration;
- automatic flight/hotel price APIs;
- booking engines;
- full CRM;
- accounting system;
- tax engine;
- complex employee roles;
- mobile app;
- production 3D experiences for the admin panel.

## 3. Preferred stack

Use this stack unless the existing repository already establishes a compatible alternative or the task explicitly changes it.

### Backend
- Python
- FastAPI
- SQLAlchemy 2
- Alembic
- PostgreSQL
- Pydantic
- pytest

### Frontend
- Next.js
- React
- TypeScript
- Tailwind CSS
- a small, accessible component library when useful
- React Hook Form + schema validation where forms are non-trivial
- TanStack Query or an equivalent server-state solution when useful

### Infrastructure
- Docker
- Docker Compose for local development
- environment variables via `.env`
- committed `.env.example`

Use current stable, non-deprecated package versions. Avoid unnecessary dependencies.

## 4. Architecture principles

Build a **modular monolith**, not microservices.

Prefer clear boundaries between:
- UI;
- API;
- persistence;
- authentication;
- pricing/business logic.

Important invariants:
- PostgreSQL is the source of persisted business data.
- The backend is authoritative for financial calculations.
- Frontend calculations may be used for instant UX feedback, but must not diverge from backend rules.
- Money must not use binary floating point for authoritative calculations. Use `Decimal` in Python and `NUMERIC/DECIMAL` in PostgreSQL.
- Pricing formulas must live in a clear reusable domain/service layer, not be scattered through UI components.
- Avoid duplicating formulas across endpoints or screens.
- Prefer one flexible itinerary-item model with calculation modes over a separate hard-coded subsystem for every travel item type.

Design today's code so future additions are possible without speculative infrastructure. Extensible does not mean abstract everything now.

## 5. Trip cost model

A trip is composed of cost items. Each item has a calculation mode.

Supported calculation concepts include:

### Per person
`total = unit_price × participants × quantity`

### Fixed for the group
`total = unit_price × quantity`

### Capacity-based unit
For transfers, vehicles, guides with capacity, etc.:

`units = ceil(participants / capacity)`

`total = unit_price × units × quantity`

### Hotel / room per night
`rooms = ceil(guests / room_capacity)` unless manually overridden.

`total = room_price_per_night × rooms × nights`

### Per day
`total = unit_price × days × quantity`

### Per person per day
`total = unit_price × participants × days × quantity`

### Manual total
The user provides the final amount directly.

An item may use fewer participants than the trip total. Example: 5 travelers, but only 3 join an activity.

Never silently double-count multi-day items when producing day totals and trip totals.

## 6. Markup vs margin

Keep these concepts distinct in code and UI.

### Markup
Given cost `C` and markup `m`:

`price = C × (1 + m)`

### Target margin
Given cost `C` and target margin `r`:

`price = C / (1 - r)`

Always make the selected calculation mode explicit. Do not label an ambiguous input simply as "margin %" if it may mean markup.

## 7. Currency rules

The trip has a base currency.

Individual items may use other currencies. For MVP, exchange rates are entered manually per trip.

Persist enough data to reproduce a historical calculation:
- original amount;
- original currency;
- exchange rate used;
- normalized amount in the trip base currency.

Do not add an external FX API unless explicitly requested.

## 8. Authentication and security

The admin area is private.

Default assumptions:
- no public registration;
- one admin role is enough until requirements change;
- passwords are stored only as secure hashes;
- protect admin API routes server-side, not only in the frontend;
- use secure session/auth cookie settings in production;
- secrets never go into source control;
- validate untrusted input at API boundaries;
- do not expose internal stack traces to users.

Do not invent an enterprise identity architecture for an MVP.

## 9. UI/UX freedom

The user intentionally gives Codex creative freedom on UI/UX.

For the **admin trip-constructor**:
- optimize for clarity, speed, and low cognitive load;
- assume a non-technical user must understand it without training;
- prefer a visual itinerary/timeline over an Excel-like wall of columns;
- keep financial summaries easy to find;
- make common actions obvious;
- use sensible defaults based on item type;
- reveal advanced controls only when needed;
- use plain human language instead of database or engineering terminology;
- desktop is the primary workflow, but the UI must remain usable on tablet/mobile;
- avoid decorative complexity that slows daily work.

Do **not** treat layouts, component placement, exact visual style, spacing, or micro-interactions as fixed unless the current task specifies them. Make strong design decisions yourself and keep the result cohesive.

For the future **public website**:
- architecture should not block expressive editorial design, motion, photography, video, WebGL/Three.js/React Three Fiber, or immersive transitions;
- do not preload those heavy capabilities into the admin panel without a concrete need.

## 10. Work style

### Understand before changing
Before a meaningful implementation:
1. inspect the relevant repository files;
2. understand the existing structure and conventions;
3. identify the smallest coherent change;
4. define how the result will be verified.

For multi-step work, state a short implementation plan, then execute it. Do not repeatedly ask for confirmation on routine technical choices.

### Ask only when it matters
Do not block on minor decisions that can be safely inferred.

Make a reasonable choice and continue for:
- exact button labels;
- spacing;
- component library choices;
- ordinary folder structure details;
- common implementation details.

Ask or explicitly flag the issue when ambiguity could materially cause:
- data loss;
- wrong financial calculations;
- a security weakness;
- a major architectural rewrite;
- incompatible business behavior.

### Simplicity first
- Build only what the current task needs.
- Prefer straightforward code over clever abstractions.
- Do not add services, queues, caches, event buses, repositories, factories, or generic frameworks without a concrete reason.
- If a simpler implementation is equally correct and maintainable, use it.

### Surgical edits
When working in an existing codebase:
- do not refactor unrelated code;
- preserve existing conventions unless they conflict with the task;
- remove only dead code created by your own changes;
- mention unrelated problems instead of opportunistically rewriting them.

## 11. Data integrity

Financial and itinerary data are business-critical.

When changing:
- trip dates;
- participant count;
- currencies;
- item calculation modes;
- hotel dates;
- capacities;

ensure dependent totals are recalculated correctly.

Do not silently destroy populated days when a trip date range shrinks. Require an explicit destructive action or confirmation path in the product logic.

Database schema changes must use migrations.

## 12. Validation and error handling

Validate at both appropriate frontend UX boundaries and authoritative backend boundaries.

Important examples:
- start date must not be after end date;
- capacity must be positive;
- participants must be positive where applicable;
- percentages must be in a valid range;
- required exchange rates must exist before authoritative conversion;
- hotel checkout must be after check-in;
- invalid financial operations must fail explicitly rather than producing misleading totals.

User-facing errors should be understandable and actionable.

## 13. Testing priorities

Tests should focus on business risk, not line-count coverage.

High priority:
- financial formulas;
- Decimal rounding behavior;
- capacity boundaries (`4` vs `5` passengers, etc.);
- hotel room count and night calculation;
- markup and target-margin formulas;
- currency normalization;
- recalculation after participant/date/rate changes;
- authentication protection;
- destructive date changes;
- persistence and reopening of trips.

For bug fixes, reproduce the bug with a test when practical, then fix it.

Do not claim a financial result is correct without executing the relevant tests or deterministic calculation.

## 14. Verification before completion

Before saying a task is complete, run the relevant checks available in the repository, such as:
- backend tests;
- frontend tests if present;
- linting;
- type checking;
- production frontend build;
- database migrations from a clean database when schema work changed;
- Docker/Compose startup when infrastructure changed.

If a check cannot be run, say exactly which one and why.

Do not report success based only on visual inspection when the change is objectively testable.

## 15. Definition of done

A change is done when:
- it fulfills the requested behavior;
- it does not knowingly break existing behavior;
- relevant business rules are covered by tests where practical;
- financial logic is deterministic and centralized;
- migrations exist for schema changes;
- auth/security rules remain enforced;
- the project builds or runs using the documented workflow;
- documentation is updated when setup or behavior changed;
- no secrets, debug leftovers, temporary mocks, or unexplained TODOs remain from the change.

## 16. Keep project context lean

This file contains durable rules only.

Do not duplicate the full business plan or current implementation prompt here. The current user request is authoritative for feature-specific requirements.

Priority order when instructions conflict:
1. the user's explicit current task;
2. project-specific technical requirements in the repository;
3. this `AGENTS.md`;
4. general conventions.

When the current task introduces a durable architectural rule that will matter across future work, update this file only if explicitly asked or if the repository workflow clearly expects it.

<!-- autopilot:start -->
## Текущее устройство репозитория — 11 ноября 2026

Travel Club — monorepo с тремя самостоятельными Next.js-приложениями: `apps/website` (публичный сайт, порт 3100), `apps/trip-constructor` (закрытый планировщик, порт 3101) и `apps/interviews` (внутренние исследования, порт 3102). Общий локальный gateway обслуживает origin на порту 3000: публичные URL идут в Website, `/admin/**` и `/home` — в Constructor, `/research/**` — в Interviews. Внутренние API, PostgreSQL, авторизация и миграции общие; `/api/leads/**` направляется в отдельный Website-only FastAPI процесс с изолированной PostgreSQL и собственными миграциями. Не смешивай доступы к базе заявок и внутренним данным.

У приложений отдельные зависимости, настройки, маршруты, ресурсы, компоненты и CSS. Website использует утверждённые централизованные Lato-токены; Constructor и Interviews сохраняют свои стили. Не импортируй между приложениями UI, шрифты, токены или глобальный CSS. Текущая карта границ и URL находится в `docs/architecture/REPOSITORY_ARCHITECTURE.md`; исходная таблица до миграции — `docs/architecture/REPOSITORY_INVENTORY.md` и является исторической.

В Constructor обзорная статическая карта редактируется в блоке «Карты путешествия» компонента `apps/trip-constructor/src/components/trips/travel-maps.tsx`; backend маршруты находятся в `backend/app/static_map_routes.py`. Выбери и подтверди точки, расставь их по порядку и создай карту; карта дня и редактирование переездов находятся в `apps/trip-constructor/src/components/trips/workspace/map-view.tsx` и `map-transfer-panel.tsx`. `GEOAPIFY_ROUTING_API_KEY` необязателен: он используется только для серверного расчёта маршрутов, а при пустом значении используется `GEOAPIFY_API_KEY`.

Клиентская редакция конструктора находится в `apps/trip-constructor/src/components/trips/workspace/client-view.tsx`: она показывает Website-шаблон `/trip/preview/:id?editor=1` во фрейме и связывает поля и координаты через origin-проверенный `postMessage`. Website сохраняет собственную разметку и отдаёт авторизованный предпросмотр; Constructor держит изменяемый клиентский черновик отдельно от сохранённой версии, а сохранение и публикация остаются отдельными действиями. Для Website origin используй `NEXT_PUBLIC_WEBSITE_URL`, если задан; без настройки Constructor на localhost:3101 направляет Website-запросы через gateway localhost:3000. При разных origin редактор остаётся доступен в локальном режиме без встроенного Website-фрейма.

### Запуск и общие проверки (PowerShell)

Первый локальный запуск:

```powershell
python scripts/init_env.py
docker compose config --quiet
docker compose up -d --build --wait
docker compose exec backend python -m app.bootstrap
```

Bootstrap запускается один раз для создания администратора. Compose backend при запуске применяет миграции. Не удаляй том PostgreSQL: `docker compose down -v` удаляет локальные данные.

Для заявок Website после `python scripts/init_env.py` используй `docker compose --profile website-leads up -d --build --wait`; операции, настройки Telegram и ограничения публичного запуска описаны в `docs/website/LEADS_SYSTEM.md`. Продукты и доступность задаёт `shared/website-products.json`; не удаляй исторические ID, отключай их через `available: false`.

Каждое приложение запускается независимо после установки его lockfile: `npm.cmd ci --prefix apps/website`, затем `npm.cmd run dev:website`; аналогично `apps/trip-constructor` / `dev:constructor` и `apps/interviews` / `dev:interviews`. Общий origin локально обслуживает `npm.cmd run dev:gateway`; backend нужен Constructor и Interviews для существующих сценариев.

Root-проверки: `npm.cmd run lint:all`, `npm.cmd run typecheck:all`, `npm.cmd run test:all`, `npm.cmd run build:all`. Backend: `docker compose exec -T backend pytest -q` и `docker compose exec -T backend ruff check .`. Перечень маршрутов, API, переменных окружения, приложения и портов описан в корневом `README.md` и архитектурном документе. Не открывай и не выводи `.env`; в документации и сообщениях называй только имена переменных.

### Browser E2E и данные

Website E2E находятся в `apps/website/e2e`. Browser E2E Constructor и Interviews создают синтетические данные и запускаются только против отдельной disposable PostgreSQL в отдельном Compose-проекте с именем, содержащим `test`, `e2e` или `check`. Укажи `PLAYWRIGHT_BASE_URL` с origin вида `http://127.0.0.1:3300` и явное имя backend-контейнера (`PLAYWRIGHT_BACKEND_CONTAINER` у Constructor, `PLAYWRIGHT_TEST_BACKEND_CONTAINER` у Interviews). Global setup проверяет IPv4 loopback и порт gateway, Compose service/project labels, запущенные backend/gateway/PostgreSQL, принадлежность фактического DB connection к выбранному PostgreSQL по `inet_server_addr()`, а также project-owned volume `${project}_postgres_data`; недоступная проверка останавливает E2E до сценариев. Отдельного E2E Compose manifest пока нет — сначала подними безопасный изолированный тестовый контур. Никогда не используй обычную developer или preview базу.

### Архив

`archive/legacy-test-pages-01-19` — локальный аннотированный tag до удаления legacy frontend. В целевом commit есть внутренние CustDev материалы: не отправляй этот тег на GitHub и не публикуй Release. Публичное описание не делает commit безопасным. Список экспериментов и адресное восстановление из тега описаны в `docs/archive/LEGACY_TEST_PAGES.md`; статус публикации — `docs/archive/LEGACY_RELEASE.md`. В рабочей архитектуре старого root `frontend/` нет; локальные ignored/untracked файлы не удалять и не включать в коммиты без отдельной проверки.

### Документы разработки

- `docs/design-system.md` — владельцы визуальных систем и правила изоляции.
- `docs/trip-builder.md` — работа конструктора и проверки.
- `docs/deployment-preview.md` — подготовка preview; это инструкция, не доказательство deploy.
- `docs/architecture/REPOSITORY_ARCHITECTURE.md` — актуальные границы и связи.
<!-- autopilot:end -->
