import { createContext, useContext, useEffect, useState } from "react";
import { Link, Outlet } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  CheckCheck,
  CircleAlert,
  Database,
  LayoutDashboard,
  List,
  Server,
  Waypoints,
} from "lucide-react";
import { Button, Dropdown, ToastList } from "@status-web/ui";
import { meQuery } from "../lib/api";
import { connectStream, type Connection } from "../lib/stream";
import { site, template, text } from "../lib/content";
import { age } from "../lib/format";

const LiveContext = createContext<Connection>({ state: "offline", lastUpdate: null });
export const useConnection = () => useContext(LiveContext);
export function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
const navigation = [
  { to: "/", key: "overview", icon: LayoutDashboard },
  { to: "/nodes/", key: "nodes", icon: Server },
  { to: "/workloads/", key: "workloads", icon: Waypoints },
  { to: "/events/", key: "events", icon: List },
  { to: "/checks/", key: "checks", icon: CheckCheck },
  { to: "/services/", key: "services", icon: Database },
  { to: "/incidents/", key: "incidents", icon: CircleAlert },
] as const;
export function Layout() {
  const client = useQueryClient();
  const me = useQuery(meQuery);
  const [expired, setExpired] = useState(false);
  const [connection, setConnection] = useState<Connection>({
    state: "reconnecting",
    lastUpdate: null,
  });
  const now = useNow();
  useEffect(() => {
    const handler = () => setExpired(true);
    window.addEventListener("status:auth-expired", handler);
    return () => window.removeEventListener("status:auth-expired", handler);
  }, []);
  useEffect(() => {
    if (expired) return;
    return connectStream(client, setConnection, () => setExpired(true));
  }, [client, expired]);
  const stale =
    connection.state !== "live" ||
    !connection.lastUpdate ||
    now - connection.lastUpdate > site.staleAfterSeconds * 1000;
  return (
    <LiveContext.Provider value={connection}>
      <title>{site.meta.title}</title>
      <a href="#main" className="sr-only focus:not-sr-only focus:p-4">
        {text("skip")}
      </a>
      <div className="min-h-dvh md:flex">
        <aside className="hidden w-sidebar shrink-0 border-r border-rule bg-surface p-5 md:block">
          <Link to="/" className="mb-10 flex items-center gap-3 font-mono text-lead">
            <Activity className="size-5" />
            {text("brand")}
          </Link>
          <nav aria-label={text("menu")} className="flex flex-col gap-2">
            {navigation.map(({ to, key, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                activeOptions={{ exact: to === "/" }}
                activeProps={{ className: "bg-rule text-foreground" }}
                inactiveProps={{ className: "text-gray" }}
                className="flex items-center gap-3 rounded-md px-3 py-3 text-body"
              >
                <Icon className="size-4" aria-hidden />
                {text(key)}
              </Link>
            ))}
          </nav>
        </aside>
        <div className="min-w-0 flex-1">
          <header className="flex flex-wrap items-center justify-between gap-4 border-b border-rule px-6 py-4">
            <div className="md:hidden">
              <Dropdown
                label={text("menu")}
                items={navigation.map(({ to, key }) => ({
                  label: text(key),
                  render: <Link to={to} />,
                }))}
              />
            </div>
            <div
              className="flex flex-wrap items-center gap-3 font-mono text-caption"
              aria-live="polite"
            >
              <span className={connection.state === "live" ? "text-green" : "text-yellow"}>
                {text(connection.state)}
              </span>
              {stale && <span className="text-yellow">{text("stale")}</span>}
              {connection.lastUpdate && (
                <time
                  dateTime={new Date(connection.lastUpdate).toISOString()}
                  className="text-gray"
                >
                  {template(text("updated"), {
                    time: age(new Date(connection.lastUpdate).toISOString(), now),
                  })}
                </time>
              )}
            </div>
            <div className="flex items-center gap-4 text-caption text-gray">
              <span>{me.data?.email}</span>
              <a href={site.auth.logoutPath}>{text("logout")}</a>
            </div>
          </header>
          <main id="main" className="mx-auto flex max-w-dashboard flex-col gap-8 px-6 py-8">
            {expired ? (
              <section
                className="flex flex-col gap-4 rounded-lg border border-red bg-surface p-6"
                role="alert"
              >
                <h1 className="text-h1">{text("expired")}</h1>
                <Button className="self-start" onClick={() => location.reload()}>
                  {text("login")}
                </Button>
              </section>
            ) : (
              <Outlet />
            )}
          </main>
        </div>
      </div>
      <ToastList dismiss={text("dismiss")} />
    </LiveContext.Provider>
  );
}
export function NotFound() {
  return (
    <section className="flex flex-col gap-5">
      <h1 className="text-h1">{text("notFound")}</h1>
      <Link to="/" className="text-blue underline">
        {text("overview")}
      </Link>
    </section>
  );
}
