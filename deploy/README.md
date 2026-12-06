# Running Status-Web

From `backend/`, start each role in a separate terminal with Go 1.27. The default config is `../deploy/dev/services.yaml`. Each process shares `data/status.db`.

```sh
go run ./cmd/status-web --role public-api
go run ./cmd/status-web --role internal-api --auth dev
go run ./cmd/status-web --role collector --kubeconfig /path/to/read-only.kubeconfig
```

From `web/`, run `pnpm --filter public dev:api` or `pnpm --filter internal dev:api`. Open the internal app at `http://127.0.0.1:5174` so writes use the allowed local origin. Fixture mode is the default for both apps. The collector uses in-cluster credentials when no kubeconfig is supplied. The example check target uses cluster DNS and should run inside the cluster.

For a disposable cluster run `k3d cluster create --config deploy/dev/k3d.yaml`. Select that cluster before applying `deploy/dev/rbac.yaml`. Run the collector under `status-collector` and the APIs under `status-api`. An example target can be created with `kubectl create deployment example-web --image=nginx:stable-alpine` and `kubectl expose deployment example-web --port=80`.

## Service discovery

A workload can add itself to the status page without a change to `services.yaml`. Add the label and annotations to a Deployment, StatefulSet or DaemonSet in the GitOps repository:

```yaml
metadata:
  labels:
    status.wowkfccc.link/enabled: "true"
  annotations:
    status.wowkfccc.link/name: Blog
    status.wowkfccc.link/name-zh-tw: 部落格
    status.wowkfccc.link/group: web
    status.wowkfccc.link/url: https://blog.wowkfccc.link
    status.wowkfccc.link/check: http://blog.web.svc.cluster.local/healthz
```

| Annotation                         | Required | Meaning                                                                    |
| ---------------------------------- | -------- | -------------------------------------------------------------------------- |
| `name`, `name-zh-tw`               | `name`   | Public name; without `name-zh-tw` both languages show `name`               |
| `group`                            | yes      | A group id from `services.yaml`                                            |
| `id`                               | no       | Service id; defaults to the workload name                                  |
| `description`, `description-zh-tw` | no       | Tooltip text on the status page                                            |
| `url`                              | no       | The service's website, linked from its name; must be `https://`            |
| `public`                           | no       | `true` (default) or `false` to show it only on the internal dashboard      |
| `check`, `check-interval`          | no       | Health check: an `http(s)://` URL or `host:port` for TCP; interval seconds |

The collector picks changes up within 15 seconds and starts or stops the health check. The workload's own state always counts toward the service status. When the workload is deleted or the label removed, the service leaves the page, and its history stays in the database. Invalid annotations or an id already used in `services.yaml` skip the service, and the collector logs the reason once. Anyone who can edit workloads can publish a name and link and make the collector probe a target, so keep write access to the cluster limited to the owner.

## Production

The image workflow in `Charlene-HSU/Status-Web` builds amd64 and arm64 images and supplies digest pins. With a `GITOPS_TOKEN` scoped to the GitOps repository, it updates the kustomization in `Charlene-HSU/gitops-kubernetes-platform/apps/status/`. Keep the production manifests and real service mapping there. Use one collector replica and mount the SQLite volume on the same node for all three roles. Bind the APIs to their container interfaces with `--listen=:8081` or `--listen=:8082`. Supply `--production`, `--services`, and `--db` explicitly.

Route `status.wowkfccc.link/api/` to the public API and remaining paths to the public nginx service. Protect the entire `ops.wowkfccc.link` host with an owner-only Cloudflare Access application. Route its API to the internal API and its other paths to internal nginx. Disable caching for this host and restrict internal ingress to Traefik using NetworkPolicy. Configure `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, and `ALLOWED_EMAILS` on the internal API. Keep credentials in cluster secrets. Only the collector needs Kubernetes API permissions.
