import { z } from "zod";
export const filtersSchema = z.object({
  namespace: z.string().optional(),
  kind: z.enum(["Deployment", "StatefulSet", "DaemonSet"]).optional().catch(undefined),
  state: z.string().optional(),
  type: z.enum(["Normal", "Warning"]).optional().catch(undefined),
  since: z.enum(["1h", "24h", "7d"]).default("1h").catch("1h"),
  q: z.string().default(""),
  sort: z.enum(["name", "state"]).default("name").catch("name"),
  desc: z.boolean().default(false).catch(false),
  mock: z.string().optional(),
});
export type Filters = z.infer<typeof filtersSchema>;
