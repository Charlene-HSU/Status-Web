import { createFileRoute } from "@tanstack/react-router";
import { Events } from "../components/resources";
import { filtersSchema } from "../lib/filters";
export const Route = createFileRoute("/events")({
  validateSearch: filtersSchema,
  component: Events,
});
