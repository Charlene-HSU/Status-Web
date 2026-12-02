import { createFileRoute } from "@tanstack/react-router";
import { Nodes } from "../components/resources";
import { filtersSchema } from "../lib/filters";
export const Route = createFileRoute("/nodes/")({
  validateSearch: filtersSchema,
  component: Nodes,
});
