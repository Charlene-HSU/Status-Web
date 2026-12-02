import { createFileRoute } from "@tanstack/react-router";
import { IncidentPage } from "../components/incidents";
export const Route = createFileRoute("/incidents/$id")({ component: Page });
function Page() {
  const { id } = Route.useParams();
  return <IncidentPage id={id} />;
}
