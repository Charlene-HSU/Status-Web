import { createFileRoute } from "@tanstack/react-router";
import { Workloads } from "../components/resources";
export const Route = createFileRoute("/workloads/$kind/$namespace/$name")({ component: Page });
function Page() {
  const resource = Route.useParams();
  return <Workloads resource={resource} />;
}
