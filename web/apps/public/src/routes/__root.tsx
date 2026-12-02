import { createRootRoute, Outlet } from "@tanstack/react-router";
import { NotFound } from "../components/layout";
export const Route = createRootRoute({ component: Outlet, notFoundComponent: NotFound });
