import { z } from "zod";

export const localizedSchema = z.union([
  z.string(),
  z.object({ en: z.string(), "zh-TW": z.string() }),
]);
export const statusSchema = z.enum([
  "operational",
  "degraded",
  "partial_outage",
  "major_outage",
  "maintenance",
  "unknown",
]);
export const timestampSchema = z.string().datetime({ offset: true });
export const idSchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/);
// A link to the service's own website. Only https:// addresses are links.
export const serviceUrlSchema = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}, "Service URLs must be https:// addresses");
export const daySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  uptime: z.number().min(0).max(1).nullable(),
  worst: statusSchema.nullable(),
  incidentIds: z.array(idSchema),
});
export const daysSchema = z
  .array(daySchema)
  .length(90)
  .refine(
    (days) => days.every((day, index) => index === 0 || day.date > days[index - 1].date),
    "Days must be unique and sorted oldest first",
  );
export const serviceSchema = z.object({
  id: idSchema,
  name: localizedSchema,
  description: localizedSchema.optional(),
  url: serviceUrlSchema.optional(),
  status: statusSchema,
  uptime90d: z.number().min(0).max(1).nullable(),
  days: daysSchema,
});
export const incidentStateSchema = z.enum([
  "investigating",
  "identified",
  "monitoring",
  "resolved",
  "scheduled",
  "in_progress",
  "completed",
]);
export const impactSchema = z.enum(["minor", "major", "critical", "maintenance"]);
export const scheduleSchema = z
  .object({ start: timestampSchema, end: timestampSchema })
  .refine((v) => Date.parse(v.end) > Date.parse(v.start), "Schedule end must follow start");
export const updateSchema = z.object({
  at: timestampSchema,
  state: incidentStateSchema,
  body: localizedSchema,
});
export const incidentSchema = z.object({
  id: idSchema,
  title: localizedSchema,
  impact: impactSchema,
  state: incidentStateSchema,
  affectedServiceIds: z.array(idSchema),
  startedAt: timestampSchema,
  resolvedAt: timestampSchema.nullable(),
  scheduledFor: scheduleSchema.optional(),
  updates: z.array(updateSchema),
});
export const summarySchema = z.object({
  generatedAt: timestampSchema,
  overall: statusSchema,
  groups: z.array(
    z.object({ id: idSchema, name: localizedSchema, services: z.array(serviceSchema) }),
  ),
  activeIncidents: z.array(incidentSchema),
  maintenance: z.array(incidentSchema),
});
export const incidentPageSchema = z.object({
  items: z.array(incidentSchema),
  next: idSchema.nullable(),
});
export type Localized = z.infer<typeof localizedSchema>;
export type Status = z.infer<typeof statusSchema>;
export type Day = z.infer<typeof daySchema>;
export type Service = z.infer<typeof serviceSchema>;
export type Incident = z.infer<typeof incidentSchema>;
export type Summary = z.infer<typeof summarySchema>;
