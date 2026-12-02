import { z } from "zod";
import raw from "../content/site.yaml";
import type { Localized } from "@status-web/api-types";
export const site = z
  .object({
    meta: z.object({ title: z.string(), publicUrl: z.string().url() }),
    auth: z.object({ logoutPath: z.string() }),
    staleAfterSeconds: z.number(),
    collectorStaleSeconds: z.number(),
    thresholds: z.object({ warning: z.number(), critical: z.number() }),
    ui: z.record(z.string()),
  })
  .parse(raw);
export const text = (key: string) => site.ui[key] ?? key;
export const localized = (v: Localized) => (typeof v === "string" ? v : v["zh-TW"] || v.en);
export const template = (value: string, params: Record<string, string | number>) =>
  value.replace(/\{(\w+)\}/g, (_, key: string) => String(params[key] ?? `{${key}}`));
