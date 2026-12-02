import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  checkSchema,
  eventSchema,
  internalIncidentSchema,
  nodeSchema,
  overviewSchema,
  servicesSchema,
  workloadSchema,
} from "@status-web/api-types/internal";
import { k8sStatus, statusMeta } from "@status-web/ui";
import { fixtures } from "../mocks/fixtures";
import { text } from "../lib/content";

const scenarios = ["default", "healthy", "stale", "collector-down", "no-metrics"];

describe.each(scenarios)("the %s fixture", (scenario) => {
  const data = fixtures(scenario, new Date("2026-01-01T00:00:00Z"));
  it("parses with the internal schemas", () => {
    expect(() => z.array(nodeSchema).parse(data.nodes)).not.toThrow();
    expect(() => z.array(workloadSchema).parse(data.workloads)).not.toThrow();
    expect(() => z.array(eventSchema).parse(data.events)).not.toThrow();
    expect(() => z.array(checkSchema).parse(data.checks)).not.toThrow();
    expect(() => z.array(internalIncidentSchema).parse(data.incidents)).not.toThrow();
    expect(() => overviewSchema.parse(data.overview)).not.toThrow();
    expect(() => servicesSchema.parse(data.services)).not.toThrow();
  });
  it("maps every Kubernetes state to a status with an icon and a label", () => {
    const states = [
      ...data.nodes.map((n) => n.state),
      ...data.nodes.flatMap((n) => n.pods.map((p) => p.phase)),
      ...data.workloads.map((w) => w.state),
    ];
    for (const state of states) {
      const status = k8sStatus(state);
      expect(statusMeta[status].icon).toBeDefined();
      expect(text(status)).not.toBe(status);
    }
  });
});

it("covers the states the dev fixtures promise", () => {
  const data = fixtures("default");
  expect(data.nodes.map((n) => n.state)).toContain("NotReady");
  expect(data.workloads.map((w) => w.state)).toContain("CrashLoopBackOff");
  expect(data.checks.some((c) => c.status !== "operational")).toBe(true);
  expect(data.events.some((e) => e.type === "Warning")).toBe(true);
  expect(data.incidents.some((i) => i.impact === "maintenance")).toBe(true);
  expect(data.incidents.some((i) => i.impact !== "maintenance" && !i.resolvedAt)).toBe(true);
});

it.each([
  ["Ready", "operational"],
  ["Running", "operational"],
  ["Available", "operational"],
  ["Progressing", "degraded"],
  ["Pending", "degraded"],
  ["NotReady", "major_outage"],
  ["CrashLoopBackOff", "major_outage"],
  ["Failed", "major_outage"],
  ["Unavailable", "major_outage"],
  ["Unknown", "unknown"],
  ["", "unknown"],
])("maps %j to %s", (state, status) => {
  expect(k8sStatus(state)).toBe(status);
});
