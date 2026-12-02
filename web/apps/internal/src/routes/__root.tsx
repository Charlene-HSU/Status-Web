import { createRootRoute } from "@tanstack/react-router";
import { Layout, NotFound } from "../components/layout";
export const Route = createRootRoute({ component: Layout, notFoundComponent: NotFound });
