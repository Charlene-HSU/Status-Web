import { createFileRoute, notFound } from "@tanstack/react-router";
import { Layout, NotFound } from "../components/layout";
export const Route = createFileRoute("/$lang")({
  beforeLoad: ({ params }) => {
    if (params.lang !== "en" && params.lang !== "zh-TW") throw notFound();
  },
  notFoundComponent: NotFound,
  component: Layout,
});
