import { createFileRoute } from "@tanstack/react-router";
import { Services } from "../components/resources";
export const Route = createFileRoute("/services")({ component: Services });
