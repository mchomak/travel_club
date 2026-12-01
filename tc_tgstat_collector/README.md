# Travel Club: TGStat API collector

Standalone Python 3.11+ command-line utility. It uses only the standard library and the official `https://api.tgstat.ru` API. Nothing needs installing. It does not change or run the Travel Club website, backend, or databases.

**No live pilot or API collection has run.** No API token or paid access was available during implementation. Unit tests use synthetic in-memory responses and temporary directories. `input/` contains the supplied channel registry, not TGStat results. `discover` is local registry discovery, not a check that TGStat knows a channel.

TGStat's agreement, clause 5.1.1, prohibits automated collection through its website. This utility contains no web scraper, browser automation, HTML parser, hidden endpoint, CAPTCHA bypass, or session-cookie import. Its only network origin is the official API; HTTP redirects are refused. The agreement is at <https://tgstat.ru/p/agreement>.

## Start in PowerShell

```powershell
Set-Location C:\Users\McHomak\Projects\travel_club\tc_tgstat_collector
py -3.11 -m venv .venv
.venv\Scripts\python.exe --version
.venv\Scripts\python.exe -m tc_tgstat --help
.venv\Scripts\python.exe -m tc_tgstat discover
.venv\Scripts\python.exe -m tc_tgstat collect --dry-run
.venv\Scripts\python.exe -m tc_tgstat validate
.venv\Scripts\python.exe -m unittest discover -s tests -v
```

The first command creates an isolated local Python environment; no third-party dependency install is needed. These commands do not contact TGStat, use credentials, or create collection data. `validate` reports `VALID_INPUT_ONLY` and `NOT_COLLECTED` when there is no matching saved run. It does not claim to have validated data that does not exist.

For optional settings, copy the example once:

```powershell
Copy-Item config.example.toml config.toml
```

Review `config.toml` before collection. Do not put a token in it. `requirements.txt` records that there are no third-party runtime dependencies; no install or lockfile is needed.

## Credentials and paid access

Only run the following after independently obtaining authorized official API access:

```powershell
.venv\Scripts\python.exe -m tc_tgstat login
```

`login` prompts with hidden input in an interactive terminal and writes only `.private/token.json`, covered by the local `.gitignore`. It does not check the token remotely. Do not pass tokens in arguments, paste them into config, publish `.private/`, or enable HTTP debug logging. POSIX permissions are restricted automatically; on Windows the directory inherits the current user's filesystem ACLs. Use a private user workspace. Tokens, cookies, authorization headers, HAR files, and browser storage are never included in collection reports. Returned JSON is redacted defensively if it echoes secret fields or the token.

Every new or resumed collection needing data first calls the documented, non-billable `GET /usage/stat`. A recognized paid statistics plan must be unexpired, have enough channel/request quota, and cover the requested historical depth. Free access is refused for these competitor channels. Missing, malformed, unrecognized, insufficient, or expired access returns `PAYWALL` before any data endpoint call or creation of the data directory. A missing local token returns `AUTH_REQUIRED` without a network call.

Observed plan limits on **2026-11-30**:

| Plan | Channels | Requests/month | Posts history | Mentions history | Dynamics history |
|---|---:|---:|---:|---:|---:|
| Free | 2 owned | 50 | 3 days | 3 days | Not suitable |
| S | 30 arbitrary | 6,000 | 60 days | 30 days | 10 days |
| M | 500 arbitrary | 100,000 | 180 days | 60 days | 100 days |

The desired October 30–November 28 history requires M-level retention for the default sections as of November 30. Active L is also recognized (365-day posts, 90-day mentions, 100-day dynamics). Active XL is accepted using the conservative M history bounds; the collector makes no unlimited-history claim. Retention is checked from **the current time to the requested start**, not merely by counting days in the requested interval. Buying access later may therefore no longer make the oldest dates available. The utility does not purchase or upgrade anything. Unknown plans are rejected rather than treated as unlimited.

Quota budgeting is deliberately conservative: each selected channel is treated as potentially new to the account, and each paginated section reserves all 21 possible requests. The usage response does not identify already tracked channels. A run may therefore be refused even if some channels were previously counted; narrow the selection or inspect official access rather than bypassing the check.

## Commands and filters

All commands accept `--company`, `--handle`, `--section`, `--start`, `--end`, `--resume`, `--run-id`, `--limit`, `--dry-run`, and `--config`. Repeat `--company`, `--handle`, or `--section` for multiple exact matches. `--limit` limits channels, not posts. Filters apply together. Only `CONTENT_CHANNEL` rows with `link_status=VERIFIED` are eligible; contacts and candidates needing confirmation stay excluded. `--run-id` selects a saved snapshot for report/validation or collection with `--resume`.

```powershell
.venv\Scripts\python.exe -m tc_tgstat discover --company C02
.venv\Scripts\python.exe -m tc_tgstat collect --handle camp20_30 --section posts --dry-run
.venv\Scripts\python.exe -m tc_tgstat collect --company C02 --start 2026-10-30 --end 2026-11-29
.venv\Scripts\python.exe -m tc_tgstat collect --company C02 --start 2026-10-30 --end 2026-11-29 --resume
.venv\Scripts\python.exe -m tc_tgstat report --company C02
.venv\Scripts\python.exe -m tc_tgstat report --company C02 --format csv
.venv\Scripts\python.exe -m tc_tgstat validate --company C02
```

The two non-dry `collect` examples above **make API requests** when credentials are present. `report` and `validate` are always local and select the latest matching snapshot unless `--run-id` is supplied. `report` prints a summary to stdout and can finish interrupted normalized exports inside that snapshot; it never writes the separate research reports. CSV cells are protected from spreadsheet formula injection.

Default supported sections are `get`, `stat`, `posts`, `mentions`, `forwards`, `subscribers`, `views`, `avg-posts-reach`, `er`, `err`, and `err24`. Dynamics use daily `period` records with the documented metric fields: `participants_count`, `views_count`, `avg_posts_reach`, `er`, `err`, or `err24`. `views_count` is the day's total view increments across channel posts; it is **not** the views of only the posts published that day. ERR and ERR24 are returned values at the end of each daily period. Missing or invalid metric fields stop with `SCHEMA_ERROR`.

`--dry-run` has no network, credential access, or output-file side effects, including for `login`. It prints the selected channels, exact window, deterministic `selection_id`, excerpt setting, and worst-case data-request count. A real `run_id` is assigned only after successful paid-access preflight. Dry run cannot verify access or report actual channel metrics.

Default window:

```text
[2026-10-30T00:00:00+03:00, 2026-11-29T00:00:00+03:00)
```

That means October 30 through November 28 inclusive in Europe/Moscow. Explicit offsets are converted to Moscow. API date parameters are Unix timestamps; paginated records are filtered locally again. Daily dynamics are filtered by their returned period. Windows with start greater than or equal to end are rejected.

## Stored evidence, checkpoints, and limits

After a successful preflight, each new collection creates a separate ignored `output/<run_id>/`. Run IDs contain a UTC timestamp with microseconds plus a random suffix, for example `20261201T120000123456Z-a1b2c3d4`. Repeating the same command without `--resume` creates a new snapshot and preserves earlier snapshots:

```text
run_manifest.json
metrics_all.csv
posts_all.csv
timeseries_all.csv
mentions_all.csv
sections_coverage.csv
companies_coverage.csv
channels_registry.csv
report.md
raw/<handle>/<section>/0000.json
raw/<handle>/<section>/0050.json
...
```

Raw files contain API JSON, with defensive credential redaction; they are not screenshots or HTML. The manifest records the request method/parameters without the token, retrieval time, SHA-256 of each stored file, record count, and indices inside the exact local date window. Hashes apply to the stored JSON serialization, not the provider's original HTTP byte stream. Fields are not invented for metrics missing from the response.

Every successful parsed page is written atomically and checkpointed immediately. `--resume` requires the same selection, sections, dates, and `post_excerpt_length`, and selects a matching incomplete snapshot. With multiple matches it returns `AMBIGUOUS_RESUME` and lists IDs; repeat the command with `--resume --run-id <the-exact-ID>`. With no incomplete match it returns `NO_INCOMPLETE_RUN`, rather than silently starting another collection. It verifies saved hashes, page sequence, counts, and time-window selection before network activity, and skips completed sections. Interrupted requests may need to be repeated; an interruption between page write and manifest replacement can leave an orphan file that is safely replaced when that page is fetched again. Old prototype `data/` directories are not migrated or modified automatically.

Normalized tables are generated offline from included, deduplicated raw records after collection or a handled partial/error stop. All observations are labeled `source_type=SECONDARY`, and data rows include an API URL without credentials, capture time, extraction method, and `evidence_path` consisting of a raw JSON path plus a JSON Pointer fragment. Uncollected coverage rows explicitly say `NO_RAW_EVIDENCE` and reference the run manifest rather than inventing a raw page. The manifest hashes all eight generated artifacts; validation detects modified or missing exports. An interrupted export can be regenerated with local `report` after any stale collection lock has been resolved.

`metrics_all.csv` uses these exact columns:

```text
run_id,company_id,channel_id,handle,section_id,metric_name_raw,metric_key,value_raw,value_numeric,unit,precision,period_start,period_end,period_label_raw,captured_at,source_url,source_type,evidence_status,availability,extraction_method,evidence_path,notes
```

Metrics include only documented `/channels/stat` fields present in the response and documented dynamics fields. Missing fields are not replaced with zeros, and uncertain units stay blank. `precision` records decimal places in the stored value, not measurement accuracy. `timeseries_all.csv` contains the dynamics subset. `posts_all.csv` contains documented post IDs, dates, views, links, channel/forward references, deletion flags, and a public text excerpt. Configure `post_excerpt_length` (default 280, range 0–10000); zero disables normalized post text, while raw JSON retains the original response. Media are not downloaded, and reaction/comment metrics or author/commenter identities are not inferred or extracted. `mentions_all.csv` combines documented mention and forward records, distinguished by `section_id`. Company/channel coverage includes only the selected run population, with attribution carried from the input registry.

Requests are sequential with a minimum one-second interval, no automatic retry loop, and bounded response size/timeouts. On HTTP 429, the utility honors a valid `Retry-After` up to the configured bound and then stops; a longer cooldown also stops immediately without retrying. Resume manually after the provider cooldown. A local exclusive lock prevents two CLI collections at once. After a hard process kill, inspect and remove only the stale `.private/collect.lock` if no collector is running.

Posts, mentions, and forwards use pages of at most 50. Posts have the documented offset cap of 1000. Mentions/forwards have no maximum offset stated in the observed documentation; this collector applies its own conservative offset cap of 1000 to those methods too. A full last allowed page yields `PARTIAL_LIMIT` and overall `PARTIAL`, never a false claim of full extraction. A repeated page stops with `PARTIAL_REPEATED_PAGE`. Local included counts deduplicate stable record IDs (or identical content when no ID is returned). Pagination is not a transactional snapshot: source edits during collection can change page membership. Raw evidence is preserved for subsequent audit.

`get` and `stat` are **current snapshots at retrieval time**, even if the run also requests a historical window. Their manifest/report `time_basis` is `CURRENT_SNAPSHOT`; they are not represented as October/November historical snapshots. Historical dynamics and timestamped lists are marked `REQUESTED_WINDOW`.

Coverage reports count stored API records; they are not marketing analysis, lead attribution, growth calculations, or a substitute for the separate research reports. `EMPTY` means the API returned no in-window records for that request, not proof that the underlying real-world activity never existed.

Exit code is `0` for successful local commands or a collected run, `2` for blocked/partial/error collection, and `130` for an interrupt before collection state is handled. An interrupt within collection is checkpointed as `INTERRUPTED` and returns `2`.

## Verification and limitations

Offline tests exercise paid access and retention rejection, request gating, bounded rate-limit handling, token redaction, Moscow boundaries, handle validation, safe paths, interrupted pagination, raw/export hashes, separate UTC snapshots, ambiguous resumes, exact CSV schemas, evidence references, formula protection, local discovery, and side-effect-free dry runs. They do **not** prove live provider response compatibility, actual account access, completeness of TGStat's source coverage, or production quota behavior. A live pilot remains blocked until an authorized token and suitable paid plan are supplied locally.
