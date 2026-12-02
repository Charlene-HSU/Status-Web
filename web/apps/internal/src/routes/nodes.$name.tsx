import { createFileRoute } from "@tanstack/react-router";
import { Nodes } from "../components/resources";
export const Route = createFileRoute("/nodes/$name")({ component: Page });
function Page() {
  const { name } = Route.useParams();
  return <Nodes name={name} />;
}
