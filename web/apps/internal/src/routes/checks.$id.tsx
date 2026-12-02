import { createFileRoute } from "@tanstack/react-router";
import { Checks } from "../components/resources";
export const Route = createFileRoute("/checks/$id")({ component: Page });
function Page() {
  const { id } = Route.useParams();
  return <Checks id={id} />;
}
