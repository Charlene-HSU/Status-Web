import { z } from "zod";
import { localizedSchema } from "@status-web/api-types";
import raw from "../content/site.yaml";

export const site = z
  .object({
    meta: z.object({ url: z.string().url(), mainSiteUrl: z.string().url() }),
    staleAfterSeconds: z.number().positive(),
    ui: z.record(localizedSchema),
  })
  .parse(raw);
