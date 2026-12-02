import type { Plugin } from "vite";
import { randomUUID } from "node:crypto";
import {
  incidentInputSchema,
  updateInputSchema,
  type InternalIncident,
} from "@status-web/api-types/internal";
import { fixtures } from "./fixtures";
export function mockApi(): Plugin {
  const stores = new Map<string, InternalIncident[]>();
  return {
    name: "internal-api-fixtures",
    configureServer(server) {
      server.middlewares.use("/api/v1", async (req, res, next) => {
        const url = new URL(req.url || "/", "http://localhost");
        const scenario = url.searchParams.get("mock") || "default";
        const data = fixtures(scenario);
        const send = (value: unknown, status = 200) => {
          res.statusCode = status;
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-store");
          res.end(JSON.stringify(value));
        };
        if (scenario === "signed-out") {
          send({ error: "unauthorized" }, 401);
          return;
        }
        if (scenario === "error") {
          send({ error: "unavailable" }, 503);
          return;
        }
        if (url.pathname === "/stream") {
          res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-store",
            Connection: "keep-alive",
          });
          res.write('data: {"topic":"overview"}\n\n');
          const timer = setInterval(() => res.write('data: {"topic":"overview"}\n\n'), 15000);
          req.on("close", () => clearInterval(timer));
          return;
        }
        if (url.pathname === "/me") {
          send({ email: "developer@localhost.test" });
          return;
        }
        if (!stores.has(scenario)) stores.set(scenario, data.incidents);
        const incidents = stores.get(scenario)!;
        if (url.pathname.startsWith("/incidents")) {
          const [, , id, action] = url.pathname.split("/");
          const index = incidents.findIndex((i) => i.id === id);
          if (req.method === "GET") {
            if (!id) send({ items: incidents, next: null });
            else
              send(index >= 0 ? incidents[index] : { error: "not_found" }, index >= 0 ? 200 : 404);
            return;
          }
          try {
            let body = "";
            for await (const chunk of req) {
              body += chunk;
              if (body.length > 100000) throw new Error("body too large");
            }
            const json: unknown = JSON.parse(body);
            if (!id && req.method === "POST") {
              const input = incidentInputSchema.parse(json);
              if (input.published) {
                send({ error: "draft_required" }, 400);
                return;
              }
              const incident: InternalIncident = {
                ...input,
                id: randomUUID(),
                state: input.impact === "maintenance" ? "scheduled" : "investigating",
                startedAt: new Date().toISOString(),
                resolvedAt: null,
                updates: [],
                revision: 1,
              };
              incidents.unshift(incident);
              send(incident, 201);
              return;
            }
            if (index < 0) {
              send({ error: "not_found" }, 404);
              return;
            }
            const current = incidents[index];
            if (action === "updates" && req.method === "POST") {
              const input = updateInputSchema.parse(json);
              if (input.revision !== current.revision) {
                send({ error: "conflict" }, 409);
                return;
              }
              current.state = input.state;
              current.revision++;
              current.updates.push({
                at: new Date().toISOString(),
                body: input.body,
                state: input.state,
              });
              current.resolvedAt = ["resolved", "completed"].includes(input.state)
                ? new Date().toISOString()
                : null;
              send(current);
              return;
            }
            if (req.method === "PATCH") {
              const input = incidentInputSchema.parse(json);
              if (input.revision !== current.revision) {
                send({ error: "conflict" }, 409);
                return;
              }
              incidents[index] = { ...current, ...input, revision: current.revision + 1 };
              send(incidents[index]);
              return;
            }
          } catch {
            send({ error: "invalid_request" }, 400);
            return;
          }
        }
        if (req.method !== "GET") {
          send({ error: "method_not_allowed" }, 405);
          return;
        }
        if (url.pathname === "/overview") {
          send(data.overview);
          return;
        }
        if (url.pathname === "/services") {
          send(data.services);
          return;
        }
        if (url.pathname === "/events") {
          send({
            items: data.events.filter(
              (e) =>
                (!url.searchParams.get("type") || e.type === url.searchParams.get("type")) &&
                (!url.searchParams.get("namespace") ||
                  e.namespace === url.searchParams.get("namespace")),
            ),
            next: null,
          });
          return;
        }
        for (const key of ["nodes", "workloads", "checks"] as const) {
          if (url.pathname === `/${key}`) {
            send(data[key]);
            return;
          }
          if (url.pathname.startsWith(`/${key}/`)) {
            const parts = url.pathname.split("/").map(decodeURIComponent);
            const item =
              key === "nodes"
                ? data.nodes.find((v) => v.name === parts[2])
                : key === "checks"
                  ? data.checks.find((v) => v.id === parts[2])
                  : data.workloads.find(
                      (v) => v.kind === parts[2] && v.namespace === parts[3] && v.name === parts[4],
                    );
            send(item || { error: "not_found" }, item ? 200 : 404);
            return;
          }
        }
        next();
      });
    },
  };
}
