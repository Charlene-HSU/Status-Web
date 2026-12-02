import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, AuthExpired, meQuery, request, saveIncident } from "../lib/api";
import { meSchema, type IncidentInput } from "@status-web/api-types/internal";
import { json } from "./harness";

afterEach(() => vi.unstubAllGlobals());

const signedOut: [string, () => Response][] = [
  [
    "an opaque redirect",
    () => ({ type: "opaqueredirect", status: 0, ok: false, headers: new Headers() }) as Response,
  ],
  ["a 401", () => json({ error: "unauthorized" }, 401)],
  ["a 403", () => json({ error: "forbidden" }, 403)],
  [
    "an HTML login page",
    () => new Response("<html></html>", { headers: { "Content-Type": "text/html" } }),
  ],
];

describe.each(signedOut)("%s", (_, response) => {
  it("means signed out and is announced once", async () => {
    const fetchMock = vi.fn(async () => response());
    vi.stubGlobal("fetch", fetchMock);
    const announced = vi.fn();
    window.addEventListener("status:auth-expired", announced);
    await expect(request("me", meSchema)).rejects.toBeInstanceOf(AuthExpired);
    window.removeEventListener("status:auth-expired", announced);
    expect(announced).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

it("never retries a signed-out request, and retries other errors once", () => {
  const retry = meQuery.retry as (count: number, error: Error) => boolean;
  expect(retry(0, new AuthExpired())).toBe(false);
  expect(retry(0, new ApiError(503))).toBe(true);
  expect(retry(1, new ApiError(503))).toBe(false);
});

it("requests same-origin JSON without following redirects or caching", async () => {
  const fetchMock = vi.fn(async () => json({ email: "owner@example.com" }));
  vi.stubGlobal("fetch", fetchMock);
  await expect(request("me", meSchema)).resolves.toEqual({ email: "owner@example.com" });
  const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
  expect(url.pathname).toBe("/api/v1/me");
  expect(init).toMatchObject({ redirect: "manual", credentials: "same-origin", cache: "no-store" });
});

it("sends writes as JSON with the right method", async () => {
  const fetchMock = vi.fn(async () => json({ error: "conflict" }, 409));
  vi.stubGlobal("fetch", fetchMock);
  const input: IncidentInput = {
    title: "Down",
    impact: "minor",
    affectedServiceIds: ["website"],
    published: false,
  };
  await expect(saveIncident(input, "a b")).rejects.toEqual(new ApiError(409));
  const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
  expect(url.pathname).toBe("/api/v1/incidents/a%20b");
  expect(init.method).toBe("PATCH");
  expect(init.headers).toMatchObject({ "Content-Type": "application/json" });
});

it("treats a response that does not match the schema as a failure", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => json({ email: "not an email" })),
  );
  await expect(request("me", meSchema)).rejects.toThrow();
});
