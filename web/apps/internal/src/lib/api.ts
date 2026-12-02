import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import {
  checkSchema,
  eventPageSchema,
  internalIncidentSchema,
  internalIncidentsSchema,
  meSchema,
  nodeSchema,
  overviewSchema,
  servicesSchema,
  workloadSchema,
  type IncidentInput,
} from "@status-web/api-types/internal";

export class AuthExpired extends Error {}
export class ApiError extends Error {
  constructor(public status: number) {
    super(`API ${status}`);
  }
}
export async function request<T extends z.ZodTypeAny>(
  path: string,
  schema: T,
  options: RequestInit = {},
): Promise<z.infer<T>> {
  const url = new URL(
    `/api/v1/${path}`,
    typeof location === "undefined" ? "http://localhost" : location.origin,
  );
  if (import.meta.env.DEV && typeof location !== "undefined") {
    const mock = new URLSearchParams(location.search).get("mock");
    if (mock) url.searchParams.set("mock", mock);
  }
  const response = await fetch(url, {
    ...options,
    redirect: "manual",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      ...options.headers,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  if (
    response.type === "opaqueredirect" ||
    [401, 403].includes(response.status) ||
    response.headers.get("Content-Type")?.includes("text/html")
  ) {
    window.dispatchEvent(new Event("status:auth-expired"));
    throw new AuthExpired();
  }
  if (!response.ok) throw new ApiError(response.status);
  return schema.parse(await response.json());
}
export const query = <T extends z.ZodTypeAny>(path: string, schema: T) =>
  queryOptions({
    queryKey: [path.split("?")[0].split("/")[0], path],
    queryFn: ({ signal }) => request(path, schema, { signal }),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    retry: (count, error) => !(error instanceof AuthExpired) && count < 1,
  });
export const meQuery = query("me", meSchema);
export const overviewQuery = query("overview", overviewSchema);
export const nodesQuery = query("nodes", z.array(nodeSchema));
export const workloadsQuery = query("workloads", z.array(workloadSchema));
export const checksQuery = query("checks", z.array(checkSchema));
export const servicesQuery = query("services", servicesSchema);
export const incidentsQuery = query("incidents", internalIncidentsSchema);
export const eventsQuery = (params = "") =>
  query(`events${params ? `?${params}` : ""}`, eventPageSchema);
export const nodeQuery = (name: string) => query(`nodes/${encodeURIComponent(name)}`, nodeSchema);
export const workloadQuery = (kind: string, namespace: string, name: string) =>
  query(
    `workloads/${encodeURIComponent(kind)}/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`,
    workloadSchema,
  );
export const checkQuery = (id: string) => query(`checks/${encodeURIComponent(id)}`, checkSchema);
export const incidentQuery = (id: string) =>
  query(`incidents/${encodeURIComponent(id)}`, internalIncidentSchema);
export const saveIncident = (input: IncidentInput, id?: string) =>
  request(id ? `incidents/${encodeURIComponent(id)}` : "incidents", internalIncidentSchema, {
    method: id ? "PATCH" : "POST",
    body: JSON.stringify(input),
  });
export const addUpdate = (
  id: string,
  input: { state: string; body: import("@status-web/api-types").Localized; revision: number },
) =>
  request(`incidents/${encodeURIComponent(id)}/updates`, internalIncidentSchema, {
    method: "POST",
    body: JSON.stringify(input),
  });
