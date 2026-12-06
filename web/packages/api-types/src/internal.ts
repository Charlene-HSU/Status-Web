import { z } from "zod";
import {
  daysSchema,
  idSchema,
  impactSchema,
  incidentSchema,
  incidentStateSchema,
  localizedSchema,
  scheduleSchema,
  serviceUrlSchema,
  statusSchema,
  summarySchema,
  timestampSchema,
} from "@status-web/api-types";

export const meSchema = z.object({ email: z.string().email() });
export const conditionSchema = z.object({
  type: z.string(),
  status: z.string(),
  reason: z.string(),
});
export const podSchema = z.object({
  name: z.string(),
  namespace: z.string(),
  node: z.string(),
  phase: z.string(),
  restarts: z.number(),
  reason: z.string(),
});
export const nodeSchema = z.object({
  name: z.string(),
  state: z.string(),
  roles: z.array(z.string()),
  kubeletVersion: z.string(),
  cpuCapacity: z.number(),
  memoryCapacity: z.number(),
  cpuUsage: z.number().nullable(),
  memoryUsage: z.number().nullable(),
  conditions: z.array(conditionSchema),
  pods: z.array(podSchema),
});
export const eventSchema = z.object({
  id: z.string(),
  type: z.string(),
  namespace: z.string(),
  reason: z.string(),
  message: z.string(),
  involved: z.string(),
  at: timestampSchema,
  count: z.number(),
});
export const workloadSchema = z.object({
  kind: z.enum(["Deployment", "StatefulSet", "DaemonSet"]),
  namespace: z.string(),
  name: z.string(),
  desired: z.number(),
  ready: z.number(),
  available: z.number(),
  restarts: z.number(),
  images: z.array(z.string()),
  state: z.string(),
  conditions: z.array(conditionSchema),
  pods: z.array(podSchema),
  events: z.array(eventSchema),
  serviceIds: z.array(z.string()),
});
export const checkSchema = z.object({
  id: idSchema,
  name: localizedSchema,
  target: z.string(),
  intervalSeconds: z.number(),
  status: statusSchema,
  checkedAt: timestampSchema.nullable(),
  latencyMs: z.number().nullable(),
  error: z.string(),
  history: z.array(
    z.object({ at: timestampSchema, latencyMs: z.number().nullable(), error: z.string() }),
  ),
  days: daysSchema,
});
export const overviewSchema = z.object({
  generatedAt: timestampSchema.nullable(),
  heartbeat: timestampSchema.nullable(),
  k3sVersion: z.string().nullable(),
  nodesReady: z.number().nullable(),
  nodesTotal: z.number().nullable(),
  workloadsHealthy: z.number().nullable(),
  workloadsTotal: z.number().nullable(),
  failingChecks: z.number().nullable(),
  warningEvents: z.number().nullable(),
});
export const servicesSchema = z.object({
  summary: summarySchema,
  items: z.array(
    z.object({
      id: idSchema,
      name: localizedSchema,
      public: z.boolean(),
      discovered: z.boolean(),
      url: serviceUrlSchema.optional(),
      status: statusSchema,
      components: z.array(z.string()),
    }),
  ),
});
export const internalIncidentSchema = incidentSchema.extend({
  published: z.boolean(),
  revision: z.number().int(),
});
export const internalIncidentsSchema = z.object({
  items: z.array(internalIncidentSchema),
  next: idSchema.nullable(),
});
const nonemptyLocalized = localizedSchema.refine(
  (v) => (typeof v === "string" ? v.trim().length > 0 : !!(v.en.trim() || v["zh-TW"].trim())),
  "One language is required",
);
export const incidentInputSchema = z
  .object({
    title: nonemptyLocalized,
    impact: impactSchema,
    affectedServiceIds: z.array(idSchema).min(1),
    scheduledFor: scheduleSchema.optional(),
    published: z.boolean().default(false),
    revision: z.number().int().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.impact === "maintenance" && !v.scheduledFor)
      ctx.addIssue({ code: "custom", path: ["scheduledFor"], message: "Schedule required" });
    if (v.impact !== "maintenance" && v.scheduledFor)
      ctx.addIssue({
        code: "custom",
        path: ["scheduledFor"],
        message: "Only maintenance has a schedule",
      });
  });
export const updateInputSchema = z.object({
  state: incidentStateSchema,
  body: nonemptyLocalized,
  revision: z.number().int(),
});
export const streamMessageSchema = z.object({
  topic: z.enum(["nodes", "workloads", "events", "checks", "incidents", "overview"]),
  keys: z.array(z.string()).optional(),
});
export const eventPageSchema = z.object({
  items: z.array(eventSchema),
  next: z.string().nullable(),
});
export type Node = z.infer<typeof nodeSchema>;
export type Workload = z.infer<typeof workloadSchema>;
export type Check = z.infer<typeof checkSchema>;
export type ClusterEvent = z.infer<typeof eventSchema>;
export type Overview = z.infer<typeof overviewSchema>;
export type InternalIncident = z.infer<typeof internalIncidentSchema>;
export type IncidentInput = z.infer<typeof incidentInputSchema>;
