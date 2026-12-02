import type { Plugin } from "vite";
import { makeIncident, makeSummary } from "./fixtures";

export function mockApi(): Plugin {
  return {
    name: "public-api-fixtures",
    configureServer(server) {
      server.middlewares.use("/api/v1", (req, res, next) => {
        const url = new URL(req.url || "/", "http://localhost");
        const scenario = url.searchParams.get("mock") || "default";
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        if (scenario === "error") {
          res.statusCode = 503;
          res.end(JSON.stringify({ error: "unavailable" }));
          return;
        }
        const incidents = Array.from({ length: 25 }, (_, i) => makeIncident(i));
        if (url.pathname === "/summary") {
          res.end(JSON.stringify(makeSummary(scenario)));
          return;
        }
        if (url.pathname === "/incidents") {
          const before = url.searchParams.get("before");
          const start = before ? incidents.findIndex((i) => i.id === before) + 1 : 0;
          const items = incidents.slice(start, start + 20);
          res.end(
            JSON.stringify({
              items,
              next: start + 20 < incidents.length ? items.at(-1)?.id : null,
            }),
          );
          return;
        }
        if (url.pathname.startsWith("/incidents/")) {
          const id = url.pathname.split("/").at(-1);
          const summary = makeSummary("incident");
          const incident = [...incidents, ...summary.activeIncidents, ...summary.maintenance].find(
            (i) => i.id === id,
          );
          res.statusCode = incident ? 200 : 404;
          res.end(JSON.stringify(incident || { error: "not_found" }));
          return;
        }
        next();
      });
    },
  };
}
