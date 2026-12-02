import { act, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryHistory, createRouter } from "@tanstack/react-router";
import { expect, vi } from "vitest";
import { Toast, TooltipProvider } from "@status-web/ui";
import type { InternalIncident } from "@status-web/api-types/internal";
import { routeTree } from "../routeTree.gen";
import { fixtures } from "../mocks/fixtures";

type Listener = (event: MessageEvent) => void;

/** Stand-in for the browser EventSource; tests drive it with the emit helpers. */
export class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onopen: (() => void) | null = null;
  onmessage: Listener | null = null;
  onerror: (() => void | Promise<void>) | null = null;
  closed = false;
  private listeners = new Map<string, Listener[]>();
  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }
  static get latest() {
    return FakeEventSource.instances[FakeEventSource.instances.length - 1];
  }
  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  close() {
    this.closed = true;
  }
  emitOpen() {
    this.onopen?.();
  }
  emitMessage(data: unknown) {
    this.onmessage?.(new MessageEvent("message", { data: JSON.stringify(data) }));
  }
  emitRaw(data: string) {
    this.onmessage?.(new MessageEvent("message", { data }));
  }
  emit(type: string) {
    for (const listener of this.listeners.get(type) ?? []) listener(new MessageEvent(type));
  }
  emitError() {
    return this.onerror?.();
  }
}

export function installEventSource() {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  // jsdom does not implement scrolling; the router restores scroll on navigation.
  vi.stubGlobal("scrollTo", () => {});
  // jsdom has no PointerEvent; Base UI checkboxes and dialogs construct one.
  if (typeof PointerEvent === "undefined")
    vi.stubGlobal(
      "PointerEvent",
      class extends MouseEvent {
        pointerType = "mouse";
      },
    );
}

export const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });

export type Handler = (url: URL, init: RequestInit) => Response | Promise<Response> | undefined;

/**
 * Serves the same fixtures as the dev middleware. `override` answers first, so a
 * test can fail one endpoint or hold it pending.
 */
export function mockApi(scenario = "default", override?: Handler) {
  const data = fixtures(scenario);
  const incidents: InternalIncident[] = structuredClone(data.incidents);
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const custom = await override?.(url, init);
    if (custom) return custom;
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const method = init.method ?? "GET";
    if (path === "/me") return json({ email: "developer@localhost.test" });
    if (path === "/overview") return json(data.overview);
    if (path === "/services") return json(data.services);
    if (path === "/events") return json({ items: data.events, next: null });
    if (path === "/incidents" && method === "GET") return json({ items: incidents, next: null });
    if (path === "/incidents" && method === "POST") {
      const body = JSON.parse(String(init.body));
      const incident: InternalIncident = {
        ...body,
        id: "created",
        state: body.impact === "maintenance" ? "scheduled" : "investigating",
        startedAt: new Date().toISOString(),
        resolvedAt: null,
        updates: [],
        revision: 1,
      };
      incidents.unshift(incident);
      return json(incident, 201);
    }
    const incident = path.match(/^\/incidents\/([^/]+)(\/updates)?$/);
    if (incident) {
      const index = incidents.findIndex((i) => i.id === decodeURIComponent(incident[1]));
      if (index < 0) return json({ error: "not_found" }, 404);
      if (method === "GET") return json(incidents[index]);
      const body = JSON.parse(String(init.body));
      const current = incidents[index];
      incidents[index] = incident[2]
        ? {
            ...current,
            state: body.state,
            revision: current.revision + 1,
            updates: [...current.updates, { at: new Date().toISOString(), ...body }],
          }
        : { ...current, ...body, revision: current.revision + 1 };
      return json(incidents[index]);
    }
    for (const key of ["nodes", "workloads", "checks"] as const) {
      if (path === `/${key}`) return json(data[key]);
      if (path.startsWith(`/${key}/`)) {
        const parts = path.split("/").map(decodeURIComponent);
        const item =
          key === "nodes"
            ? data.nodes.find((v) => v.name === parts[2])
            : key === "checks"
              ? data.checks.find((v) => v.id === parts[2])
              : data.workloads.find(
                  (v) => v.kind === parts[2] && v.namespace === parts[3] && v.name === parts[4],
                );
        return item ? json(item) : json({ error: "not_found" }, 404);
      }
    }
    return json({ error: "not_found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** Renders the real route tree at `path`, as main.tsx does. */
export function renderApp(path = "/") {
  const client = new QueryClient();
  const router = createRouter({
    routeTree,
    trailingSlash: "always",
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const view = render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <Toast.Provider>
          <RouterProvider router={router} />
        </Toast.Provider>
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return { ...view, client, router };
}

/** Waits for the app to open its stream, then marks it live so data counts as fresh. */
export async function goLive() {
  await waitFor(() => expect(FakeEventSource.latest).toBeDefined());
  act(() => FakeEventSource.latest.emitOpen());
}

/** Healthy fixtures with no open incidents: the only state that may show "all clear". */
export const allClear: Handler = (url, init) =>
  url.pathname === "/api/v1/incidents" && (init.method ?? "GET") === "GET"
    ? json({ items: [], next: null })
    : undefined;
