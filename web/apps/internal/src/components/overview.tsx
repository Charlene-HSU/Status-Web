import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { StatusBadge, k8sStatus } from "@status-web/ui";
import {
  checksQuery,
  incidentsQuery,
  nodesQuery,
  overviewQuery,
  servicesQuery,
  workloadsQuery,
} from "../lib/api";
import { localized, site, text } from "../lib/content";
import { age } from "../lib/format";
import { useConnection, useNow } from "./layout";
import { QueryState } from "./common";
export function collectorDown(heartbeat: string | null | undefined, now: number) {
  return !heartbeat || now - Date.parse(heartbeat) > site.collectorStaleSeconds * 1000;
}
export function Overview() {
  const overview = useQuery(overviewQuery);
  const nodes = useQuery(nodesQuery);
  const workloads = useQuery(workloadsQuery);
  const checks = useQuery(checksQuery);
  const incidents = useQuery(incidentsQuery);
  const services = useQuery(servicesQuery);
  const connection = useConnection();
  const now = useNow();
  const old = collectorDown(overview.data?.heartbeat, now);
  const stale =
    old ||
    connection.state !== "live" ||
    !connection.lastUpdate ||
    now - connection.lastUpdate > site.staleAfterSeconds * 1000;
  const attention = [
    ...(nodes.data ?? [])
      .filter((n) => k8sStatus(n.state) !== "operational")
      .map((n) => ({
        key: n.name,
        node: (
          <Link to="/nodes/$name/" params={{ name: n.name }}>
            {n.name}
          </Link>
        ),
        status: k8sStatus(n.state),
        label: n.state,
      })),
    ...(workloads.data ?? [])
      .filter((w) => k8sStatus(w.state) !== "operational")
      .map((w) => ({
        key: `${w.namespace}/${w.name}`,
        node: (
          <Link
            to="/workloads/$kind/$namespace/$name/"
            params={{ kind: w.kind, namespace: w.namespace, name: w.name }}
          >
            {w.namespace}/{w.name}
          </Link>
        ),
        status: k8sStatus(w.state),
        label: w.state,
      })),
    ...(checks.data ?? [])
      .filter((c) => c.status !== "operational")
      .map((c) => ({
        key: c.id,
        node: (
          <Link to="/checks/$id/" params={{ id: c.id }}>
            {localized(c.name)}
          </Link>
        ),
        status: c.status,
        label: text(c.status),
      })),
    ...(incidents.data?.items ?? [])
      .filter((i) => !["resolved", "completed", "scheduled"].includes(i.state))
      .map((i) => ({
        key: i.id,
        node: (
          <Link to="/incidents/$id/" params={{ id: i.id }}>
            {localized(i.title)}
          </Link>
        ),
        status: "degraded" as const,
        label: text(i.state),
      })),
  ];
  const sources = [overview, nodes, workloads, checks, incidents, services];
  const complete = sources.every((s) => s.isSuccess && !s.isError);
  return (
    <>
      <h1 className="text-h1">{text("overview")}</h1>
      <QueryState
        pending={overview.isPending}
        error={overview.error}
        retry={() => void overview.refetch()}
      />
      {overview.data && old && (
        <p className="rounded-md border border-red p-4 text-red" role="alert">
          {text("collectorDown")}
        </p>
      )}
      <div className="grid gap-1 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            to: "/nodes/",
            label: "nodesReady",
            value:
              overview.data?.nodesReady == null
                ? null
                : `${overview.data.nodesReady} / ${overview.data.nodesTotal}`,
          },
          {
            to: "/workloads/",
            label: "workloadsHealthy",
            value:
              overview.data?.workloadsHealthy == null
                ? null
                : `${overview.data.workloadsHealthy} / ${overview.data.workloadsTotal}`,
          },
          { to: "/checks/", label: "failingChecks", value: overview.data?.failingChecks },
          { to: "/events/", label: "warningEvents", value: overview.data?.warningEvents },
        ].map((card) => (
          <Link
            key={card.label}
            to={card.to}
            className="flex flex-col gap-3 rounded-sm border border-rule bg-surface p-5 first:rounded-l-xl last:rounded-r-xl"
          >
            <span className="text-body text-gray">{text(card.label)}</span>
            <span className="font-mono text-h1">{card.value ?? text("unavailable")}</span>
            {stale && <span className="text-caption text-yellow">{text("stale")}</span>}
          </Link>
        ))}
      </div>
      <div className="flex flex-wrap gap-6 font-mono text-caption text-gray">
        <span>
          {text("version")}: {overview.data?.k3sVersion ?? text("unavailable")}
        </span>
        <span>
          {text("heartbeat")}: {age(overview.data?.heartbeat ?? null, now)}
        </span>
      </div>
      <section className="flex flex-col gap-4">
        <h2 className="text-h2">{text("attention")}</h2>
        {!complete && (
          <p className="text-body text-yellow">
            {sources.some((s) => s.isError) ? text("error") : text("loading")}
          </p>
        )}
        {attention.length ? (
          <ul className="divide-y divide-rule rounded-lg border border-rule bg-surface">
            {attention.map((item) => (
              <li
                key={item.key}
                className="flex flex-wrap justify-between gap-3 p-4 font-mono text-body"
              >
                {item.node}
                <StatusBadge status={item.status} label={item.label} />
              </li>
            ))}
          </ul>
        ) : (
          complete && !stale && <p className="text-body text-green">{text("allClear")}</p>
        )}
      </section>
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap justify-between gap-3">
          <h2 className="text-h2">{text("publicPreview")}</h2>
          <a href={site.meta.publicUrl} className="text-body text-blue underline">
            {text("publicLink")}
          </a>
        </div>
        <QueryState
          pending={services.isPending}
          error={services.error}
          retry={() => void services.refetch()}
        />
        {services.data && (
          <div className="flex flex-col gap-4 rounded-lg border border-rule bg-surface p-5">
            <StatusBadge
              status={services.data.summary.overall}
              label={text(services.data.summary.overall)}
            />
            {services.data.summary.groups
              .flatMap((g) => g.services)
              .map((s) => (
                <div key={s.id} className="flex flex-wrap justify-between gap-3 text-body">
                  <span>{localized(s.name)}</span>
                  <StatusBadge status={s.status} label={text(s.status)} />
                </div>
              ))}
          </div>
        )}
      </section>
    </>
  );
}
