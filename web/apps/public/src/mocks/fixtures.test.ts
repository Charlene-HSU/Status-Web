import { expect, it } from "vitest";
import {
  incidentPageSchema,
  incidentSchema,
  statusSchema,
  summarySchema,
} from "@status-web/api-types";
import { makeIncident, makeSummary } from "./fixtures";

const scenarios = ["default", "incident", "stale", ...statusSchema.options];

it.each(scenarios)("the %s summary parses with the public schema", (scenario) => {
  expect(() => summarySchema.parse(makeSummary(scenario))).not.toThrow();
});

it("covers an active incident, maintenance, days without data and stale data", () => {
  const now = new Date("2026-06-01T12:00:00Z");
  expect(makeSummary("incident", now).activeIncidents).toHaveLength(1);
  expect(makeSummary("default", now).maintenance[0].impact).toBe("maintenance");
  const days = makeSummary("default", now).groups[0].services[0].days;
  expect(days.some((d) => d.uptime === null && d.worst === null)).toBe(true);
  expect(Date.parse(makeSummary("stale", now).generatedAt)).toBeLessThan(+now - 300_000);
});

it("incident pages and single incidents parse", () => {
  const items = Array.from({ length: 20 }, (_, i) => makeIncident(i));
  expect(() => incidentPageSchema.parse({ items, next: items[19].id })).not.toThrow();
  expect(() => incidentSchema.parse(makeIncident(3))).not.toThrow();
});
