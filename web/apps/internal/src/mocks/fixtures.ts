import type {
  Check,
  ClusterEvent,
  InternalIncident,
  Node,
  Workload,
} from "@status-web/api-types/internal";
import { makeDays, makeIncident, makeSummary } from "@status-web/api-types/fixtures";
export function fixtures(scenario = "default", now = new Date()) {
  const bad = scenario !== "healthy";
  const pods = [
    {
      name: "website-7b69c8-demo",
      namespace: "demo",
      node: "worker-1",
      phase: "Running",
      restarts: bad ? 4 : 0,
      reason: bad ? "CrashLoopBackOff" : "",
    },
  ];
  const nodes: Node[] = ["control-1", "worker-1"].map((name, i) => ({
    name,
    state: bad && i === 1 ? "NotReady" : "Ready",
    roles: [i === 0 ? "control-plane" : "worker"],
    kubeletVersion: "v1.32.3+k3s1",
    cpuCapacity: 4000,
    memoryCapacity: 8 * 2 ** 30,
    cpuUsage: scenario === "no-metrics" ? null : 830,
    memoryUsage: scenario === "no-metrics" ? null : 3 * 2 ** 30,
    conditions: [
      {
        type: "Ready",
        status: bad && i === 1 ? "False" : "True",
        reason: bad && i === 1 ? "KubeletNotReady" : "KubeletReady",
      },
    ],
    pods: i === 1 ? pods : [],
  }));
  const events: ClusterEvent[] = bad
    ? [
        {
          id: "event-1",
          type: "Warning",
          namespace: "demo",
          reason: "BackOff",
          message: "Back-off restarting failed container",
          involved: pods[0].name,
          at: now.toISOString(),
          count: 4,
        },
      ]
    : [];
  const workloads: Workload[] = [
    {
      kind: "Deployment",
      namespace: "demo",
      name: "website",
      desired: 2,
      ready: bad ? 1 : 2,
      available: bad ? 1 : 2,
      restarts: bad ? 4 : 0,
      images: ["nginx:stable-alpine"],
      state: bad ? "CrashLoopBackOff" : "Available",
      conditions: [
        {
          type: "Available",
          status: bad ? "False" : "True",
          reason: bad ? "MinimumReplicasUnavailable" : "MinimumReplicasAvailable",
        },
      ],
      pods,
      events,
      serviceIds: ["website"],
    },
  ];
  const checks: Check[] = [
    {
      id: "website-http",
      name: "Website HTTP",
      target: "http://website.demo.svc.cluster.local",
      intervalSeconds: 30,
      status: bad ? "major_outage" : "operational",
      checkedAt: now.toISOString(),
      latencyMs: bad ? null : 24,
      error: bad ? "context deadline exceeded" : "",
      history: Array.from({ length: 30 }, (_, i) => ({
        at: new Date(+now - (29 - i) * 30000).toISOString(),
        latencyMs: bad && i > 26 ? null : 20 + (i % 11),
        error: bad && i > 26 ? "context deadline exceeded" : "",
      })),
      days: makeDays(now),
    },
  ];
  const incidents: InternalIncident[] = [
    {
      ...makeIncident(0, now),
      state: "investigating",
      resolvedAt: null,
      published: false,
      revision: 1,
    },
    ...makeSummary("default", now).maintenance.map((i) => ({ ...i, published: true, revision: 1 })),
  ];
  const heartbeat = new Date(
    +now - (scenario === "stale" || scenario === "collector-down" ? 900000 : 0),
  ).toISOString();
  const summary = makeSummary(bad ? "major_outage" : "default", now);
  return {
    nodes,
    workloads,
    events,
    checks,
    incidents,
    overview: {
      generatedAt: heartbeat,
      heartbeat,
      k3sVersion: "v1.32.3+k3s1",
      nodesReady: bad ? 1 : 2,
      nodesTotal: 2,
      workloadsHealthy: bad ? 0 : 1,
      workloadsTotal: 1,
      failingChecks: bad ? 1 : 0,
      warningEvents: events.length,
    },
    services: {
      summary,
      items: summary.groups
        .flatMap((g) => g.services)
        .map((service) => ({
          id: service.id,
          name: service.name,
          public: true,
          discovered: service.id === "automation",
          ...(service.url ? { url: service.url } : {}),
          status: service.status,
          components: service.id === "website" ? ["Deployment/demo/website", "website-http"] : [],
        })),
    },
  };
}
