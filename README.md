# Status-Web

Status monitoring for the services on my self-hosted k3s cluster.

- **Public status page**: [status.wowkfccc.link](https://status.wowkfccc.link). Overall status, each service's 90-day uptime, active incidents, scheduled maintenance and the incident history. Bilingual (English / 繁體中文).
- **Internal dashboard**: live cluster view (nodes, workloads, events, health checks) behind a login. Not public.

The look follows my personal site, [wowkfccc.link](https://wowkfccc.link).

> Status: early. The repository holds the plan and agent guides; code lands milestone by milestone.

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

The dev server uses built-in fixtures, so no backend or cluster is needed.

## License

[MIT](LICENSE)
