import type { QueryClient } from "@tanstack/react-query";
import { streamMessageSchema } from "@status-web/api-types/internal";
import { AuthExpired, request } from "./api";
import { meSchema } from "@status-web/api-types/internal";
export type Connection = { state: "live" | "reconnecting" | "offline"; lastUpdate: number | null };
export function reconnectDelay(attempt: number) {
  return Math.min(30_000, 1000 * 2 ** Math.max(0, attempt - 1));
}
export function invalidateMessage(client: QueryClient, value: unknown) {
  const parsed = streamMessageSchema.safeParse(value);
  if (parsed.success) {
    void client.invalidateQueries({ queryKey: [parsed.data.topic] });
    if (["checks", "workloads", "incidents"].includes(parsed.data.topic))
      void client.invalidateQueries({ queryKey: ["services"] });
  }
}
export function connectStream(
  client: QueryClient,
  onState: (value: Connection) => void,
  expired: () => void,
) {
  let source: EventSource | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let stopped = false;
  let failures = 0;
  let lastUpdate: number | null = null;
  // True only after a planned close; the stream was continuous, so nothing is invalidated.
  let planned = false;
  const open = () => {
    if (stopped) return;
    source = new EventSource(`/api/v1/stream${import.meta.env.DEV ? location.search : ""}`);
    source.onopen = () => {
      failures = 0;
      lastUpdate = Date.now();
      onState({ state: "live", lastUpdate });
      if (!planned) void client.invalidateQueries();
      planned = false;
    };
    // The server ends each connection about once a minute to re-check the login.
    source.addEventListener("reconnect", () => {
      source?.close();
      planned = true;
      open();
    });
    source.onmessage = (event) => {
      try {
        invalidateMessage(client, JSON.parse(event.data));
        lastUpdate = Date.now();
        onState({ state: "live", lastUpdate });
      } catch {
        /* Ignore malformed hints; REST polling remains authoritative. */
      }
    };
    source.onerror = async () => {
      source?.close();
      if (stopped) return;
      planned = false;
      failures++;
      onState({ state: failures >= 3 ? "offline" : "reconnecting", lastUpdate });
      if (failures >= 3) {
        try {
          await request("me", meSchema);
        } catch (error) {
          if (error instanceof AuthExpired) {
            stopped = true;
            expired();
            return;
          }
        }
      }
      if (!stopped) timer = setTimeout(open, reconnectDelay(failures));
    };
  };
  open();
  return () => {
    stopped = true;
    source?.close();
    clearTimeout(timer);
  };
}
