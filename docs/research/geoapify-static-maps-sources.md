# Geoapify Static Maps: official-source findings

Checked 30 November 2026. This note covers the official Geoapify documentation and pages requested for the Travel Club static-map audit. It does not establish the project's currently configured key, account plan, or exact account limits.

## API capability

Geoapify Static Maps renders a non-interactive image from OpenStreetMap data and supports PNG/JPEG, style selection, center/bounds, markers, geometries and route polylines. The documentation allows up to 4096×4096 base dimensions by default. PNG is selected with `format=png`; successful response MIME is documented as `image/png`. See [Static Maps API reference](https://apidocs.geoapify.com/docs/maps/static/) and [product overview](https://www.geoapify.com/static-maps-api/).

The requested `positron` style is in the documented style enumeration. Markers accept longitude,latitude and text; multiple markers can be joined with `|`. When no explicit center or area is supplied, the service automatically chooses a viewport that fits markers/geometries. Thus a fit-to-markers map can omit both `center` and `zoom`. The API can render text markers (for example numbered labels `text:1`, `text:2`).

## Attribution and image retention

Geoapify explicitly says Static Maps images may be freely cached, stored, printed and redistributed at no extra cost because the map uses OpenStreetMap data. This makes a durable application-owned image store technically viable; it does not waive attribution. Required credits are © OpenStreetMap contributors for every style; © OpenMapTiles for all styles except `osm-carto`; and “Powered by Geoapify” on the Free plan. The API's `attribution=default` includes provider/data credits. `mandatory` includes required data-provider credits, while `none` is reserved for eligible paid white-label plans. If attribution is hidden inside the image, the required attribution must appear in another visible place associated with it. See [product overview, storage and credits](https://www.geoapify.com/static-maps-api/) and [API attribution section](https://apidocs.geoapify.com/docs/maps/static/).

Geoapify's [Terms and Conditions](https://www.geoapify.com/terms-and-conditions/) separately require OpenStreetMap attribution whenever its services are used and require Geoapify attribution for Free subscriptions. The terms say Free commercial use is permitted in development and with limitations in production; the pricing page should be consulted for the selected account's usage limits. Exceeding plan usage may result in suspension or overage charges. Therefore image storage is allowed by the Static Maps product statement, subject to preserving attribution and complying with the account plan and OSM attribution terms.

## Cost and usage

The documented accounting formula is one credit per Static Maps call, plus map tiles at 0.25 credits each, plus one credit per generated marker icon. An 800×600 image with six markers is estimated at 10 credits (1 call + approximately 12 tiles × 0.25 + 6 markers). The [Pricing Details page](https://www.geoapify.com/pricing-details/) gives the general formula and currently advertises a Free allowance of 3,000 credits/day (~90,000/month); the Static Maps reference likewise states 3,000/day. This is a published general plan figure, not confirmation of this project's account-specific quota or restrictions.

## Coordinate provenance and Google data

The requested Geoapify pages establish the map image's basemap as OpenStreetMap data. They do not themselves state a blanket rule about Google's geocoding/Places output. Google Maps Platform terms and policies are separate and must be checked against Google's current first-party terms before deciding whether coordinates obtained from Google can be sent to another mapping provider. Do not infer permission to reuse Google-derived coordinates from Geoapify's ability to render arbitrary coordinates.

A clean test input can be obtained independently from an openly licensed source (for example, an OSM-derived Geoapify geocoding/Places response or an OSM record), with source recorded. Geoapify's documentation says its Places API uses OpenStreetMap and explicitly advertises cache/store results with no limits in the API index. Any production geocoding workflow should retain provider/source metadata and follow that endpoint's attribution and terms. For coordinates already selected from non-Google sources, Static Maps only needs lon/lat and does not require a geocoding lookup.

## Implementation implications for the audit

- Backend rendering can request a PNG and persist it locally or in existing durable media storage, while charging credits only at generation time; opening a trip need not call Geoapify.
- Keep the required attribution visible in or beside the image. Do not use `attribution=none` without an eligible paid white-label arrangement and a deliberate attribution treatment.
- Fit-to-points and numbered labels are supported by the API directly; no client-side map renderer is required for the generated artifact.
- Treat account-key restrictions, current account balance/quotas, and production use under the Free plan as deployment-specific checks. The public pricing pages alone cannot prove those settings.

## Sources

- [Static Maps API documentation](https://apidocs.geoapify.com/docs/maps/static/)
- [Static Maps product page](https://www.geoapify.com/static-maps-api/)
- [Geoapify Terms and Conditions](https://www.geoapify.com/terms-and-conditions/)
- [Geoapify Pricing Details](https://www.geoapify.com/pricing-details/)
