import { createFileRoute } from "@tanstack/react-router";
import { Checks } from "../components/resources";
import { filtersSchema } from "../lib/filters";
export const Route = createFileRoute("/checks/")({
  validateSearch: filtersSchema,
  component: Checks,
});
