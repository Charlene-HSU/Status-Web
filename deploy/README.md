# Running Status-Web

From `backend/`, start each role in a separate terminal with Go 1.27. The default config is `../deploy/dev/services.yaml`. Each process shares `data/status.db`.

```sh
go run ./cmd/status-web --role public-api
go run ./cmd/status-web --role internal-api --auth dev
go run ./cmd/status-web --role collector --kubeconfig /path/to/read-only.kubeconfig
```

From `web/`, run `pnpm --filter public dev:api` or `pnpm --filter internal dev:api`. Open the internal app at `http://127.0.0.1:5174` so writes use the allowed local origin. Fixture mode is the default for both apps. The collector uses in-cluster credentials when no kubeconfig is supplied. The example check target uses cluster DNS and should run inside the cluster.

For a disposable cluster run `k3d cluster create --config deploy/dev/k3d.yaml`. Select that cluster before applying `deploy/dev/rbac.yaml`. Run the collector under `status-collector` and the APIs under `status-api`. An example target can be created with `kubectl create deployment example-web --image=nginx:stable-alpine` and `kubectl expose deployment example-web --port=80`.

## Production

The image workflow in `Charlene-HSU/Status-Web` builds amd64 and arm64 images and supplies digest pins. With a `GITOPS_TOKEN` scoped to the GitOps repository, it updates the kustomization in `Charlene-HSU/gitops-kubernetes-platform/apps/status/`. Keep the production manifests and real service mapping there. Use one collector replica and mount the SQLite volume on the same node for all three roles. Bind the APIs to their container interfaces with `--listen=:8081` or `--listen=:8082`. Supply `--production`, `--services`, and `--db` explicitly.

Route `status.wowkfccc.link/api/` to the public API and remaining paths to the public nginx service. Protect the entire `ops.wowkfccc.link` host with an owner-only Cloudflare Access application. Route its API to the internal API and its other paths to internal nginx. Disable caching for this host and restrict internal ingress to Traefik using NetworkPolicy. Configure `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, and `ALLOWED_EMAILS` on the internal API. Keep credentials in cluster secrets. Only the collector needs Kubernetes API permissions.
