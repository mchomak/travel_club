# Trip builder

The private Trip Constructor is an independent Next.js app at `apps/trip-constructor/`. It stores each trip as one aggregate through the authenticated FastAPI API and shared PostgreSQL database. This app owns `/home`, `/admin/**`, its route components, design tokens, and styles.

## Starting and resuming a trip

Create a trip at `/admin/trips/new` with its title, dates, participant count, and base currency. The basic form can expand **Дополнительные параметры** for its client title, pricing mode, and notes. After saving, it opens stage 2 at `/admin/trips/{id}/builder?step=2`.

The six stages are:

1. Main trip settings
2. Long-haul travel
3. Hotels
4. Day-by-day program
5. Expenses and cost
6. Review

The `step` query parameter is an integer from 1 to 6; a missing or invalid value opens stage 2. Stage 4 also stores the selected day ID as `day`. For example, `/admin/trips/{id}/builder?step=4&day={day-id}` opens that day directly. Reloading or opening this URL restores its stage and day. The full editor's **Пошаговый конструктор** action targets stage 4. Stage and day switches keep the same draft session and update the URL. Leaving for the full editor or client preview waits for the pending save acknowledgement.

## Flights and local time

Scheduled transport can store the nullable pair `departure_utc_offset_minutes` and `arrival_utc_offset_minutes`. Enter both integer offsets, each in the range −840 through +840, or leave both empty. The API rejects partial pairs, invalid ranges, offsets on unsupported item types, and schedules whose resulting UTC duration is not positive.

The calendar keeps the entered local dates and clock times. Elapsed time is calculated as `arrival local datetime − arrival offset − (departure local datetime − departure offset)`. This supports an earlier arrival clock time, overnight travel, and date-line crossings when the elapsed UTC interval is valid. Offsets are manual event values; there is no IANA time-zone database, city-based zone lookup, or automatic daylight-saving adjustment. Confirm each offset for the event's departure or arrival date.

The columns are nullable, so existing items keep their prior local schedule and legacy overnight inference. The additive Alembic migration is `e82b73ac51d9`; it leaves old offset values null. Editing an old item does not assign a guessed time zone.

## Excursion program

The excursion editor uses the shared event shell, cost, links, notes, schedule, and map controls. Its meeting and ending points can be selected from existing trip places or linked through Google Maps. The program is a compact list of nested stages; opening a stage closes the previously open one. Stages remain part of the excursion and do not add a separate cost.

Stage times are optional local clock times stored to the minute; stages have no date of their own. For a single-day program the editor and Trip Validator can identify schedule inconsistencies, while gaps can represent planned free time. For overnight or multi-day excursions, clock times alone cannot reliably establish stage dates or order, so those comparisons are omitted. The program does not automatically overwrite the event's schedule.

## Saving, map, and pricing behavior

Authentication, trip reads/writes, optimistic versions, and PostgreSQL persistence remain real. The builder and full editor share the same trip and stable item/day UUIDs. An error or version conflict keeps the local draft available; a save is shown as complete only after the server acknowledges that revision.

The map derives route and stop displays from trip items and day boundaries. Automated browser tests stub map configuration, tiles, or route-provider responses only where a deterministic provider is needed; trip authentication, save requests, and database reads are not stubbed. Manual map points and linked places remain item/day data.

The backend remains authoritative for money and uses Decimal values. The trip base currency and per-item conversion rates are manually entered; no external FX feed is used. Day totals allocate multi-day and hotel costs without counting the same item twice in the trip total.

## Constructor v2 working document

The authenticated trip document includes the following route, work and client fields. The current Website itinerary uses its existing fields. The new client edition fields become inputs to the publication projector in stage 08.

| Field | PostgreSQL storage | Default | Current visibility | Duplicate behavior in stage 01 |
|---|---|---|---|---|
| Trip `internal_title` | `trips.internal_title` | Required | Admin only | Copy with ` — копия` suffix |
| Trip `client_title`, `client_note` | `trips` columns | `""` | Website title and introduction | Copy both values |
| Trip `internal_note`, day `internal_note`, item `internal_note` | Text column on the respective owner | `""` | Admin only | Copy with each owner |
| Trip `notes` with `id` and `text` | `trip_work_entries` of kind `notes` | `[]` | Admin only | Copy text and order with new UUIDs |
| Trip `tasks` with `id`, `text` and `done` | `trip_work_entries` of kind `tasks` | `[]` | Admin only | Copy text, state and order with new UUIDs |
| Trip `contacts` with `id`, `name`, `role` and `details` | `trip_work_entries` of kind `contacts` | `[]` | Admin only | Copy contact details and order with new UUIDs |
| Trip `client_intro_color`, `client_background` | Nullable `trips` columns | `null` | Admin only in stage 01 | Copy values |
| Trip `cover_photo_id`, day `photo_id` | ID column on the respective owner | `null` | Website cover and day photos | Reuse catalog IDs and copy owned uploads under new IDs |
| Day `country`, `city`, `place`, `title`, `client_note` | `trip_days` columns | `""` | Website day labels and notes | Copy text with the day |
| Day `client_title` | Nullable `trip_days.client_title` | `null` | Admin only in stage 01 | Copy with the day |
| Item `title`, `description`, `client_note` | `trip_items` columns | `title` required, other text `""` | Website event text | Copy with the event |
| Item `client_title`, `client_description`, `client_meeting_instructions` | Nullable `trip_items` columns | `null` | Admin only in stage 01 | Copy with the event |
| Item `client_icon`, `client_icon_color`, `client_text_color` | Nullable `trip_items` columns | `null` | Admin only in stage 01 | Copy with the event |
| Item `stages` | `trip_items.stages` JSONB | `[]` | Website program through its stage projection | Copy the ordered program with the event |
| Day `map_start`, `map_end`, `map_leg_modes` and item `map_place`, `map_end_place`, `map_url`, `auto_transfer` | `trip_days` and `trip_items` columns | `map_leg_modes` is `[]`, others `null` | Admin map editing and approved Website places and routes | Copy and remap item UUIDs in route keys. Static map selections and generated images belong to the source trip |

Work entry UUIDs are stable within a trip. The API uses array order and the database stores each position. Adding an entry requires a UUID and the fields shown above. Limits are 60 notes of 8,000 characters, 60 tasks of 300 characters and 40 contacts with a 120-character name and role and 300-character details. Note and task text and contact names must contain text. The task's `done` value is a boolean. Use `[]` to clear a list explicitly. Stage 07 introduces separate options for copying tasks and contacts.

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
