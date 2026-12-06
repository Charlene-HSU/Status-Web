import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { eventPageSchema } from "@status-web/api-types/internal";
import { Button, Hint, Sparkline, StatusBadge, UptimeBar, UsageMeter } from "@status-web/ui";
import {
  checkQuery,
  checksQuery,
  nodeQuery,
  nodesQuery,
  request,
  servicesQuery,
  workloadQuery,
  workloadsQuery,
} from "../lib/api";
import { localized, site, template, text } from "../lib/content";
import { age, bytes, cpu, date, percentage } from "../lib/format";
import { DataTable, Empty, FiltersBar, K8sBadge, QueryState, matches, useFilters } from "./common";

function Conditions({ items }: { items: { type: string; status: string; reason: string }[] }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-h2">{text("conditions")}</h2>
      <DataTable headers={[text("type"), text("state"), text("reason")]}>
        {items.map((c) => (
          <tr key={c.type}>
            <td className="font-mono">{c.type}</td>
            <td>{c.status}</td>
            <td className="font-mono">{c.reason}</td>
          </tr>
        ))}
      </DataTable>
    </section>
  );
}
function Pods({
  items,
}: {
  items: {
    name: string;
    namespace: string;
    node: string;
    phase: string;
    restarts: number;
    reason: string;
  }[];
}) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-h2">{text("pods")}</h2>
      <DataTable
        headers={[
          text("name"),
          text("namespace"),
          text("node"),
          text("phase"),
          text("restarts"),
          text("reason"),
        ]}
      >
        {items.map((p) => (
          <tr key={`${p.namespace}/${p.name}`}>
            <td className="font-mono">{p.name}</td>
            <td className="font-mono">{p.namespace}</td>
            <td className="font-mono">{p.node}</td>
            <td>
              <K8sBadge state={p.phase} />
            </td>
            <td className="text-right font-mono">{p.restarts}</td>
            <td className="font-mono">{p.reason}</td>
          </tr>
        ))}
      </DataTable>
      {!items.length && <Empty />}
    </section>
  );
}
export function Nodes({ name }: { name?: string }) {
  return name ? <NodeDetail name={name} /> : <NodeList />;
}
function NodeList() {
  const query = useQuery(nodesQuery);
  const { search } = useFilters();
  const items = (query.data ?? [])
    .filter((n) => matches(n.name, search) && (!search.state || n.state === search.state))
    .sort((a, b) =>
      search.sort === "state" ? a.state.localeCompare(b.state) : a.name.localeCompare(b.name),
    );
  return (
    <>
      <h1 className="text-h1">{text("nodes")}</h1>
      <FiltersBar states={["Ready", "NotReady", "Unknown"]} />
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {!!items.length && (
        <DataTable
          headers={[text("name"), text("state"), text("roles"), text("cpu"), text("memory")]}
        >
          {items.map((n) => (
            <tr key={n.name}>
              <td>
                <Link to="/nodes/$name/" params={{ name: n.name }} className="font-mono text-blue">
                  {n.name}
                </Link>
              </td>
              <td>
                <K8sBadge state={n.state} />
              </td>
              <td className="font-mono">{n.roles.join(", ")}</td>
              <td className="text-right font-mono">{cpu(n.cpuUsage)}</td>
              <td className="text-right font-mono">{bytes(n.memoryUsage)}</td>
            </tr>
          ))}
        </DataTable>
      )}
      {query.isSuccess && !items.length && <Empty />}
    </>
  );
}
function NodeDetail({ name }: { name: string }) {
  const query = useQuery(nodeQuery(name));
  const node = query.data;
  return (
    <>
      <Link to="/nodes/" className="text-body text-blue underline">
        {text("nodes")}
      </Link>
      <h1 className="font-mono text-h1">{name}</h1>
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {node && (
        <>
          <K8sBadge state={node.state} />
          <p className="font-mono text-body text-gray">{node.kubeletVersion}</p>
          <div className="grid gap-6 rounded-lg border border-rule bg-surface p-6 sm:grid-cols-2">
            <UsageMeter
              label={text("cpu")}
              value={
                node.cpuUsage === null || !node.cpuCapacity
                  ? null
                  : (node.cpuUsage / node.cpuCapacity) * 100
              }
              {...site.thresholds}
              unavailable={text("unavailable")}
            />
            <UsageMeter
              label={text("memory")}
              value={
                node.memoryUsage === null || !node.memoryCapacity
                  ? null
                  : (node.memoryUsage / node.memoryCapacity) * 100
              }
              {...site.thresholds}
              unavailable={text("unavailable")}
            />
          </div>
          <Conditions items={node.conditions} />
          <Pods items={node.pods} />
        </>
      )}
    </>
  );
}
export function Workloads({
  resource,
}: {
  resource?: { kind: string; namespace: string; name: string };
}) {
  return resource ? <WorkloadDetail {...resource} /> : <WorkloadList />;
}
function WorkloadList() {
  const query = useQuery(workloadsQuery);
  const { search } = useFilters();
  const items = (query.data ?? [])
    .filter(
      (w) =>
        matches(w.name, search) &&
        (!search.namespace || w.namespace === search.namespace) &&
        (!search.kind || w.kind === search.kind) &&
        (!search.state || w.state === search.state),
    )
    .sort((a, b) =>
      search.sort === "state" ? a.state.localeCompare(b.state) : a.name.localeCompare(b.name),
    );
  return (
    <>
      <h1 className="text-h1">{text("workloads")}</h1>
      <FiltersBar
        namespaces={[...new Set(query.data?.map((w) => w.namespace))]}
        kinds={["Deployment", "StatefulSet", "DaemonSet"]}
        states={[...new Set(query.data?.map((w) => w.state))]}
      />
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {!!items.length && (
        <DataTable
          headers={[
            text("name"),
            text("namespace"),
            text("kind"),
            text("state"),
            text("replicas"),
            text("restarts"),
          ]}
        >
          {items.map((w) => (
            <tr key={`${w.kind}/${w.namespace}/${w.name}`}>
              <td>
                <Link
                  to="/workloads/$kind/$namespace/$name/"
                  params={{ kind: w.kind, namespace: w.namespace, name: w.name }}
                  className="font-mono text-blue"
                >
                  {w.name}
                </Link>
              </td>
              <td className="font-mono">{w.namespace}</td>
              <td className="font-mono">{w.kind}</td>
              <td>
                <K8sBadge state={w.state} />
              </td>
              <td className="text-right font-mono">
                {w.ready} / {w.desired}
              </td>
              <td className="text-right font-mono">{w.restarts}</td>
            </tr>
          ))}
        </DataTable>
      )}
      {query.isSuccess && !items.length && <Empty />}
    </>
  );
}
function WorkloadDetail({
  kind,
  namespace,
  name,
}: {
  kind: string;
  namespace: string;
  name: string;
}) {
  const query = useQuery(workloadQuery(kind, namespace, name));
  const w = query.data;
  return (
    <>
      <Link to="/workloads/" className="text-body text-blue underline">
        {text("workloads")}
      </Link>
      <h1 className="break-all font-mono text-h1">
        {namespace}/{name}
      </h1>
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {w && (
        <>
          <K8sBadge state={w.state} />
          <div className="flex flex-col gap-2 rounded-lg border border-rule bg-surface p-5 font-mono text-body">
            <p>
              {text("kind")}: {w.kind}
            </p>
            <p>
              {text("replicas")}: {w.ready} / {w.desired}
            </p>
            {w.images.map((image) => (
              <p key={image} className="break-all">
                {text("image")}: {image}
              </p>
            ))}
            <p>
              {text("services")}: {w.serviceIds.join(", ") || text("unavailable")}
            </p>
          </div>
          <Conditions items={w.conditions} />
          <Pods items={w.pods} />
          <section className="flex flex-col gap-4">
            <h2 className="text-h2">{text("events")}</h2>
            {w.events.map((e) => (
              <p key={e.id} className="font-mono text-body">
                {e.reason}: {e.message}
              </p>
            ))}
            {!w.events.length && <Empty />}
          </section>
        </>
      )}
    </>
  );
}
export function Events() {
  const { search } = useFilters();
  const params = new URLSearchParams();
  for (const key of ["namespace", "type", "since"] as const)
    if (search[key]) params.set(key, search[key]!);
  const query = useInfiniteQuery({
    queryKey: ["events", params.toString()],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const p = new URLSearchParams(params);
      if (pageParam) p.set("before", pageParam);
      return request(`events?${p}`, eventPageSchema, { signal });
    },
    getNextPageParam: (last) => last.next ?? undefined,
    refetchInterval: 60000,
    retry: false,
  });
  const items = (query.data?.pages.flatMap((p) => p.items) ?? [])
    .filter((e) => matches(`${e.involved} ${e.message}`, search))
    .sort((a, b) => (a.type === b.type ? b.at.localeCompare(a.at) : a.type === "Warning" ? -1 : 1));
  return (
    <>
      <h1 className="text-h1">{text("events")}</h1>
      <FiltersBar
        namespaces={[...new Set(query.data?.pages.flatMap((p) => p.items.map((e) => e.namespace)))]}
        eventTypes
      />
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {!!items.length && (
        <DataTable
          headers={[
            text("type"),
            text("reason"),
            text("namespace"),
            text("message"),
            text("count"),
            text("time"),
          ]}
        >
          {items.map((e) => (
            <tr key={e.id}>
              <td className={e.type === "Warning" ? "text-yellow" : "text-gray"}>{e.type}</td>
              <td className="font-mono">{e.reason}</td>
              <td className="font-mono">{e.namespace}</td>
              <td className="font-mono">
                <p>{e.involved}</p>
                <p className="min-w-60 text-gray">{e.message}</p>
              </td>
              <td className="text-right font-mono">{e.count}</td>
              <td>
                <Hint content={date(e.at)}>
                  <time tabIndex={0} dateTime={e.at} className="font-mono">
                    {age(e.at)}
                  </time>
                </Hint>
              </td>
            </tr>
          ))}
        </DataTable>
      )}
      {query.isSuccess && !items.length && <Empty />}
      {query.hasNextPage && (
        <Button
          className="self-start"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {text("more")}
        </Button>
      )}
    </>
  );
}
export function Checks({ id }: { id?: string }) {
  return id ? <CheckDetail id={id} /> : <CheckList />;
}
function CheckList() {
  const query = useQuery(checksQuery);
  const { search } = useFilters();
  const items = (query.data ?? [])
    .filter(
      (c) => matches(localized(c.name), search) && (!search.state || c.status === search.state),
    )
    .sort((a, b) =>
      search.sort === "state"
        ? a.status.localeCompare(b.status)
        : localized(a.name).localeCompare(localized(b.name)),
    );
  return (
    <>
      <h1 className="text-h1">{text("checks")}</h1>
      <FiltersBar states={["operational", "major_outage", "unknown"]} />
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {!!items.length && (
        <DataTable headers={[text("name"), text("state"), text("target"), text("time")]}>
          {items.map((c) => (
            <tr key={c.id}>
              <td>
                <Link to="/checks/$id/" params={{ id: c.id }} className="text-blue">
                  {localized(c.name)}
                </Link>
              </td>
              <td>
                <StatusBadge status={c.status} label={text(c.status)} />
              </td>
              <td className="font-mono">{c.target}</td>
              <td className="font-mono">{age(c.checkedAt)}</td>
            </tr>
          ))}
        </DataTable>
      )}
      {query.isSuccess && !items.length && <Empty />}
    </>
  );
}
function CheckDetail({ id }: { id: string }) {
  const query = useQuery(checkQuery(id));
  const c = query.data;
  return (
    <>
      <Link to="/checks/" className="text-body text-blue underline">
        {text("checks")}
      </Link>
      <h1 className="text-h1">{c ? localized(c.name) : id}</h1>
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {c && (
        <>
          <StatusBadge status={c.status} label={text(c.status)} />
          <div className="flex flex-col gap-3 rounded-lg border border-rule bg-surface p-5 font-mono text-body">
            <p className="break-all">
              {text("target")}: {c.target}
            </p>
            <p>{template(text("interval"), { seconds: c.intervalSeconds })}</p>
            <p>
              {c.latencyMs === null
                ? text("unavailable")
                : template(text("latency"), { ms: c.latencyMs.toFixed(1) })}
            </p>
            {c.error && <p className="text-red">{c.error}</p>}
          </div>
          <section className="flex flex-col gap-4">
            <h2 className="text-h2">{text("responseHistory")}</h2>
            <Sparkline values={c.history.map((p) => p.latencyMs)} label={text("responseHistory")} />
          </section>
          <section className="flex flex-col gap-4">
            <h2 className="text-h2">{text("uptime")}</h2>
            <UptimeBar
              days={c.days}
              label={text("uptime")}
              describeDay={(day) =>
                `${day.date} · ${text(day.worst ?? "unknown")} · ${percentage(day.uptime)}`
              }
            />
          </section>
          <section className="flex flex-col gap-4">
            <h2 className="text-h2">{text("failures")}</h2>
            {c.history
              .filter((p) => p.error)
              .reverse()
              .map((p) => (
                <p key={p.at} className="font-mono text-body">
                  <time dateTime={p.at} className="text-gray">
                    {date(p.at)}
                  </time>{" "}
                  · {p.error}
                </p>
              ))}
          </section>
        </>
      )}
    </>
  );
}
export function Services() {
  const query = useQuery(servicesQuery);
  return (
    <>
      <h1 className="text-h1">{text("services")}</h1>
      <p className="text-body text-gray">{text("serviceConfig")}</p>
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
      {query.data && (
        <DataTable
          headers={[
            text("name"),
            text("state"),
            text("visibility"),
            text("source"),
            text("components"),
          ]}
        >
          {query.data.items.map((s) => (
            <tr key={s.id}>
              <td>
                {s.url ? (
                  <a href={s.url} className="underline underline-offset-4">
                    {localized(s.name)}
                  </a>
                ) : (
                  localized(s.name)
                )}
              </td>
              <td>
                <StatusBadge status={s.status} label={text(s.status)} />
              </td>
              <td>{text(s.public ? "public" : "private")}</td>
              <td>{text(s.discovered ? "discovered" : "configured")}</td>
              <td className="font-mono">{s.components.join(", ")}</td>
            </tr>
          ))}
        </DataTable>
      )}
    </>
  );
}
