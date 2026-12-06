# AGENTS.md

Guidance for AI coding agents working anywhere in this repository. Status-Web monitors the services on the owner's self-hosted k3s cluster: a **public status page** at `https://status.wowkfccc.link` and an **internal dashboard** behind a login, both fed by one Go backend. README.md is the public introduction; keep implementation and operational details in the agent guides. `CLAUDE.md` is a symlink to this file.

> Status: this guide describes the target structure. Create files and scripts as the milestones land, and keep this guide in sync when the structure changes. Values marked **TBD** are not decided yet; ask the owner before picking one.

## Guides

Read the guide closest to the code you are changing. A deeper guide adds to this one and wins where they disagree.

| Path                 | Guide                                                                           |
| -------------------- | ------------------------------------------------------------------------------- |
| `/`                  | This file: architecture, repository rules                                       |
| `web/apps/public/`   | `AGENTS.md`: public status page (stack, design, API contract, deployment)       |
| `web/apps/internal/` | `AGENTS.md`: internal dashboard (live cluster view, incident back office, auth) |
| `backend/`           | **TBD**: Go backend                                                             |

The web apps reuse the stack, design tokens and conventions of the owner's personal site (`~/Desktop/Personal Web`, repository `Charlene-HSU/Personal-Website`). Borrow its rules and tokens, never its copy or personal content.

## Architecture

```
k3s cluster
  collector (1 replica)
    ├─ informers on Nodes, Pods, Deployments, Events   ← read-only ClusterRole
    ├─ metrics-server readings
    ├─ service discovery from status.wowkfccc.link/ workload annotations
    ├─ HTTP/TCP health checks from services.yaml and discovered services
    └─ writes current state and history to the database
  internal-api  ── live details + SSE ──> web/apps/internal  (behind login)
  public-api    ── aggregated status  ──> web/apps/public    (public)
```

- One Go binary, three roles selected by a flag. **Only `collector` has Kubernetes permissions.** `public-api` and `internal-api` run with a ServiceAccount that has no RBAC bindings.
- `public-api` returns only what its API contract defines (see `web/apps/public/AGENTS.md`): logical service names, statuses, uptime and incidents. Never namespaces, pod or node names, IPs, image tags or raw check errors.
- Logical services are defined in a `services.yaml` (ConfigMap in production) that maps a public name to Kubernetes workloads, health checks and an optional `https://` website `url`. Groups exist only there.
- A Deployment, StatefulSet or DaemonSet can also register itself with the label `status.wowkfccc.link/enabled: "true"` and `status.wowkfccc.link/` annotations (see `deploy/README.md`). The collector reads only that prefix, merges the result into `services.yaml` (which wins on any id clash), and stores the discovered services in the database so the APIs, which have no Kubernetes access, serve them. Discovered services are validated again whenever they are read.
- Database: SQLite for the first milestones; **TBD** whether to move to Postgres.
- Login for the internal dashboard: **Cloudflare Access** in front of the internal host, and `internal-api` verifies the Access JWT on every request (see `web/apps/internal/AGENTS.md`).

## Repository layout

- `backend/`: Go module (`cmd/status-web`, `internal/…`).
- `web/`: pnpm workspace root (`pnpm-workspace.yaml`, `.prettierignore`). `packages/ui` (tokens, primitives, status components), `packages/api-types` (zod schemas), `apps/public`, `apps/internal`, and `tests/` (workspace-wide code guardrails and `site.yaml` content checks, run by `pnpm test`).
- `deploy/dev/`: k3d cluster config and an example `services.yaml` for local development.
- Repository root: `.gitignore`, `.gitattributes`, `.editorconfig`, `.nvmrc` (Node 22), `.prettierrc` (shared by every package), `LICENSE` (MIT).

## Repository rules

- **pnpm only** for JavaScript (npm, yarn and bun are blocked). Run web commands from `web/`.
- **No secrets in the repository.** `.env*` files, kubeconfigs, keys and SQLite databases are ignored; commit only `*.example` files. Production secrets live in the cluster, never here or in the GitOps repository in plain text.
- Formatting: Prettier (`.prettierrc`) for web code and Markdown, `gofmt` for Go. `.editorconfig` covers the rest.
- Commit messages follow Conventional Commits with a scope: `feat(public): …`, `fix(backend): …`, `chore(repo): …`, `docs(public): …`.
- Do not install or switch toolchains to resolve check failures without the owner's authorization. Report unavailable checks instead.

## Deployment

- Production runs on the owner's home k3s cluster behind Cloudflare Tunnel (TLS ends at Cloudflare). Public host: `status.wowkfccc.link` (`/api/` → `public-api`, everything else → the public app's nginx). Internal host: `ops.wowkfccc.link` (`/api/` → `internal-api`, everything else → the internal app's nginx), behind Cloudflare Access and never cached by Cloudflare.
- Images are published to `ghcr.io` (amd64 and arm64). Manifests live in the GitOps repository `Charlene-HSU/gitops-kubernetes-platform` at `apps/status/`, deployed by Argo CD. CI pins image digests there, as the personal site does.
- GitHub repository for this project: `Charlene-HSU/Status-Web`.

## Definition of done

- The checks of every package you touched pass (`pnpm check` and `pnpm test` in `web/`; `go vet` and `go test ./...` in `backend/` once it exists).
- Nothing outside a public API contract reaches the public app.
- The relevant agent guide is updated when conventions or structure change.
