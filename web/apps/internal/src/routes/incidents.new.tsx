import { createFileRoute } from "@tanstack/react-router";
import { IncidentPage } from "../components/incidents";
export const Route = createFileRoute("/incidents/new")({ component: IncidentPage });
