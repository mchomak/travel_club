# Изолированные проверки конструктора v2

[Тестовый Compose](../../infra/e2e/constructor.compose.yaml) запускает PostgreSQL, backend, Constructor, Website и gateway в отдельном проекте. Единственный опубликованный порт — `127.0.0.1:3300` для gateway. Остальные сервисы находятся во внутренней сети. Контур использует синтетические параметры подключения и том `<project>_postgres_data` для поездок и загруженных фотографий из `trip_uploaded_photos`. Сервисы заявок и уведомлений отсутствуют, форма заявок и аналитика отключены.

## Подготовка и запуск

Выполняйте команды из корня репозитория в одной сессии PowerShell с локальным Docker Desktop и Linux-контейнерами. Явный `--env-file .env.example` задаёт файл интерполяции Compose. Значения подключения определены в отдельном manifest.

```powershell
$project = 'travel_constructor_e2e_01_' + [guid]::NewGuid().ToString('N')
$volume = "${project}_postgres_data"
$dc = @('--env-file', '.env.example', '-p', $project, '-f', 'infra/e2e/constructor.compose.yaml')
$origin = 'http://127.0.0.1:3300'

docker compose @dc config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Invalid Constructor test Compose config.' }
$containers = @(docker ps --all --quiet --filter "label=com.docker.compose.project=$project")
if ($LASTEXITCODE -ne 0 -or $containers.Count) { throw 'Test project containers already exist or could not be checked.' }
$volumes = @(docker volume ls --quiet)
if ($LASTEXITCODE -ne 0 -or $volume -in $volumes) { throw 'Test database volume already exists or could not be checked.' }
$networks = @(docker network ls --format '{{.Name}}')
if ($LASTEXITCODE -ne 0 -or "${project}_default" -in $networks -or "${project}_ingress" -in $networks) {
    throw 'Test project networks already exist or could not be checked.'
}
if (Get-NetTCPConnection -LocalPort 3300 -State Listen -ErrorAction SilentlyContinue) {
    throw 'Port 3300 is occupied. Keep its owner running and resolve the conflict before starting this contour.'
}

docker compose @dc up -d --build --wait
if ($LASTEXITCODE -ne 0) { throw 'Constructor test contour did not start.' }
docker compose @dc ps
```

Если Docker сообщает `all predefined address pools have been fully subnetted`, задайте две свободные частные IPv4-подсети через [дополнительный manifest](../../infra/e2e/constructor.ipam.yaml). Если предыдущая попытка успела создать часть контура, сначала выполните адресную очистку этого проекта. Сравните CIDR с IPAM всех существующих сетей Docker и маршрутами Windows, включая маршруты VPN и исключая маршрут по умолчанию. Выберите два диапазона без пересечений друг с другом и с используемыми подсетями. Docker повторно проверит пересечение со своими сетями при создании. Пример диапазонов ниже замените при конфликте.

```powershell
$networkIds = @(docker network ls --quiet)
if ($LASTEXITCODE -ne 0 -or !$networkIds.Count) { throw 'Could not list Docker networks.' }
docker network inspect --format '{{.Name}} {{json .IPAM.Config}}' @networkIds
if ($LASTEXITCODE -ne 0) { throw 'Could not verify Docker IPAM.' }
route print -4

$env:CONSTRUCTOR_E2E_INTERNAL_SUBNET = '10.234.181.0/24'
$env:CONSTRUCTOR_E2E_INGRESS_SUBNET = '10.235.181.0/24'
$dc += @('-f', 'infra/e2e/constructor.ipam.yaml')
docker compose @dc config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Invalid Constructor test Compose IPAM.' }
docker compose @dc up -d --build --wait
if ($LASTEXITCODE -ne 0) { throw 'Constructor test contour did not start.' }
```

Используйте тот же `$dc` для последующих команд и очистки.

Повторная сборка после правок выполняется тем же `docker compose @dc up -d --build --wait`. Для проверки с пустой БД повторите подготовку с новым именем проекта после очистки предыдущего. Backend применяет миграции при запуске. Проверьте `docker compose @dc exec -T backend alembic heads` и `docker compose @dc exec -T backend alembic current`. Обе команды должны показать одну и ту же единственную ожидаемую ревизию.

## Проверка backend и браузера

```powershell
$ids = @{}
foreach ($service in 'postgres', 'backend', 'gateway') {
    $id = docker compose @dc ps --quiet $service
    if ($LASTEXITCODE -ne 0 -or @($id).Count -ne 1 -or !$id) { throw "Missing test service $service." }
    $labels = docker inspect --format '{{json .Config.Labels}}' $id | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or $labels.'com.docker.compose.project' -cne $project -or
        $labels.'com.docker.compose.service' -cne $service) { throw "Unexpected test service $service." }
    $ids[$service] = $id
}
$volumeLabels = docker volume inspect --format '{{json .Labels}}' $volume | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $volumeLabels.'com.docker.compose.project' -cne $project -or
    $volumeLabels.'com.docker.compose.volume' -cne 'postgres_data') { throw 'Unexpected test database volume.' }
$binding = docker compose @dc port gateway 3000
if ($LASTEXITCODE -ne 0 -or $binding -cne '127.0.0.1:3300') { throw 'Unexpected test gateway port.' }

docker compose @dc exec -T backend ruff check .
$backendTests = @(
    'tests/test_trips.py'
    'tests/test_trip_exchange.py'
    'tests/test_public_trips.py'
    'tests/test_trip_v2_fields.py'
    'tests/test_trip_soft_import.py'
    'tests/test_trip_concurrency.py'
    'tests/test_static_maps.py'
)
docker compose @dc exec -T -e ALLOWED_ORIGIN=http://localhost:3000 backend pytest -q @backendTests

$env:PLAYWRIGHT_BASE_URL = $origin
$backendName = docker inspect --format '{{.Name}}' ($ids['backend'])
if ($LASTEXITCODE -ne 0 -or !$backendName) { throw 'Missing verified test backend container.' }
$env:PLAYWRIGHT_BACKEND_CONTAINER = $backendName.TrimStart('/')
$artifacts = (New-Item -ItemType Directory -Path (Join-Path ([System.IO.Path]::GetTempPath()) $project) -ErrorAction Stop).FullName
npm.cmd --prefix apps/trip-constructor run test:e2e -- e2e/constructor.spec.ts --grep 'multi-day cost remains single' --workers=1 --output $artifacts
```

Для браузерного запуска нужны зависимости Constructor из его lockfile и Chromium Playwright. Сценарий создаёт синтетическую поездку через штатный API, открывает её в браузере, перечитывает после перезагрузки и проверяет перерасчёт. Штатный global setup сверяет origin, labels, фактический адрес сервера PostgreSQL, точку монтирования тома и отсутствие других потребителей тома до создания фикстур. При ошибке guard исправьте контур перед повтором.

Переопределение `ALLOWED_ORIGIN` применяется только к процессу pytest для его существующих фикстур. Backend монтирует каталог с историческим JSON-примером для `test_trip_soft_import.py` в режиме только чтения.

## Миграция с предыдущей схемы

В том же одноразовом контейнере создаётся отдельная тестовая БД `travel_constructor_upgrade`. Для этапа 01 предыдущая ревизия — `f31a6c72bd04`. Для следующего изменения схемы используйте `down_revision` проверяемой миграции и данные, существовавшие в этой схеме.

```powershell
docker compose @dc exec -T postgres createdb -U travel_constructor_test travel_constructor_upgrade
if ($LASTEXITCODE -ne 0) { throw 'Could not create separate upgrade database.' }
docker compose @dc run --rm --no-deps -T -e POSTGRES_DB=travel_constructor_upgrade backend alembic upgrade f31a6c72bd04
if ($LASTEXITCODE -ne 0) { throw 'Could not apply the previous schema.' }

@'
BEGIN;
INSERT INTO users (id, login, password_hash)
VALUES ('00000000-0000-4000-8000-000000000001', 'migration-test-user', 'unused-fixture');
INSERT INTO trips (id, internal_title, client_title, start_date, end_date, participants,
                   base_currency, internal_note, client_note, status, pricing_mode, pricing_percent,
                   created_by, version, cost_total, client_price, profit)
VALUES ('00000000-0000-4000-8000-000000000002', 'Legacy migration fixture', '',
        '2030-01-01', '2030-01-01', 1, 'RUB', '', '', 'draft', 'markup', 0,
        '00000000-0000-4000-8000-000000000001', 1, 42, 42, 0);
INSERT INTO trip_days (id, trip_id, date, country, city, place, title, internal_note, client_note)
VALUES ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002',
        '2030-01-01', 'Test country', 'Test city', '', 'Legacy day', 'Day staff note', 'Day client note');
INSERT INTO trip_items (id, trip_id, day_id, position, type, calculation_mode, title, description,
                        location, internal_note, client_note, included, currency, unit_price,
                        quantity, duration_days, original_amount, rate_used, normalized_amount)
VALUES ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000002',
        '00000000-0000-4000-8000-000000000003', 0, 'activity', 'fixed', 'Legacy event',
        'Legacy description', '', 'Event staff note', 'Event client note', true, 'RUB', 42, 1, 1, 42, 1, 42);
COMMIT;
'@ | docker compose @dc exec -T postgres psql -X -v ON_ERROR_STOP=1 -U travel_constructor_test -d travel_constructor_upgrade
if ($LASTEXITCODE -ne 0) { throw 'Could not seed the previous schema.' }

docker compose @dc run --rm --no-deps -T -e POSTGRES_DB=travel_constructor_upgrade backend alembic upgrade head
if ($LASTEXITCODE -ne 0) { throw 'Upgrade from the previous schema failed.' }
docker compose @dc run --rm --no-deps -T -e POSTGRES_DB=travel_constructor_upgrade backend alembic current
if ($LASTEXITCODE -ne 0) { throw 'Could not verify the upgraded revision.' }
$upgradeCheck = @'
SELECT count(*)
FROM trips AS t
JOIN trip_days AS d ON d.trip_id = t.id
JOIN trip_items AS i ON i.trip_id = t.id AND i.day_id = d.id
WHERE t.id = '00000000-0000-4000-8000-000000000002'
  AND d.id = '00000000-0000-4000-8000-000000000003'
  AND i.id = '00000000-0000-4000-8000-000000000004'
  AND t.internal_title = 'Legacy migration fixture' AND t.cost_total = 42
  AND d.title = 'Legacy day' AND d.internal_note = 'Day staff note' AND d.client_note = 'Day client note'
  AND i.title = 'Legacy event' AND i.description = 'Legacy description' AND i.normalized_amount = 42
  AND i.internal_note = 'Event staff note' AND i.client_note = 'Event client note'
  AND t.client_intro_color IS NULL AND t.client_background IS NULL AND d.client_title IS NULL
  AND i.client_title IS NULL AND i.client_description IS NULL AND i.client_meeting_instructions IS NULL
  AND i.client_icon IS NULL AND i.client_icon_color IS NULL AND i.client_text_color IS NULL
  AND NOT EXISTS (SELECT 1 FROM trip_work_entries WHERE trip_id = t.id);
'@ | docker compose @dc exec -T postgres psql -X -At -v ON_ERROR_STOP=1 -U travel_constructor_test -d travel_constructor_upgrade
if ($LASTEXITCODE -ne 0 -or $upgradeCheck -cne '1') { throw 'Legacy trip fields or client edition defaults did not survive upgrade.' }
```

## Адресная очистка

В той же сессии сначала подтвердите labels и фактическое использование тома. При частичном запуске, когда PostgreSQL-контейнер ещё отсутствует, том должен иметь те же labels и не иметь потребителей. Удаление выполняется по точному имени тома без `-v` или `prune`.

```powershell
if ($project -cnotmatch '^travel_constructor_e2e_01_[a-f0-9]{32}$' -or $volume -cne "${project}_postgres_data") {
    throw 'Expected the fresh test project from this PowerShell session.'
}
$volumes = @(docker volume ls --quiet)
if ($LASTEXITCODE -ne 0) { throw 'Could not check Docker volumes.' }
$hasVolume = $volume -cin $volumes
if ($hasVolume) {
    $labels = docker volume inspect --format '{{json .Labels}}' $volume | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or $labels.'com.docker.compose.project' -cne $project -or
        $labels.'com.docker.compose.volume' -cne 'postgres_data') { throw 'Test volume ownership is unverified.' }

    $postgres = @(docker compose @dc ps --all --quiet postgres)
    if ($LASTEXITCODE -ne 0 -or $postgres.Count -gt 1) { throw 'Expected at most one test PostgreSQL container.' }
    $postgresId = $null
    if ($postgres.Count -eq 1) {
        $labels = docker inspect --format '{{json .Config.Labels}}' $postgres[0] | ConvertFrom-Json
        if ($LASTEXITCODE -ne 0 -or $labels.'com.docker.compose.project' -cne $project -or
            $labels.'com.docker.compose.service' -cne 'postgres') { throw 'Test PostgreSQL ownership is unverified.' }
        $mounts = docker inspect --format '{{json .Mounts}}' $postgres[0] | ConvertFrom-Json
        if ($LASTEXITCODE -ne 0 -or @($mounts | Where-Object {
            $_.Destination -ceq '/var/lib/postgresql' -and $_.Type -ceq 'volume' -and $_.Name -ceq $volume
        }).Count -ne 1) { throw 'Test PostgreSQL volume mount is unverified.' }
        $postgresId = docker inspect --format '{{.Id}}' $postgres[0]
        if ($LASTEXITCODE -ne 0 -or !$postgresId) { throw 'Test PostgreSQL ID is unverified.' }
    }
    $consumers = @(docker ps --all --no-trunc --quiet --filter "volume=$volume")
    if ($LASTEXITCODE -ne 0 -or @($consumers | Where-Object { $_ -cne $postgresId }).Count) {
        throw 'The volume has an unverified consumer.'
    }
}

docker compose @dc down
if ($LASTEXITCODE -ne 0) { throw 'Could not stop the test contour.' }
if ($hasVolume) {
    docker volume rm $volume
    if ($LASTEXITCODE -ne 0) { throw 'Could not remove the verified test volume.' }
}

if ($artifacts -and (Test-Path -LiteralPath $artifacts)) {
    $resolved = Get-Item -LiteralPath $artifacts -ErrorAction Stop
    $expected = [System.IO.Path]::GetFullPath((Join-Path ([System.IO.Path]::GetTempPath()) $project))
    if ($resolved.FullName -cne $expected -or !$resolved.PSIsContainer -or
        ($resolved.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) { throw 'Unexpected artifacts path.' }
    Remove-Item -LiteralPath $resolved.FullName -Recurse -ErrorAction Stop
}
Remove-Item Env:PLAYWRIGHT_BASE_URL, Env:PLAYWRIGHT_BACKEND_CONTAINER -ErrorAction SilentlyContinue
Remove-Item Env:CONSTRUCTOR_E2E_INTERNAL_SUBNET, Env:CONSTRUCTOR_E2E_INGRESS_SUBNET -ErrorAction SilentlyContinue
```
