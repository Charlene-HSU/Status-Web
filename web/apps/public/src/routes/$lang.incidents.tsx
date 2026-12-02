import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { idSchema } from "@status-web/api-types";
import { History } from "../components/incidents";
export const Route = createFileRoute("/$lang/incidents")({
  validateSearch: z.object({
    id: idSchema.optional().catch(undefined),
    mock: z.string().optional(),
  }),
  component: Page,
});
function Page() {
  const { id } = Route.useSearch();
  return <History id={id} />;
}
