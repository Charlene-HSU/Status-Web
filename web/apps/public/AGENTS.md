# AGENTS.md — Public status page

Guidance for AI coding agents working on the **public status page** of Status-Web (`web/apps/public/`). It is a bilingual (English / Traditional Chinese) page that tells visitors whether the services on the owner's self-hosted k3s cluster are working. It shows the overall status, each public service with its 90-day uptime, active incidents, scheduled maintenance, and the incident history. `CLAUDE.md` in this folder is a symlink to this file, so maintain one shared agent guide.

The look and the engineering conventions come from the owner's personal site (`~/Desktop/Personal Web`, its `AGENTS.md` and `src/index.css`): the same black-and-white, terminal-inspired design, the same tokens, fonts, primitives and rules. When this guide is silent on a styling or code-style question, follow the Personal Web guide. When the two disagree, this guide wins for this app.

> Status: this guide describes the target structure. Create files and scripts as the milestones land, and keep this guide in sync when the structure changes. Values marked **TBD** are not decided yet; ask the owner before picking one.

## Where this app sits

Status-Web is one system with two web front ends:

| App                  | Audience  | Data source                           | Access                        |
| -------------------- | --------- | ------------------------------------- | ----------------------------- |
| `web/apps/public/`   | Anyone    | `public-api`: aggregated, public-safe | Public (this app)             |
| `web/apps/internal/` | The owner | `internal-api`: live cluster details  | Behind login (separate guide) |

The Go backend (`backend/`) runs as three roles from one binary: `collector` (the only role with Kubernetes permissions; watches the cluster, runs health checks, writes history), `internal-api` and `public-api` (no Kubernetes permissions; serves only what is in [the API contract](#api-contract)).

**This app never talks to the Kubernetes API, the internal API or the collector.** It only reads the public API. It must never show namespaces, pod, node or deployment names, IP addresses, image tags, error messages from health checks, or anything else that is not a field of the public API contract.

## Stack

React 19, Vite, Tailwind CSS v4, TypeScript, pnpm (npm, yarn and bun are blocked). Base UI (`@base-ui/react`), TanStack Router (file-based), TanStack Query (`@tanstack/react-query`), `clsx` + `tailwind-merge` (via `cn()`), `lucide-react`. Run `pnpm check` (typecheck, lint, format check) before finishing a task.

- Import from this app's `src` with the `@/` alias (`@/components/status-banner`, `@/lib/status`).
- Shared code comes from workspace packages: `@status-web/ui` (design tokens, primitives, `cn()`, status components and `IncidentMarkdown`, shared with the internal app) and `@status-web/api-types` (zod schemas and types for the API).
- Content: YAML files (via `@modyfi/vite-plugin-yaml`) for UI copy. Incident text comes from the API as Markdown and is rendered with `react-markdown` + `remark-gfm`.
- Checks: `zod` (API responses and content files) and Vitest.
- Design source: no Figma file. The tokens in this guide and in `@status-web/ui`'s `tokens.css` (copied from Personal Web's `src/index.css`) are the source of truth.

## Development and verification

- Use the Node version in `.nvmrc` (22) and pnpm only (`packageManager` is pinned; `only-allow pnpm` blocks the rest). Run every command from `web/` (the pnpm workspace root) unless noted.
- `pnpm install`, then `pnpm --filter public dev`. By default the dev server serves the **fixtures** in `src/mocks/` at `/api/v1/…` (a small Vite dev middleware), so no backend or cluster is needed. Fixtures cover every status, an active incident, scheduled maintenance, days with no data, and a stale `generatedAt`. Switch fixtures with `?mock=<name>` in the dev URL.
- `pnpm --filter public dev:api` proxies `/api/` to a running `public-api` (default `http://localhost:8081`, override with `STATUS_API_PROXY`).
- `pnpm check` (typecheck, lint, format check across the workspace) before finishing every task. `pnpm test` runs Vitest. `pnpm --filter public build` builds and prerenders into `dist/`; `pnpm --filter public preview` serves it.
- `pnpm check` and `pnpm test` must work offline and without a backend.
- Do not install or switch toolchains to resolve check failures without the owner's authorization. Report unavailable checks instead.

## Project map

```
web/
├── packages/
│   ├── ui/                 # @status-web/ui: tokens.css, primitives (Base UI wrappers), cn(),
│   │                       #   StatusDot, StatusBadge, UptimeBar, Terminal
│   └── api-types/          # @status-web/api-types: zod schemas + inferred types for the API
└── apps/
    └── public/             # this app
        ├── src/content/    # site.yaml: metadata, nav, every UI string (see User-facing content)
        ├── src/lib/        # i18n.ts, api.ts (fetchers + query options), status.ts (ordering,
        │                   #   labels, colors), format.ts (Intl dates, durations, uptime), utils
        ├── src/components/ # layout/ (navbar, footer, section shell, not-found), sections/
        │                   #   (overview, services, incidents, incident detail)
        ├── src/routes/     # file-based routes (see Pages and routes)
        ├── src/mocks/      # API fixtures for dev and tests
        ├── scripts/        # prerender.mjs
        ├── Dockerfile, nginx.conf
        └── vite.config.ts
```

- Anything both front ends use goes in `packages/ui` (visual) or `packages/api-types` (data), never copied between apps. A component that only this app uses stays in `apps/public/src/components/`.
- Tailwind v4 only scans the app by default. `src/index.css` imports the shared tokens and adds `@source "../../../packages/ui/src";` so classes used in shared components are generated. Do not remove it.

## API contract

The backend owns the API; `@status-web/api-types` mirrors it in zod. Change the schema and the backend together, never one side alone. All paths are relative to `VITE_STATUS_API_BASE` (default `/api/v1/`, same origin).

| Endpoint                    | Returns                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| `GET summary`               | `generatedAt`, `overall`, `groups[]` of `services[]`, `activeIncidents[]`, `maintenance[]` |
| `GET incidents?before=<id>` | Resolved incidents, newest first, 20 per page, plus `next` cursor (or `null`)              |
| `GET incidents/<id>`        | One incident with all its updates                                                          |

Shapes (draft):

- `Localized` = `string | { en: string; "zh-TW": string }`, resolved with `t(value, lang)` exactly as in Personal Web.
- `Status` = `operational | degraded | partial_outage | major_outage | maintenance | unknown`.
- `Service` = `{ id, name: Localized, description?: Localized, url?: string, status: Status, uptime90d: number | null, days: Day[] }`. `url` is the service's own website and is always an `https://` address.
- `Day` = `{ date: "YYYY-MM-DD", uptime: number | null, worst: Status | null, incidentIds: string[] }`. Exactly 90 entries, oldest first. Days are bucketed by the backend in `Asia/Taipei`; the front end shows them as dates and never re-buckets them. `uptime: null` means no data (the service did not exist or the collector was down).
- `Incident` = `{ id, title: Localized, impact: minor | major | critical | maintenance, state, affectedServiceIds, startedAt, resolvedAt: string | null, scheduledFor?: { start, end }, updates: { at, state, body: Localized }[] }`. `state` is `investigating | identified | monitoring | resolved` for incidents and `scheduled | in_progress | completed` for maintenance. Timestamps are ISO 8601 with offset. `body` is Markdown.

Rules:

- Parse every response with the zod schema. Schemas are `.strip()` (the default), so an unknown field from a misconfigured backend is dropped, never rendered. A response that fails to parse is treated as a failed request.
- Never reach the API from components directly. Fetchers and TanStack Query options live in `src/lib/api.ts`; components use `useQuery(summaryQuery)` and friends.
- The base URL is configurable so the page can later read a snapshot hosted outside the cluster (see [Production deployment](#production-deployment)). Keep every request relative to `VITE_STATUS_API_BASE`.

## Showing status honestly

This is the most important rule of the app: **the page must never claim things are fine when it does not know.**

- While the first request is loading, show the loading state (`ui.status.loading`), not "operational".
- If the summary cannot be loaded and nothing is cached, the overall banner shows `unknown` with `ui.status.fetchError` and a retry button. Never fall back to fixtures or a default status in production.
- If a refetch fails but earlier data exists, keep showing it with the stale notice.
- **Staleness.** If `generatedAt` is older than `site.yaml` `staleAfterSeconds` (default 300), show `ui.status.stale` with the age ("last updated 12 minutes ago") next to the banner. The banner keeps its status but adds the stale marker; do not recolor services.
- Always show "last updated" (`generatedAt`) under the banner as a relative time with the absolute time in a `<time dateTime>` and `Tooltip`.
- **Refresh.** `summary` refetches every 60 seconds while the tab is visible (`refetchInterval: 60_000`, `refetchIntervalInBackground: false`) and on window focus. Incident pages refetch every 60 seconds only while the incident is unresolved. No WebSockets or SSE in this app.
- **Uptime numbers** come from the backend. Format with `Intl.NumberFormat` and two decimals, **rounding down** (`99.996%` shows `99.99%`, never `100.00%`); only an exact `1` shows `100%`. `null` shows `ui.uptime.noData`.

### Status vocabulary

Severity order (worst first): `major_outage` > `partial_outage` > `degraded` > `unknown` > `maintenance` > `operational`. `unknown` ranks above `maintenance` and `operational` so that one service with no data keeps the overall banner from saying "all systems operational". The overall status from the backend is the worst public service; the front end does not recompute it, but tests check fixtures follow this order.

| Status           | Color token | Icon (lucide) | Label key                       |
| ---------------- | ----------- | ------------- | ------------------------------- |
| `operational`    | `green`     | `CircleCheck` | `ui.statusLabels.operational`   |
| `degraded`       | `yellow`    | `CircleAlert` | `ui.statusLabels.degraded`      |
| `partial_outage` | `red`       | `CircleMinus` | `ui.statusLabels.partialOutage` |
| `major_outage`   | `red`       | `CircleX`     | `ui.statusLabels.majorOutage`   |
| `maintenance`    | `blue`      | `Wrench`      | `ui.statusLabels.maintenance`   |
| `unknown`        | `gray`      | `CircleHelp`  | `ui.statusLabels.unknown`       |
| no data (day)    | `rule`      | —             | `ui.uptime.noData`              |

- **Color is never the only signal.** Every status shows its icon and label (or, in the uptime bar, an accessible name). Partial and major outage share `red` and differ by icon and label. Do not add an orange or other new color without the owner's approval and the token procedure in [Design tokens](#design-tokens-mandatory).
- The mapping lives once, in `@status-web/ui` (`status.ts`), and both apps use it.

## User-facing content

- **All user-facing literals live in `src/content/site.yaml`**: metadata, navigation labels, status labels, banner sentences, empty states, error and stale messages, `aria-label`s, date and duration templates, the link back to the main site. Do not hardcode copy in TS/TSX/HTML.
- Service names, descriptions and incident text are **not** content files: they come from the API (service names and URLs come from the backend's `services.yaml` or workload annotations; incidents are written in the internal app).
- Keep complete sentences. Use named placeholders (`{count}`, `{time}`, `{percent}`) and substitute in code; never concatenate words or punctuation.
- Every translatable value is `string | { en, "zh-TW" }`. Content checks (Vitest) require both languages and matching placeholders, like Personal Web.
- `site.yaml` also holds `staleAfterSeconds`, `meta.url` (production origin: `https://status.wowkfccc.link`) and `mainSiteUrl` (`https://wowkfccc.link`).

## Internationalization

Same scheme as Personal Web: `en` and `zh-TW`, every `zh*` locale maps to `zh-TW`, everything else to `en`. Path-based routes under `/$lang/`, `/` detects and redirects (URL → `localStorage` → `navigator.languages` → `en`), a `Menu`-based language switcher that keeps the path and search params, `<html lang>` in sync, `hreflang` alternates on every page. `localStorage` is only touched in `src/lib/i18n.ts`, inside `try/catch`.

- Text from the API is `Localized`. If a value only exists in one language, show it without a notice (incident updates are often written in one language).
- Format dates, times, durations and percentages with `Intl` in the current language. Times show in the **visitor's** time zone with its short name (`14:05 GMT+8`). Day labels in the uptime bar are the backend's dates as-is.

## Pages and routes

| Page             | Route (per language)        | Content                                                                                                                   |
| ---------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Overview         | `/$lang/`                   | Overall banner, active incidents, upcoming and in-progress maintenance, service groups with status and 90-day uptime bars |
| Incident history | `/$lang/incidents/`         | Resolved incidents and completed maintenance, newest first, grouped by month, "load more" with the `before` cursor        |
| Incident detail  | `/$lang/incidents/?id=<id>` | One incident: title, impact, affected services, timeline of updates                                                       |

- Incident ids are only known at runtime, so the detail view is a validated search param on the history page (`validateSearch`), not a route segment. This keeps the site a plain static build with no single-page-app fallback, like Personal Web. An unknown id shows `ui.incidents.notFound` with a link back to the list.
- Router: `trailingSlash: "always"`; every `to` ends with `/`. Each route renders one section component and nothing else.
- Each page opens with the shared `SectionShell` (eyebrow + the page's only `<h1>`). On the overview, the overall status sentence is the `<h1>`. Headings inside start at `<h2>`; incident Markdown headings are shifted to start at `<h3>`.
- Unknown paths render the not-found page (copy in `ui.notFound`) with a link to the overview.

### Overview layout

1. **Overall banner** in a terminal window (`Terminal` from `@status-web/ui`): title bar `~/status`, a prompt line `$ systemctl status --all` (from content), then the status sentence in the status color with its icon and a blinking cursor. Below it, "last updated" and the stale notice if any.
2. **Active incidents and maintenance**: one card per item, newest first, showing impact, title, current state, start time, latest update (rendered Markdown, `inline` is not enough here; use the full renderer with the incident rules below), and a link to the detail view. Hidden when there are none.
3. **Services**: one block per group (group name as `<h2>`). Each service row: name, optional description in a `Tooltip` on an info icon, current status (icon + label), uptime percentage, and the uptime bar. A service with a `url` shows its name as a link to that address. Rows of a group stack into one shape with the corner rule (outer `xl`, inner `sm`).
4. **Footer**: link to the main site, link to the incident history, license line, and nothing that reveals infrastructure.

### Uptime bar

- 90 day cells on `md` and up, the latest 30 on smaller screens (the percentage still covers 90 days; the label says so via `ui.uptime.rangeLabel`). Cells are flat bars using the status color tokens, `rounded-xs`, with a token gap. All sizes are tokens; add semantic ones (for example `h-uptime`) through the token procedure.
- Cell color comes from `worst`; `uptime: null` is `rule`.
- **Keyboard and screen readers.** The bar is a Base UI `Toolbar` (one tab stop, arrow keys move between days, Home/End jump) with a `Tooltip` per cell showing the date, the uptime for that day and the titles of its incidents (links to the detail view). The toolbar has an `aria-label` from `ui.uptime.barLabel` ("{service}: {percent} uptime over the last 90 days"); each cell's accessible name is its date and status. Check `node_modules/@base-ui/react/docs/react/components/toolbar.md` and `tooltip.md` before writing it.
- The bar is shared with the internal app, so it lives in `@status-web/ui`.

### Incident Markdown

Incident bodies are written by the owner in the internal app, but they arrive over the network, so treat them as untrusted text:

- Render through `IncidentMarkdown` from `@status-web/ui` (shared with the internal app's editor preview, so the owner sees exactly what visitors will) with **no raw HTML** (never `rehype-raw` or `dangerouslySetInnerHTML`), no images, no embeds, no Mermaid. Allowed: paragraphs, emphasis, lists, inline code, code blocks, tables, and links.
- Links: only `https://` and `mailto:`; they open in a new tab with `rel="noopener noreferrer"` and the external-link icon. Anything else renders as plain text.

## Base UI is a hard requirement

Same rule as Personal Web: every interactive element (buttons, menus, tooltips, toolbars, collapsibles, toasts, …) is built on `@base-ui/react`, wrapped in a primitive that owns its Tailwind classes. No raw `<button>`/`<input>` outside the primitives, no hand-rolled focus or ARIA logic, no other UI libraries (Radix, shadcn/ui, Headless UI, MUI, …). Read the version-matched docs in `node_modules/@base-ui/react/docs/react/components/<name>.md` before writing a component; they override memory. Never render an `<a>` through `Button`'s `render` prop; use `buttonVariants()`.

| Need                                 | Use                   |
| ------------------------------------ | --------------------- |
| Retry, "load more", icon buttons     | `Button`              |
| Uptime bar                           | `Toolbar` + `Tooltip` |
| Service description, absolute times  | `Tooltip`             |
| Language switcher, mobile navigation | `Menu`                |
| Older updates on a long incident     | `Collapsible`         |

## Styling and design tokens (mandatory)

Identical to Personal Web; read its **Styling** and **Design tokens** sections. In short:

- Tailwind's default colors, type scale and radii are reset. Only the tokens in `tokens.css` exist: colors `background`, `surface`, `foreground`, `gray`, `rule`, `green`, `blue`, `red`, `yellow`, `black`; text `mega` … `caption`; radii `xs` … `xl`, `full`; sizes `control`, `control-lg`, `control-icon`, `header`, `content`.
- **No arbitrary values** (`bg-[#…]`, `text-[13px]`, `h-[7px]`, …). All size tokens are `rem` with the px value in a comment, on the 4px spacing grid, with mobile overrides below `md` in the token file.
- New tokens only when necessary, named by role: add to `tokens.css`, register in the tailwind-merge config in `@status-web/ui`'s `cn()`, and add a row to the table below. Tokens are shared with the internal app; a change to an existing token affects both.
- Focus ring on everything interactive: `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue`.
- Fonts are the same self-hosted Noto Sans TC (subset at build time), Inter fallback, and JetBrains Mono. Never load fonts from a CDN. Numbers, percentages, times and status labels use `font-mono`; body text uses `font-sans`.
- Visual language: terminal vocabulary (`~/status`, `$ systemctl status`), 1px `rule` borders, small radii, no shadows, accent colors only for status. The blinking cursor appears only in the banner and stops under `prefers-reduced-motion`. No other animation except a status color change, which is instant.

Tokens added for this app (keep this table in sync):

| Token | Desktop | Mobile | Use |
| ----- | ------- | ------ | --- |
| —     |         |        |     |

## Accessibility

- Keyboard access and the focus ring everywhere; WCAG AA contrast (check `yellow` and `red` on `surface` for small text).
- Semantic landmarks and a continuous heading hierarchy.
- The overall banner is a polite live region (`aria-live="polite"`) that announces only when the overall status **changes**, not on every refetch.
- Never rely on color alone (see [Status vocabulary](#status-vocabulary)).

## Security and privacy

- Only the public API's fields are rendered (see [Where this app sits](#where-this-app-sits)). If a feature needs more data, change the API contract and the backend; never fetch from elsewhere.
- Content Security Policy as a `<meta>` tag: `default-src 'self'`; `connect-src 'self'` plus the snapshot origin if `VITE_STATUS_API_BASE` points elsewhere; no `frame-src`; no inline scripts except the language-detection snippet in the prerendered `/` shell (hash it).
- No analytics, trackers, third-party scripts or third-party requests. No cookies.
- No secrets. The app needs none, and the public API needs no key.

## Production deployment

Same pattern as Personal Web:

- The app is a static build in `nginx-unprivileged` (port 8080). `scripts/prerender.mjs` prerenders `/`, `/$lang/` and `/$lang/incidents/` as **shells**: navbar, headings, footer and the loading state. Status data is never baked into the HTML, since it would be stale. `404.html` is written for unknown paths.
- Traffic: Cloudflare Tunnel → Traefik on the home k3s cluster. One host, `status.wowkfccc.link`: `/api/` routes to `public-api`, everything else to this app's nginx, so the API is same-origin.
- Caching: the backend sets `Cache-Control: public, max-age=30` on `summary` and longer on resolved incidents, so Cloudflare absorbs traffic spikes. The app's hashed assets are immutable; HTML is `no-cache`.
- CI builds `ghcr.io/<owner>/status-public:<short-sha>` (amd64 and arm64) after `pnpm check`, `pnpm test` and the build, then pins the digest in the GitOps repository (`Charlene-HSU/gitops-kubernetes-platform`, path `apps/status/`), and Argo CD rolls it out.
- **Known limitation:** the page runs on the cluster it reports on, so a cluster or tunnel outage takes it down too. The planned fix is for `public-api` to push a `summary` snapshot to hosting outside the cluster and serve this app from there; that is why the API base is configurable and the page must handle stale data gracefully. Do not build that part until the owner asks.

## Testing

Vitest, offline, against `src/mocks/` fixtures:

- Every fixture parses with the `@status-web/api-types` schemas, and fixtures follow the severity order.
- Status mapping: every `Status` has a color, icon and label in both languages.
- Formatting: uptime rounding down (`0.99996` → `99.99%`, `1` → `100%`, `null` → no data), relative times, time zones.
- Honest status: loading, fetch error with no data, refetch error with data, and stale data each render the right banner (render tests with Testing Library).
- Incident Markdown: raw HTML is shown as text, `javascript:` and relative links are not links, images are not rendered.
- Content checks and code guardrails copied from Personal Web: both languages and matching placeholders in `site.yaml`; no arbitrary Tailwind values, no reset classes, no raw interactive elements outside primitives, no `import * as` from `lucide-react`, `localStorage` only in `i18n.ts`, no third-party scripts in `index.html`.

## Not in scope (ask the owner first)

Email, webhook or RSS subscriptions; response-time charts; per-region status; comments; search; a dark/light toggle (the site is dark only, like Personal Web); showing anything from the internal API.

## Definition of done

- `pnpm check` and `pnpm test` pass; `pnpm --filter public build` succeeds when routes, prerendering or build config changed.
- Both languages are filled in for every new string in `site.yaml`.
- No arbitrary Tailwind values, hardcoded copy, root-relative URLs or hand-rolled interactive controls.
- Nothing outside the public API contract is rendered, and no state of the page implies "operational" without data that says so.
- `src/routeTree.gen.ts` is regenerated and committed if routes changed.
- This guide is updated when conventions or structure change.
