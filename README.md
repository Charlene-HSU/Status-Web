# Status-Web

Status monitoring for the services on my self-hosted k3s cluster.

- **Public status page**: [status.wowkfccc.link](https://status.wowkfccc.link). Overall status, each service's 90-day uptime, active incidents, scheduled maintenance and the incident history. Bilingual (English / 繁體中文).
- **Internal dashboard** at `ops.wowkfccc.link`: live cluster view (nodes, workloads, events, health checks) behind a login. Not public.

The look follows my personal site, [wowkfccc.link](https://wowkfccc.link).

The public page reports the last collector observation. If observations stop, it marks the data stale.

## How it works

```
k3s cluster
  collector     watches the cluster (read-only RBAC), runs health checks, stores history
     │
     ├── internal-api ──> internal dashboard   (login required)
     └── public-api   ──> public status page   (no cluster access, public-safe data only)
```

One Go binary runs as all three roles. Only `collector` has Kubernetes permissions.

## Repository layout

| Path                      | What                                                      |
| ------------------------- | --------------------------------------------------------- |
| `backend/`                | Go backend (`collector`, `internal-api`, `public-api`)    |
| `web/packages/ui/`        | Shared design tokens and components                       |
| `web/packages/api-types/` | Shared API schemas (zod)                                  |
| `web/apps/public/`        | Public status page                                        |
| `web/apps/internal/`      | Internal dashboard                                        |
| `deploy/`                 | Local development cluster (k3d) and example configuration |

Production manifests live in a separate GitOps repository and are deployed by Argo CD.

## Quick start (web)

Requires Node 22 and pnpm.

```bash
cd web
pnpm install
pnpm --filter public dev
```

The dev server uses built-in fixtures, so no backend or cluster is needed. Open the printed local URL. Use `pnpm --filter internal dev` for the dashboard. On the public page, try `/en/?mock=incident` or `/zh-TW/?mock=stale`.

Run `pnpm check`, `pnpm test`, and `pnpm build` from `web/`. For the backend, run `go vet ./...` and `go test ./...` from `backend/`. See [local development and deployment](deploy/README.md) for API mode and cluster configuration.

## License

[MIT](LICENSE)
