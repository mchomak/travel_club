# TC TGStat collection report

**Status: not collected.** No collection/raw results archive was created. The contents below summarize source registers only; they are not TGStat findings. The collection window is Moscow time `[2026-10-30T00:00+03:00, 2026-11-29T00:00+03:00)`. Automated TGStat web-interface collection is prohibited by agreement clause 5.1.1. No API calls were made.

## Register summary

- Companies in `input/companies.csv`: 32.
- Telegram records in `input/channels.csv`: 19.
- Content-channel candidates: 13 (11 rows classified `CONTENT_CHANNEL` plus 2 `CHANNEL_OR_PROFILE_UNCONFIRMED`).
- Contact/project accounts excluded from collection candidates: 6.
- Three channel relationships/identities require confirmation before any future authorized collection.
- 19 companies have no content-channel record in the attached registers. They were not searched; absence from these files does not establish absence of Telegram.

## Company register status

| ID | Company | Register status |
|---|---|---|
| C01 | Трипы | `CONTENT_CHANNEL_RECORD_IN_ATTACHED_REGISTERS` |
| C02 | 20–30CAMP | `CONTENT_CHANNEL_RECORD_IN_ATTACHED_REGISTERS` |
| C03 | ТурНавстречу | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C04 | Спутники | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C05 | GeekTrips | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C06 | Красная шапка Кусто | `CONTENT_CHANNEL_CANDIDATE_NEEDS_CONFIRMATION` |
| C07 | Клуб путешествий Михаила Кожухова | `CONTENT_CHANNEL_RECORD_IN_ATTACHED_REGISTERS` |
| C08 | НАСТОЯЩИЙ | `CONTENT_CHANNEL_RECORD_IN_ATTACHED_REGISTERS` |
| C09 | GoFunCrew | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C10 | Кайф Тревел | `CONTENT_CHANNEL_RECORD_IN_ATTACHED_REGISTERS` |
| C11 | Mechtateli | `CONTENT_CHANNEL_CANDIDATE_NEEDS_CONFIRMATION` |
| C12 | YouTravel.me | `CONTENT_CHANNEL_RECORD_IN_ATTACHED_REGISTERS` |
| C13 | Tripster | `CONTENT_CHANNEL_RECORD_IN_ATTACHED_REGISTERS` |
| C14 | escape.mate | `CONTENT_CHANNEL_RECORD_IN_ATTACHED_REGISTERS` |
| C15 | Finding Fiona | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C16 | Visorium | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C17 | Parallax Travel | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C18 | TicketTrip | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C19 | Tomas Travel | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C20 | Just Keep Traveling | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C21 | Martes Global | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C22 | Routes Lina | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C23 | GeoCult Atelier | `CONTENT_CHANNEL_RECORD_IN_ATTACHED_REGISTERS` |
| C24 | Travelholic Space | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C25 | IBG Travel | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C26 | Капля. Центр открытий и путешествий | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C27 | Miss Ptitsa | `CONTENT_CHANNEL_CANDIDATE_NEEDS_CONFIRMATION` |
| C28 | TravelTu | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C29 | РуТрэвел.Бизнес | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C30 | Бюро маршрутов | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C31 | Travel Bar | `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` |
| C32 | Descartes | `CONTENT_CHANNEL_CANDIDATE_NEEDS_CONFIRMATION` |

## What can be completed manually

If there is a lawful, authorized basis and a human operator uses TGStat without automation, record only fields directly verified by that operator, cite the source and timestamp, and leave unavailable or unverified fields blank. Current evidence supports only the C01 identity/link and navigation-route inventory documented under `discovery/`; it supports no analytics metrics for any company. Do not derive selectors or infer values from route names.

Before API-based work, confirm current official terms, public/open versus closed service status, method scope and account entitlement. The official API method catalog and documentation URLs are listed in `discovery/sections.csv` / `.json`; these are documentation-only entries and no API calls were made. Observed mentions/forwards scope: `startDate`/`endDate`, maximum limit 50, response field `items`. Comments and participant data were not collected. No plan was purchased.

## Evidence and limitations

- `input/companies.csv` and `input/channels.csv` are the source for register counts and the company status table above.
- `discovery/report.md` records the limited C01 UI observations, route inventory and legal boundary.
- No collection/raw results archive, screenshots, HTML, analytics rows or metric transcription were created.
- `NOT_FOUND_IN_ATTACHED_REGISTERS_NOT_SEARCHED` means no record in attached registers and no search performed. It must not be reported as ?no Telegram.?
- No analytics values were collected; blank audit fields are not zeros.
