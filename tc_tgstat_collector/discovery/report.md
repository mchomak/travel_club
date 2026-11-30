# TGStat discovery notes ? 2026-11-30

## Status and legal boundary

**Partial, unverified discovery only.** TGStat agreement clause 5.1.1 (`/p/agreement`) forbids automated collection of information from the web interface. The observed signed-in C01 page was not traversed further after this restriction was identified. No API call was made, no plan was purchased, and no screenshot, HTML, metric value, or content row was saved or transcribed. Do not resume automated interface traversal.

The API agreement clauses 9.2?9.3 were observed to limit free API use to open/public services and exclude closed/internal services. Any API use requires an applicable entitlement and an authorized research basis; verify the current official terms and product limits before use.

## What was observed

On 2026-11-30 the page title and handle matched **????? | ????????? ???? ?? ?????? ? ????** / `@trips_travel_community`. Visible text linked `@tripsmanager` and `tripforstudents.ru`. The navigation DOM contained 13 links (summary plus 12 analytics tabs). Only labels and exact hrefs are recorded in `sections.csv` / `sections.json`; these are route observations, not evidence that any metric was queried or available.

The `/channel/@trips_travel_community/stat/posts-views-analyze` page showed an authorization-required message while logged out; after sign-in its normal title/UI appeared. No content rows were examined or retained.

## What was not checked

No routes were opened for analytics, no selectors or data fields were inferred, and no channel-level values or publication data were obtained. No other company or channel was searched. The reporting window is Moscow time, `[2026-10-30T00:00+03:00, 2026-11-29T00:00+03:00)`, but no observations cover that interval.

The official API method catalog is listed as a separate source in `sections.csv` and `sections.json`, with documentation URLs. Confirmed methods are `channels/get`, `channels/search`, `channels/stat`, `channels/posts`, `channels/stories`, `channels/mentions`, `channels/forwards`, `channels/subscribers`, `channels/views`, `channels/avg-posts-reach`, `channels/er`, `channels/err`, `channels/err24`, `channels/add`, `posts/get`, `posts/stat`, `database/categories`, `database/countries`, `database/languages`, and `usage/stat`. These are documentation entries only; no API calls were made and request parameters are not asserted. Observed documentation says mentions and forwards use `startDate`/`endDate`, a maximum limit of 50, and `response.items`; comments and participant data were not collected. Observed plan terms (2026-11-30): Free ? 2 owned channels, 50 requests/month, posts and mentions 3 days; S ? 30 arbitrary channels, 6,000 requests, posts 60 days, mentions 30 days, dynamics 10 days; M ? 500 arbitrary channels, 100,000 requests, posts 180 days, mentions 60 days, dynamics 100 days. These are dated observations, not a purchase recommendation or guarantee of current entitlements.
