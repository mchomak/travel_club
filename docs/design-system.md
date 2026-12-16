# Travel Club design systems

Each application owns its visual language. CSS, fonts, theme variables, component styling, and responsive rules must stay inside the owning app; apps must not import visual code from one another or from a shared visual package.

## Website

The approved Website design system lives at [`apps/website/src/styles/travel-club-design-system.css`](../apps/website/src/styles/travel-club-design-system.css) and is imported by the Website root layouts. It provides the approved Lato font faces, typography scale, palette, semantic aliases, spacing, container, divider, and frame values through `--tc-*` tokens. Font assets are local to `apps/website/public/`.

The existing type scale retains its desktop/mobile role sizes and 390–1440px interpolation:

| Role | Desktop | Mobile |
|---|---:|---:|
| Display | 140px | 64px |
| H1 | 70px | 40px |
| H2 | 58px | 36px |
| H3 | 30px | 25px |
| Subheading | 22px | 19px |
| Body | 17px | 16px |
| Caption | 14px | 12px |
| Metadata | 12px | 12px |
| CTA | 15px | 15px |

The existing semantic palette includes `--tc-paper`, `--tc-ink`, `--tc-blue`, `--tc-red`, `--tc-china`, `--tc-madagascar`, `--tc-thailand`, and `--tc-next-decorative`, with section-specific aliases for text, headings, accents, dividers, links, buttons, and photo editor controls. Continue to read exact values from the token stylesheet; do not copy or redefine them in page CSS.

The `(site)` and `(private)` root layouts load the design system and wrap their routes in `SiteShell` at `apps/website/src/components/public-site/site-shell.tsx`. Only `(site)` includes optional analytics; experiment layouts reuse `(private)`. Header and footer styles live in `site-shell.module.css`, and the navigation link list lives in `public-navigation.ts`.

The `/test_1` experiment locally loads Lora Italic for its hero emphasis; its font files and OFL license are in `src/app/test_1/fonts/`. This is an experimental role, pending approval, and does not replace the production Lato system.

`site-tokens.ts` maps the existing publication-style aliases to approved `--tc-*` tokens. Treat it as a compatibility bridge, not an independent palette or type scale. Reuse the shared shell and public-site primitives when adding routes. Keep editorial composition in page-local modules while using the approved token roles for color, type, spacing, containers, borders, and focus states.

## Trip Constructor

The Constructor has its own token source at [`apps/trip-constructor/src/design-system/tokens.css`](../apps/trip-constructor/src/design-system/tokens.css), imported by that app's `src/app/globals.css`. Its theme, component styles, and type choices belong to `apps/trip-constructor/`. Keep imports within the Constructor app. Do not copy Website colors, Lato declarations, or UI components into this app as a convenience.

## Interviews

Interviews styling is local to [`apps/interviews/src/styles/globals.css`](../apps/interviews/src/styles/globals.css) and its own component CSS. There is no separately extracted token file at this revision. If a token source is needed, define it within Interviews and document its ownership; do not import Website or Constructor themes.

## Shared technical code

There is no `shared-ui`, `shared-design-system`, `global-tokens`, or `shared-theme` package. Shared code is limited to neutral technical infrastructure such as the FastAPI API, backend data rules, gateway, and calculation vectors. A new common package must not contain CSS, fonts, logos, visual components, or responsive design rules.

## Adding or changing styles

1. Identify the owning app before editing styles.
2. Reuse that app's existing semantic tokens and component rules.
3. Keep global CSS app-local and avoid generic selectors that could affect another app through shared origins.
4. Do not add Website values to the Constructor or Interviews system, even when a value looks similar.
5. Keep composition and responsive rules in the owning page/component styles; add a semantic token only when more than a one-off decorative value needs it.
6. Recheck only the owning app's build and routes, then run the cross-app build if an import boundary changed.

The Website token system is also summarized in its source file and `apps/website/src/components/public-site/README.md`. The broader ownership and architecture rules are in [REPOSITORY_ARCHITECTURE.md](architecture/REPOSITORY_ARCHITECTURE.md).
