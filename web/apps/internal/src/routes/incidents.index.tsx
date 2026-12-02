import { createFileRoute } from "@tanstack/react-router";
import { Incidents } from "../components/incidents";
import { filtersSchema } from "../lib/filters";
export const Route = createFileRoute("/incidents/")({
  validateSearch: filtersSchema,
  component: Incidents,
});
