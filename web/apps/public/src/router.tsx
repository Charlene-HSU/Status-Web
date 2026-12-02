import { NotFound } from "./components/layout";
import { createRouter, createMemoryHistory } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
export function makeRouter(url?: string) {
  return createRouter({
    routeTree,
    defaultNotFoundComponent: NotFound,
    trailingSlash: "always",
    history: url ? createMemoryHistory({ initialEntries: [url] }) : undefined,
    defaultPreload: "intent",
  });
}
declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof makeRouter>;
  }
}
