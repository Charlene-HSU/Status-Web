import { createFileRoute } from "@tanstack/react-router";
import { Workloads } from "../components/resources";
import { filtersSchema } from "../lib/filters";
export const Route = createFileRoute("/workloads/")({
  validateSearch: filtersSchema,
  component: Workloads,
});
