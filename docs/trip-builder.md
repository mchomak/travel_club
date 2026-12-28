# Trip builder

The private Trip Constructor is an independent Next.js app at `apps/trip-constructor/`. It stores each trip as one aggregate through the authenticated FastAPI API and shared PostgreSQL database. This app owns `/home`, `/admin/**`, its route components, design tokens, and styles.

## Installing on iPad

Open the shared origin in Safari, sign in, and open `/admin/trips`. In the Share menu choose **Add to Home Screen** and then **Add**. The resulting icon opens the Constructor in its own window, starting at the trip list. Installation does not grant access: the normal admin sign-in and server authorization still apply.

The app does not cache private pages or API responses in a service worker. After closing the app, an internet connection is needed to start it and sign in. Local drafts can be recovered after signing in on the same browser and device, subject to browser storage availability. Safari may isolate storage between the browser and installed apps or between separate installations; do not assume they share drafts. Installation and physical-device behavior should be checked on the actual iPad.

## Starting and resuming a trip

Create a trip at `/admin/trips/new` with its title, dates, participant count, and base currency. The basic form can expand **Дополнительные параметры** for its client title, pricing mode, and notes. Saving opens the v2 calendar. The existing step-by-step builder is still available at `/admin/trips/{id}/builder?step=2`.

The six stages are:

1. Main trip settings
2. Long-haul travel
3. Hotels
4. Day-by-day program
5. Expenses and cost
6. Review

The `step` query parameter is an integer from 1 to 6. A missing or invalid value opens stage 2. Stage 4 also stores the selected day ID as `day`. For example, `/admin/trips/{id}/builder?step=4&day={day-id}` opens that day directly. Reloading or opening this URL restores its stage and day. The full editor's **Пошаговый конструктор** action targets stage 4.

Switching days, steps or views between the builder and full editor keeps the same draft session and updates the URL without waiting for a server save. Apply or cancel an open form or unfinished map selection first. Client preview reads the saved server version, so opening preview from the editor waits for synchronization.

The v2 client editor shares that draft session and edits client-facing text, presentation and photos independently of working descriptions. The embedded Website preview and its separate tab show the confirmed server revision; viewport controls do not change the trip. Publishing or updating a link is explicit, and the existing public link continues to show its saved snapshot until an update. Browser printing remains available without a dedicated print or PDF action.

## Calendar and day in v2

Open an existing trip with `?workspace=v2`. The calendar shows one day, three days, a week or the whole trip. Use **Перейти к дате** to move to a date. On touch screens, scroll with a normal swipe and hold an event before dragging it. Use the event form to change complex travel schedules and check time-zone offsets.

**День** shows events, stays, start and end points and relevant warnings. Overlapping events remain editable. A gap between events is a suggestion until **Добавить свободное время** is selected and the event form is applied.

**Даты поездки** has two actions. **Изменить диапазон** keeps calendar dates and lists the days and events affected before applying a reduction. **Перенести программу** shifts the whole itinerary by the same number of calendar days, with its IDs, local times and number of nights preserved. Review time-zone offsets and calculated routes after a move. Use **Отменить изменение** in the workspace to undo an applied move.

## Local drafts and recovery

In an already open, signed-in editor, you can edit the itinerary and see a local estimate during a network outage. Creating trips, loading new maps or photos, sharing a link and reopening the app after closing it require connectivity. Sign back in with the same account on the same browser and device to recover locally recorded changes.

- **На устройстве** confirms a local write. **На сервере** shows the confirmed PostgreSQL version. **Сохранить** requests synchronization immediately. If local storage fails, keep the page open and use **Повторить запись и синхронизацию**. Closing the page may lose changes that neither layer has accepted.
- A form remains separate until applied. Use **Восстановить форму** to resume it or **Удалить форму** to discard only that form. Undo and redo operate on applied edits within the session, with up to 50 undo steps. Undoing a previously saved change creates a new edit.
- **На этом устройстве** on the trip list shows the last ten opened trips plus pinned trips. **Показать все черновики** includes older entries. Logging out stops the queue and leaves local drafts available after authentication. Clearing one trip or all your local drafts requires confirmation and loses pending changes and forms across tabs. Server copies remain. Synchronize pending work before copying, exporting, archiving or deleting a trip.

IndexedDB `constructor-drafts` schema 1 stores a confirmed base, editable document, local revision, pending operation and forms by UUID. Keys include origin, environment, user UUID, trip UUID and a tab branch. Tabs use Web Locks when available and the server always checks versions. The app retains older drafts without a time limit. Clearing browser data can remove them. Photo files, cookies and public link tokens stay outside the draft store.

## Synchronization and server history

The editor saves after a 1.4-second pause or about six seconds of continuous input. It sends one whole `TripUpdate` at a time and applies newer edits to the acknowledged document. Network and server failures trigger retries after 2, 5 and 10 seconds. The browser events `online`, `focus` and `pageshow` or a manual save can resume synchronization. Authentication or access failures stop sending. Fix a validation error before trying again.

For a version conflict, the session compares the confirmed base, local edits and current server document by UUID. It keeps compatible changes. Use **Разрешить конфликт** to compare the remaining alternatives and choose which to keep. Closing the dialog keeps unresolved edits locally. The server revalidates the result and requires confirmation before removing populated days.

The authenticated API uses `/api/trips/{id}` as its base. A request carrying `X-Trip-Account` receives HTTP 401 if the session cookie now belongs to another account.

- `PUT /api/trips/{id}?operation_id={uuid}` records the normalized editable document with the accepted version in the same transaction. After an uncertain response, the session reads the trip and checks `GET /operations/{uuid}` before retrying. Receipts are private to the trip and editor. An identical retry of the current save returns the same document. A later version returns HTTP 409, with the original receipt still available.
- `GET /history` lists versions newest first for authenticated admins. **История версий** restores a selected version after confirmation through `POST /history/{revisionId}/restore` with `expected_version` and, when required, `confirm_date_removal`. This creates a new version and recalculates costs. Restore the previous version to undo it. Rights and links are unchanged. Current public links still show live saved trip data, so restoring a trip can change what a link displays.
- Export, reimport, copying, link changes and deletion check the requested `expected_version` under the trip lock. Existing reimport apply and restore requests send it in the body. Other actions accept a query parameter for compatibility with older clients.

Internal Alembic migration `b92d84fd350e` follows `a84d72fc419e` and adds `trip_revisions`. Reimport exports and backups keep their separate snapshot types. The first edit of a pre-migration trip captures its previous state, with unknown author for versions above 1. History stores editable fields and photo IDs. Uploaded photos remain attached to the trip even after removal from a day. No timed cleanup runs. Deleting the trip also deletes its history and uploads.

## Review, exchange and duplication

The review combines local findings with the server check for the confirmed trip version. It distinguishes findings awaiting review, deferred findings, consciously ignored warnings or recommendations with a reason, and findings resolved after a subsequent standard server check. A recurring finding reopens. Administrators share these states in PostgreSQL; changing a review status does not increment the trip version. Synchronize applied local edits before changing shared review status or exporting. An offline or stale server check does not establish publication readiness; late responses must be discarded when the document or review request changes.

`GET /api/trips/{id}/validation` returns the checked version, `checked_at`, issues, `fixed_issues`, and `ready_for_publication`. `POST /validation/defer` takes `issue_id` and `version`; `DELETE /validation/defer/{issue_id}?version=...` restores it. The separate `/validation/ignore` actions require a reason to ignore a warning or recommendation. Review state survives normal aggregate saves. Migration `c4176d90ae21` stores finding lifecycle state.

For stage 08, `publication_readiness(db, trip)` is the shared server gate. Its caller must lock the current trip row before calling it. It returns `ready`, structured `blockers`, `issues` and `version`; it rechecks the saved document and unapplied import data. Errors and publication-affecting findings, including missing required schedule fields, block readiness regardless of deferred or ignored status. This function does not publish a snapshot. Existing public links still read live saved data until stage 08 replaces that path.

The internal JSON export is private: it contains itinerary, internal pricing, notes, tasks and contacts. Treat the downloaded file accordingly. The envelope is `{ "format": "travel-club-trip", "version": 2, "trip": {...}, "photos": {...} }`; owned uploaded cover and day photos are base64 values keyed by photo ID. Supported older version 1 files remain readable; `travel-club-trip-prototype` is unsupported. Authentication, public-link tokens, local queues, server history and published snapshots are excluded. Import reports unsupported or unapplied values for correction. Reimport uses an export snapshot for a three-way preview, version-checked selective application, backup and restore; omitted newer fields in older files are preserved.

Whole-trip duplication creates a draft with new trip, day, event, nested stage and work-entry IDs and remaps references. Owned photos are copied independently; catalog photo IDs are reused. Notes, rates, costs and client presentation are copied. Tasks and contacts are separate opt-in options; copied tasks are incomplete. The copy has no public link or review history. Synchronize before duplicating so the copy reflects the intended confirmed version.

## Flights and local time

Scheduled transport can store the nullable pair `departure_utc_offset_minutes` and `arrival_utc_offset_minutes`. Enter both integer offsets, each in the range −840 through +840, or leave both empty. The API rejects partial pairs, invalid ranges, offsets on unsupported item types, and schedules whose resulting UTC duration is not positive.

The calendar keeps the entered local dates and clock times. Elapsed time is calculated as `arrival local datetime − arrival offset − (departure local datetime − departure offset)`. This supports an earlier arrival clock time, overnight travel, and date-line crossings when the elapsed UTC interval is valid. Offsets are manual event values; there is no IANA time-zone database, city-based zone lookup, or automatic daylight-saving adjustment. Confirm each offset for the event's departure or arrival date.

The columns are nullable, so existing items keep their prior local schedule and legacy overnight inference. The additive Alembic migration is `e82b73ac51d9`; it leaves old offset values null. Editing an old item does not assign a guessed time zone.

## Excursion program

The excursion editor uses the shared event shell, cost, links, notes, schedule, and map controls. Its meeting and ending points can be selected from existing trip places or linked through Google Maps. The program is a compact list of nested stages; opening a stage closes the previously open one. Stages remain part of the excursion and do not add a separate cost.

Stage times are optional local clock times stored to the minute; stages have no date of their own. For a single-day program the editor and Trip Validator can identify schedule inconsistencies, while gaps can represent planned free time. For overnight or multi-day excursions, clock times alone cannot reliably establish stage dates or order, so those comparisons are omitted. The program does not automatically overwrite the event's schedule.

## Map and pricing behavior

The map derives route and stop displays from trip items and day boundaries. Automated browser tests stub map configuration, tiles, or route-provider responses only where a deterministic provider is needed; trip authentication, save requests, and database reads are not stubbed. Manual map points and linked places remain item/day data.

The backend remains authoritative for money and uses Decimal values. The trip base currency and per-item conversion rates are manually entered; no external FX feed is used. Day totals allocate multi-day and hotel costs without counting the same item twice in the trip total.

## Constructor v2 working document

The authenticated trip document includes the following route, work and client fields. The current Website itinerary uses its existing fields. The new client edition fields become inputs to the publication projector in stage 08.

| Field | PostgreSQL storage | Default | Current visibility | Duplicate behavior |
|---|---|---|---|---|
| Trip `internal_title` | `trips.internal_title` | Required | Admin only | Copy with ` — копия` suffix |
| Trip `client_title`, `client_note` | `trips` columns | `""` | Website title and introduction | Copy both values |
| Trip `internal_note`, day `internal_note`, item `internal_note` | Text column on the respective owner | `""` | Admin only | Copy with each owner |
| Trip `notes` with `id` and `text` | `trip_work_entries` of kind `notes` | `[]` | Admin only | Copy text and order with new UUIDs |
| Trip `tasks` with `id`, `text` and `done` | `trip_work_entries` of kind `tasks` | `[]` | Admin only | Optional; copy as incomplete with new UUIDs |
| Trip `contacts` with `id`, `name`, `role` and `details` | `trip_work_entries` of kind `contacts` | `[]` | Admin only | Optional; copy contact details and order with new UUIDs |
| Trip `client_intro_color`, `client_background` | Nullable `trips` columns | `null` | Admin only in stage 01 | Copy values |
| Trip `cover_photo_id`, day `photo_id` | ID column on the respective owner | `null` | Website cover and day photos | Reuse catalog IDs and copy owned uploads under new IDs |
| Day `country`, `city`, `place`, `title`, `client_note` | `trip_days` columns | `""` | Website day labels and notes | Copy text with the day |
| Day `client_title` | Nullable `trip_days.client_title` | `null` | Admin only in stage 01 | Copy with the day |
| Item `title`, `description`, `client_note` | `trip_items` columns | `title` required, other text `""` | Website event text | Copy with the event |
| Item `client_title`, `client_description`, `client_meeting_instructions` | Nullable `trip_items` columns | `null` | Admin only in stage 01 | Copy with the event |
| Item `client_icon`, `client_icon_color`, `client_text_color` | Nullable `trip_items` columns | `null` | Admin only in stage 01 | Copy with the event |
| Item `stages` | `trip_items.stages` JSONB | `[]` | Website program through its stage projection | Copy the ordered program with the event |
| Day `map_start`, `map_end`, `map_leg_modes` and item `map_place`, `map_end_place`, `map_url`, `auto_transfer` | `trip_days` and `trip_items` columns | `map_leg_modes` is `[]`, others `null` | Admin map editing and approved Website places and routes | Copy and remap item UUIDs in route keys. Static map selections and generated images belong to the source trip |

Work entry UUIDs are stable within a trip. The API uses array order and the database stores each position. Adding an entry requires a UUID and the fields shown above. Limits are 60 notes of 8,000 characters, 60 tasks of 300 characters and 40 contacts with a 120-character name and role and 300-character details. Note and task text and contact names must contain text. The task's `done` value is a boolean. Use `[]` to clear a list explicitly. Tasks and contacts are excluded by default and can be selected separately when duplicating.

The full editor derives its destination from the route in date order. It reads recorded day boundaries and event stops in the order they occur. The day's place and city are included before scheduled stops when they add a location to the route. A country-only day uses its country if it has no other stops. Consecutive repeats are collapsed, and the destination is omitted when no location data is available.

On `PUT`, an omitted new field keeps its saved value. Days and events are matched by UUID. A day submitted without an ID uses the saved UUID for that date if the date already belongs to the trip. For client text overrides, `null` means inherit from an allowed source and a supplied string replaces it. A day inherits `day.title`, with its route day number as fallback. An event inherits `item.title` or `item.description` for the corresponding field, with `Событие` as the title fallback if the source is blank. The meeting instruction has no inherited text. An explicit `""` hides the description or instruction. A supplied title must contain text and fit within 200 characters. Description and meeting instructions allow up to 10,000 characters of plain text. The Website uses its generic heading when the trip's `client_title` is blank. The legacy admin preview uses `Маршрут поездки` in that case. Internal titles, notes and contacts are excluded from client inheritance.

Nullable styling fields use Website defaults when unset. Color and background IDs are `navy`, `forest`, `clay`, `plum`, `sand` and `cream`. Icon IDs are `pin`, `bed`, `train`, `meal`, `museum`, `walk`, `sun` and `camera`. Photo fields accept existing catalog IDs or eligible owned uploads. The working `PUT` accepts palette and photo IDs plus plain text. Use the existing upload API for files.

## Local checks and browser E2E

From the repository root:

```powershell
npm.cmd run lint:constructor
npm.cmd run typecheck:constructor
npm.cmd run test:constructor
npm.cmd run build:constructor
```

E2E specs are under `apps/trip-constructor/e2e/` and create synthetic data. The browser guard requires a dedicated Compose project, a loopback gateway, and isolated PostgreSQL. Use the repository's disposable test environment and exact PowerShell commands. [Constructor v2 test environment](constructor-v2/testing.md)

The T04 run and its historical acceptance notes are in `.autopilot/2026-10-26-trip-wizard/acceptance-04.md`.
