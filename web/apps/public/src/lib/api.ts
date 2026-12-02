import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { incidentPageSchema, incidentSchema, summarySchema } from "@status-web/api-types";

export class ApiError extends Error {
  constructor(public status: number) {
    super(`API ${status}`);
  }
}
export async function request<T extends z.ZodTypeAny>(
  path: string,
  schema: T,
  signal?: AbortSignal,
): Promise<z.infer<T>> {
  const base = import.meta.env.VITE_STATUS_API_BASE || "/api/v1/";
  const url = new URL(
    path,
    new URL(
      base.endsWith("/") ? base : base + "/",
      typeof location === "undefined" ? "http://localhost" : location.origin,
    ),
  );
  if (import.meta.env.DEV && typeof location !== "undefined") {
    const mock = new URLSearchParams(location.search).get("mock");
    if (mock) url.searchParams.set("mock", mock);
  }
  const response = await fetch(url, { signal, credentials: "omit" });
  if (!response.ok) throw new ApiError(response.status);
  return schema.parse(await response.json());
}
export const summaryQuery = queryOptions({
  queryKey: ["summary"],
  queryFn: ({ signal }) => request("summary", summarySchema, signal),
  refetchInterval: 60_000,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
  retry: 1,
});
export const historyQuery = infiniteQueryOptions({
  queryKey: ["incidents"],
  initialPageParam: null as string | null,
  queryFn: ({ signal, pageParam }) =>
    request(
      `incidents${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ""}`,
      incidentPageSchema,
      signal,
    ),
  getNextPageParam: (last) => last.next ?? undefined,
});
export const incidentQuery = (id: string) =>
  queryOptions({
    queryKey: ["incident", id],
    queryFn: ({ signal }) => request(`incidents/${encodeURIComponent(id)}`, incidentSchema, signal),
    retry: false,
    refetchInterval: (query) =>
      query.state.data && !["resolved", "completed"].includes(query.state.data.state)
        ? 60_000
        : false,
    refetchIntervalInBackground: false,
  });
