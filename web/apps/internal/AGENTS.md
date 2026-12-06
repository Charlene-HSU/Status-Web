# AGENTS.md — Internal dashboard

Guidance for AI coding agents working on the **internal dashboard** of Status-Web (`web/apps/internal/`). It is the owner's private view of the home k3s cluster: nodes, workloads, warning events and health checks, updated live, plus the back office where incidents and maintenance for the public status page are written. Only the owner can reach it. `CLAUDE.md` in this folder is a symlink to this file, so maintain one shared agent guide.

Read the repository guide (`/AGENTS.md`) first. The look and engineering conventions are the same as the public status page (`web/apps/public/AGENTS.md`), which in turn follows the owner's personal site (`~/Desktop/Personal Web`). When this guide is silent on a styling or code-style question, follow the public guide, then the Personal Web guide. When they disagree, this guide wins for this app.

> Status: this guide describes the target structure. Create files and scripts as the milestones land, and keep this guide in sync when the structure changes. Values marked **TBD** are not decided yet; ask the owner before picking one.

## How it differs from the public page

|           | Public page (`apps/public`)              | Internal dashboard (this app)                                               |
| --------- | ---------------------------------------- | --------------------------------------------------------------------------- |
| Audience  | Anyone                                   | The owner only, behind a login                                              |
| Data      | `public-api`, aggregated                 | `internal-api`, live cluster details                                        |
| Updates   | Polling every 60 s                       | Server-Sent Events invalidation plus TanStack Query refetch                 |
| Rendering | Static, prerendered shells               | Single-page app, nothing prerendered                                        |
| Language  | `en` and `zh-TW`, routes under `/$lang/` | Traditional Chinese UI only, no language routes (see [Language](#language)) |
| Writes    | None                                     | Incidents and maintenance only                                              |
| Layout    | `max-w-content` (960 px) column          | Wider `max-w-dashboard` column, denser type                                 |
| Caching   | Cloudflare caches the API                | `no-store` everywhere                                                       |

## Stack

Same as the public page: React 19, Vite, Tailwind CSS v4, TypeScript, pnpm only, Base UI (`@base-ui/react`), TanStack Router (file-based), TanStack Query, `clsx` + `tailwind-merge` (via `cn()`), `lucide-react`, `zod`, Vitest, `@modyfi/vite-plugin-yaml` for UI copy. Run `pnpm check` (typecheck, lint, format check) from `web/` before finishing a task.

- Import from this app's `src` with the `@/` alias. Shared code comes from `@status-web/ui` (tokens, primitives, `cn()`, status components, `IncidentMarkdown`) and `@status-web/api-types` (zod schemas for both APIs).
- **No chart library.** Small charts (response-time sparklines, uptime bars) are plain SVG components in `@status-web/ui` that use the color tokens. Ask the owner before adding any charting, table or date library. Long-term metrics belong in Grafana if the cluster has it; link to it, do not rebuild it.

## Development and verification

- `pnpm install`, then `pnpm --filter internal dev` from `web/`. By default the dev server serves fixtures from `src/mocks/` at `/api/v1/…` and a fake SSE stream that emits invalidations on a timer, so no backend, cluster or login is needed. Fixtures cover a NotReady node, a CrashLoopBackOff workload, a failing health check, warning events, an open incident and scheduled maintenance. Switch fixtures with `?mock=<name>`.
- `pnpm --filter internal dev:api` proxies `/api/` to a local `internal-api` (default `http://localhost:8082`, override with `STATUS_INTERNAL_API_PROXY`). Run the backend with `--auth=dev` (fixed development identity, binds to `127.0.0.1` only); there is no Cloudflare Access locally.
- `pnpm check`, `pnpm test` and `pnpm --filter internal build` must work offline and without a backend.
- Do not install or switch toolchains to resolve check failures without the owner's authorization. Report unavailable checks instead.

## Project map

```
web/apps/internal/
├── src/content/     # site.yaml: every UI string, nav, thresholds (see User-facing content)
├── src/lib/         # api.ts (fetchers, query options, mutations), stream.ts (SSE client),
│                    #   format.ts (ages, bytes, CPU, dates), filters.ts (search-param schemas)
├── src/components/  # layout/ (sidebar, top bar, connection indicator, page shell),
│                    #   sections/ (one per page), tables/, incident-editor/
├── src/routes/      # file-based routes (see Pages and routes)
├── src/mocks/       # API fixtures and the fake SSE stream
├── src/test/        # Vitest: harness.tsx renders the real route tree against the fixtures
│                    #   with a fake fetch and EventSource; one file per testing area below
├── Dockerfile, nginx.conf
└── vite.config.ts
```

- Anything the public page also uses (status vocabulary, `StatusBadge`, `UptimeBar`, `IncidentMarkdown`, `Terminal`, tokens) lives in `@status-web/ui` and is never copied here. The incident editor's preview must render exactly what the public page will show, which is why `IncidentMarkdown` is shared.
- `src/index.css` imports the shared tokens and keeps `@source "../../../packages/ui/src";`.

## Authentication and access

Login is handled by **Cloudflare Access** (Cloudflare Zero Trust). Traffic already reaches the cluster through Cloudflare Tunnel, so Access sits in front of the internal host and nobody reaches the app or the API without signing in.

**Cloudflare side** (configured in the Cloudflare dashboard, not in this repository):

- One self-hosted Access application covering the whole internal host, `ops.wowkfccc.link`, including `/api/`.
- One Allow policy: only the owner's email. Login methods (one-time PIN, GitHub) and the session duration are set there too.
- Never add a Bypass or Service Auth policy for this host without the owner's approval.
- The application's **AUD tag** and the team domain (`<team>.cloudflareaccess.com`) go into the backend's deployment config. They are identifiers, not secrets, but they still live in the GitOps repository, not here.

**Backend side** (`internal-api`; details belong in the backend guide):

- **Every request is verified, even though Access is in front.** Cloudflare Access protects the hostname, not the Service: anything inside the cluster, or a misrouted Traefik rule, could reach `internal-api` directly. The backend therefore checks the `Cf-Access-Jwt-Assertion` header on every request: signature against the team's JWKS (`https://<team>.cloudflareaccess.com/cdn-cgi/access/certs`, cached and refreshed when an unknown `kid` appears), `aud` equals the AUD tag, `iss` equals the team domain, `exp` and `nbf` are valid, and `email` is in the allowlist. Anything else gets `401` with a JSON body. Use the header, not the `CF_Authorization` cookie.
- Configuration: `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `ALLOWED_EMAILS`. If any is missing in production mode, the backend refuses to start; it never falls back to "no auth".
- Development: a separate `--auth=dev` mode injects a fixed development identity, only binds to `127.0.0.1`, and cannot be combined with production mode.
- A NetworkPolicy lets only Traefik reach `internal-api` and this app's nginx, as a second layer.

**Front end side:**

- The app has no login form, no tokens, and stores nothing about the session. It never decides whether someone is allowed; the backend does.
- `GET me` returns `{ email }`. The top bar shows it with a sign-out link to `/cdn-cgi/access/logout` (Cloudflare's endpoint on the same host). That link is the one allowed root-relative `href`, since it is not an app route; keep it in `site.yaml` as `auth.logoutPath`.
- **Expired sessions.** When the Access session expires, Cloudflare answers API calls with a redirect to its login page on another origin. All fetches in `src/lib/api.ts` use `redirect: "manual"`, so that shows up as an `opaqueredirect` response instead of a CORS error. An `opaqueredirect`, a `401`, a `403`, or an HTML response where JSON was expected all mean "signed out": show `ui.auth.expired` once with a button that reloads the page, so Access can run its login. Do not retry in a loop.
- `EventSource` cannot report why it failed. After three failed reconnects in a row, call `GET me`; if that reports signed out, show `ui.auth.expired` and stop reconnecting.

## API contract

`internal-api` owns the API; `@status-web/api-types` mirrors it in zod under `internal/`. Change the schema and the backend together. All paths are relative to `/api/v1/` (same origin). Draft:

| Endpoint                                  | Returns                                                                                                              |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `GET me`                                  | The signed-in email (`{ email }`); also used to check whether the Access session is still valid                      |
| `GET overview`                            | Node and workload counts by state, failing checks, warning events in the last hour, k3s version, collector heartbeat |
| `GET nodes`, `GET nodes/<name>`           | Conditions, roles, versions, capacity and allocatable, CPU and memory usage (metrics-server), pods on the node       |
| `GET workloads?namespace=&kind=&state=`   | Deployments, StatefulSets, DaemonSets: desired, ready, available, restarts, images, state                            |
| `GET workloads/<kind>/<namespace>/<name>` | One workload: conditions, pods (phase, restarts, last termination reason, node), recent events, linked services      |
| `GET events?type=&namespace=&since=`      | Kubernetes events, newest first, cursor paging                                                                       |
| `GET checks`, `GET checks/<id>`           | Health checks: target, interval, last result, error text, response-time history, 90-day days (same shape as public)  |
| `GET services`                            | Logical services from `services.yaml` and discovery, components, status, website URL, public and discovered flags    |
| `GET incidents`, `GET incidents/<id>`     | Incidents and maintenance, including drafts                                                                          |
| `POST incidents`, `PATCH incidents/<id>`  | Create or edit an incident or maintenance (title, impact, affected services, schedule, published flag)               |
| `POST incidents/<id>/updates`             | Add a timeline update (state, bilingual Markdown body)                                                               |
| `GET stream`                              | Server-Sent Events, see [Live updates](#live-updates)                                                                |

Rules:

- Parse every response with zod; a response that fails to parse is a failed request.
- Fetchers, query options and mutations live in `src/lib/api.ts`. Components never call `fetch`.
- **The dashboard is read-only toward the cluster.** It never restarts, scales, deletes, cordons, execs, port-forwards or edits anything in Kubernetes, and the backend has no endpoint for it. Pod logs are also out of scope. Ask the owner before proposing any of these.
- **Secrets are never shown.** The collector's ClusterRole has no access to Secrets or ConfigMaps, and no endpoint returns environment variables, mounted files or annotations that may hold credentials. The collector reads only `status.wowkfccc.link/` annotations, for service discovery.
- The only writes are incidents and maintenance, stored in the Status-Web database. Mutating requests send `Content-Type: application/json`; the backend also checks `Origin`. Never use `GET` for a write.

## Live updates

- One `EventSource` to `GET stream` for the whole app, opened in `src/lib/stream.ts` and shared through context.
- Messages are **invalidation hints, not data**: `{ "topic": "nodes" | "workloads" | "events" | "checks" | "incidents" | "overview", "keys"?: string[] }`. The client calls `queryClient.invalidateQueries` for the matching query keys; data always comes from the REST endpoints, so a missed message only delays an update.
- As a safety net, every query also refetches every 60 seconds while the tab is visible.
- The backend sends a hint only when that topic's data changed (it compares fingerprints every 5 seconds); the first message on a new connection is a `: connected` comment, not a hint.
- The backend ends each connection about once a minute (sooner if the Access assertion expires) so the login is re-checked. It announces this with `event: reconnect`; the client reopens at once, keeps the `live` state and does not invalidate anything.
- After a failed connection, reconnect with exponential backoff (1 s up to 30 s). After such a reconnect, invalidate everything.
- The **connection indicator** in the top bar shows `live`, `reconnecting` or `offline` (icon plus label from `ui.connection`), and the time of the last successful update.

## Showing state honestly

The same rule as the public page applies: **never show a healthy state without data that says so.**

- Loading shows a loading state, not a green badge. A failed request with no data shows the error and a retry button.
- If the stream is offline or the last update is older than `site.yaml` `staleAfterSeconds` (default 120), the top bar shows the stale warning and every "healthy" summary card shows the stale marker.
- The collector heartbeat from `overview` matters more than the browser's connection: if the collector has not reported for `collectorStaleSeconds` (default 120), the overview shows `ui.overview.collectorDown` at the top, in `red`, because every other number on the page is then old.
- Counts that the backend could not compute (for example metrics-server is missing) show `ui.common.unavailable`, never `0`.

## Language

- This dashboard is for the owner, so the UI is **Traditional Chinese only**: no `/$lang/` routes, no language switcher, `<html lang="zh-TW">`. All copy still lives in `src/content/site.yaml` (plain strings, not the `{ en, zh-TW }` form), so a second language can be added later without touching components.
- Kubernetes terms stay in English where that is what the owner reads in `kubectl` (Pod, Node, Deployment, CrashLoopBackOff, Ready). Resource names, namespaces, images and event messages are shown exactly as the API returns them, in `font-mono`.
- API values that are `Localized` (service names, incident titles) resolve to `zh-TW`, falling back to `en`.
- Dates and numbers use `Intl` with `zh-TW` and the browser's time zone. Ages are short and kubectl-like (`45s`, `12m`, `3h`, `5d`) with the absolute time in a `Tooltip`.

## Pages and routes

This is a single-page app behind a login, so routes may use dynamic segments. Filters, sorting and selected tabs live in validated search params (`validateSearch` with zod schemas from `src/lib/filters.ts`), so every view can be bookmarked.

| Page          | Route                                               | Content                                                                                                    |
| ------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Overview      | `/`                                                 | Summary cards, a "needs attention" list, a preview of what the public page shows right now                 |
| Nodes         | `/nodes/`, `/nodes/$name/`                          | Node table; node detail with conditions, usage meters and its pods                                         |
| Workloads     | `/workloads/`, `/workloads/$kind/$namespace/$name/` | Workload table filtered by namespace, kind and state; workload detail with pods and events                 |
| Events        | `/events/`                                          | Event table, warnings first by default, filtered by type, namespace and time                               |
| Health checks | `/checks/`, `/checks/$id/`                          | Check table; check detail with response-time sparkline, recent failures with error text, 90-day uptime bar |
| Services      | `/services/`                                        | Logical services, components, visibility and source (read-only; edited in Git: `services.yaml` or labels)  |
| Incidents     | `/incidents/`, `/incidents/new/`, `/incidents/$id/` | Incidents and maintenance list (drafts included), the editor, and the timeline with new updates            |

- Router: `trailingSlash: "always"`; every `to` ends with `/`. Each route renders one section component.
- Unknown paths and unknown resources (a node that no longer exists) show the not-found page with a link back to the list.
- Every page has one `<h1>` (the page name, or the resource name on detail pages) and a breadcrumb on detail pages.

### Overview

1. **Summary cards** in one row (corner rule: outer `xl`, inner `sm`): nodes ready `x / y`, workloads healthy `x / y`, failing checks, warnings in the last hour. Each card links to its filtered list.
2. **Needs attention**: one list, worst first, of NotReady nodes, workloads with unavailable replicas or CrashLoopBackOff, failing checks and open incidents. Empty state: `ui.overview.allClear`, shown only when every source loaded and is fresh.
3. **Public status preview**: the overall status and service list exactly as `public-api` currently returns it, with a link to `https://status.wowkfccc.link`. It reads the public summary through `internal-api` (`GET services`), not from the public host.

### Incident editor

- Built with Base UI `Form`, `Field`, `Input`, `Select`, `Checkbox` (affected services) and `Tabs`. Validation uses the shared zod schema; errors show under each field from `ui.incidents.errors`.
- Title and each update body have **English and Traditional Chinese** fields in `Tabs`. Only one language is required; the public page falls back to the other.
- Each body has a Write / Preview toggle; Preview renders with the shared `IncidentMarkdown`, so it matches the public page.
- **Publishing is explicit.** New incidents are drafts. Publishing, resolving, and posting an update to a published incident each go through a Base UI `AlertDialog` that says what the public will see. Drafts never appear on the public page.
- Unsaved changes are kept if the owner navigates away by mistake: block navigation with TanStack Router's `useBlocker` and a confirm `AlertDialog`.
- Success shows a `Toast`; a failed save keeps the form filled and shows the error.

## Tables and data density

- Tables are semantic `<table>` elements styled with tokens; they are not interactive widgets. Sorting uses a `Button` in the column header with `aria-sort` on the `<th>`. Row links are a `<Link>` on the name cell, not a clickable row.
- On narrow screens tables scroll horizontally inside their container; the page itself never scrolls sideways. The first column stays visible (`sticky`).
- Numbers, names, images and ages use `font-mono` and are right-aligned when they are quantities.
- Usage (CPU, memory) uses Base UI `Meter` with a label and value; above `site.yaml` `thresholds` it turns `yellow`, then `red`, with the label still showing the number.
- Long lists use the API cursor with a "load more" `Button`. No infinite scroll.

## Base UI is a hard requirement

Same rule as the public page and Personal Web: every interactive element is built on `@base-ui/react` through a primitive in `@status-web/ui`, read the version-matched docs in `node_modules/@base-ui/react/docs/react/components/<name>.md` first, and add no other UI library.

| Need                                    | Use                                                    |
| --------------------------------------- | ------------------------------------------------------ |
| Buttons, sort headers, retry, load more | `Button`                                               |
| Filters (namespace, kind, state, type)  | `Select`, `ToggleGroup`                                |
| Name search                             | `Field` + `Input`                                      |
| Incident form                           | `Form`, `Field`, `Input`, `Select`, `Checkbox`, `Tabs` |
| Publish, resolve, discard confirmations | `AlertDialog`                                          |
| Saved and error feedback                | `Toast`                                                |
| Absolute times, truncated names         | `Tooltip`                                              |
| CPU and memory usage                    | `Meter`                                                |
| Uptime bar                              | `Toolbar` + `Tooltip` (shared)                         |
| Collapsing conditions, older updates    | `Collapsible`                                          |
| Mobile navigation                       | `Menu` or `Dialog` (drawer)                            |

## Layout and styling

- Same tokens, fonts, focus ring and visual language as the public page (terminal vocabulary, 1px `rule` borders, small radii, no shadows, dark only). **No arbitrary Tailwind values.** New tokens follow the procedure in Personal Web's guide and are added to the shared `tokens.css`, the tailwind-merge config in `@status-web/ui`, and the table below.
- Layout: a left sidebar with the page links (icons plus labels) from `md` up, collapsing to a top bar with a menu on phones. Content sits in a `max-w-dashboard` column with the same gutter on every page.
- Density: tables and data use `text-body` and `text-caption`; page titles use `text-h1`, not `text-display`. Accent colors are only for state.
- Status colors and icons come from the shared status vocabulary. Kubernetes states map to it in `@status-web/ui` (`k8s-status.ts`): Ready / Running / Available → `operational`; Progressing or partly available → `degraded`; NotReady, CrashLoopBackOff, Failed, no available replicas → `major_outage`; Unknown or missing data → `unknown`.
- Motion: none, except the connection indicator's dot, which stops under `prefers-reduced-motion`.

Tokens added for this app (keep this table in sync):

| Token             | Desktop | Mobile | Use                        |
| ----------------- | ------- | ------ | -------------------------- |
| `max-w-dashboard` | 1280    | 1280   | Dashboard content column   |
| `w-sidebar`       | 224     | —      | Sidebar width from `md` up |

## Accessibility

- Keyboard access and the focus ring everywhere; WCAG AA contrast, including `yellow` and `red` text on `surface`.
- Landmarks: `nav` for the sidebar, `main` for the page. A "skip to content" link comes first.
- Never rely on color alone: every state has an icon and a label.
- Live updates do not move focus or the scroll position. Only a change in the collector or connection state is announced (`aria-live="polite"`); table refreshes are silent.

## Security and privacy

- This app shows sensitive information about the owner's infrastructure. Every API response and the HTML are served with `Cache-Control: no-store`; Cloudflare must not cache the internal host.
- `<meta name="robots" content="noindex, nofollow">` and a `robots.txt` that disallows everything.
- Content Security Policy as a `<meta>` tag: `default-src 'self'`, `connect-src 'self'`, no `frame-src`, no inline scripts.
- No analytics, trackers, third-party scripts, fonts or requests. No `localStorage` except remembered table filters, wrapped in `try/catch`.
- Never log or display the Access JWT, the `CF_Authorization` cookie or any other token; the signed-in email from `GET me` is the only identity shown. Never add a "public" or unauthenticated mode.
- Event messages and check errors come from the cluster and are shown as plain text, never as HTML or Markdown.

## Production deployment

- The app is a static SPA build in `nginx-unprivileged` (port 8080) with a single-page-app fallback (`try_files $uri /index.html`); nothing is prerendered.
- Traffic: Cloudflare Tunnel → Cloudflare Access (see [Authentication and access](#authentication-and-access)) → Traefik → `/api/` to `internal-api`, everything else to this app's nginx, on the internal host, `ops.wowkfccc.link`.
- CI builds `ghcr.io/<owner>/status-internal:<short-sha>` (amd64 and arm64) after `pnpm check`, `pnpm test` and the build, then pins the digest in the GitOps repository (`Charlene-HSU/gitops-kubernetes-platform`, path `apps/status/`), like the public app.

## Testing

Vitest, offline, against `src/mocks/` fixtures:

- Every fixture parses with the `@status-web/api-types` internal schemas.
- Kubernetes state mapping: every state in the fixtures maps to a status with an icon and label.
- Formatting: ages, bytes, CPU millicores, percentages, `zh-TW` dates.
- Honest state: loading, error with no data, stale stream, collector down, and metrics unavailable each render the right warning; "all clear" only shows when every source is fresh.
- Stream client: an invalidation message invalidates the right query keys; reconnect backs off and invalidates everything.
- Incident editor: validation, draft vs. publish, the confirmation dialog, the unsaved-changes blocker, and that Preview uses `IncidentMarkdown`.
- Auth handling: an `opaqueredirect`, `401`, `403` and an HTML response all show `ui.auth.expired` once, without retry loops; three failed stream reconnects trigger the `GET me` check.
- Code guardrails shared with the public app: no arbitrary Tailwind values, no reset classes, no raw interactive elements outside primitives, no `import * as` from `lucide-react`, no third-party scripts, no `dangerouslySetInnerHTML`.

## Not in scope (ask the owner first)

Any action on the cluster (restart, scale, delete, cordon, exec, logs); reading Secrets or ConfigMaps; editing `services.yaml` from the UI; alert rules and notification settings (handled by the backend's config for now); multi-user accounts and roles; a chart or table library; a light theme.

## Definition of done

- `pnpm check` and `pnpm test` pass; `pnpm --filter internal build` succeeds when routes or build config changed.
- Every new string is in `site.yaml`.
- No arbitrary Tailwind values, hardcoded copy, root-relative URLs or hand-rolled interactive controls.
- Nothing in this app can change the cluster, and no healthy state is shown without fresh data.
- `src/routeTree.gen.ts` is regenerated and committed if routes changed.
- This guide is updated when conventions or structure change.
