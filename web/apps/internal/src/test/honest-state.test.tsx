import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { text } from "../lib/content";
import {
  FakeEventSource,
  allClear,
  goLive,
  installEventSource,
  json,
  mockApi,
  renderApp,
} from "./harness";

beforeEach(() => installEventSource());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const failing = (path: string) => (url: URL) =>
  url.pathname.endsWith(path) ? json({ error: "unavailable" }, 503) : undefined;

describe("overview", () => {
  it("shows all clear only when every source loaded and the stream is fresh", async () => {
    mockApi("healthy", allClear);
    renderApp("/");
    await screen.findByText("2 / 2");
    await waitFor(() => expect(screen.getByText(text("attention"))).toBeTruthy());
    expect(screen.getAllByText(text("stale")).length).toBeGreaterThanOrEqual(5);
    expect(screen.queryByText(text("allClear"))).toBeNull();
    await goLive();
    expect(await screen.findByText(text("allClear"))).toBeTruthy();
    expect(screen.queryByText(text("stale"))).toBeNull();
  });

  it("shows a loading state, never a healthy one, while data is pending", async () => {
    mockApi("healthy", (url, init) =>
      url.pathname.endsWith("/overview") ? new Promise<Response>(() => {}) : allClear(url, init),
    );
    renderApp("/");
    await goLive();
    const status = await screen.findByRole("status");
    expect(status.textContent).toBe(text("loading"));
    // Let every other source settle; overview alone stays pending.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.queryByText(text("allClear"))).toBeNull();
  });

  it("shows the error and a retry button when a request fails with no data", async () => {
    mockApi("healthy", failing("/overview"));
    renderApp("/");
    await goLive();
    const alert = await screen.findByRole("alert", {}, { timeout: 4000 });
    expect(alert.textContent).toContain(text("error"));
    expect(within(alert).getByRole("button", { name: text("retry") })).toBeTruthy();
    expect(screen.queryByText(text("allClear"))).toBeNull();
  });

  it("withholds all clear when any other source failed", async () => {
    mockApi("healthy", (url, init) => failing("/checks")(url) ?? allClear(url, init));
    renderApp("/");
    await goLive();
    await screen.findByText("2 / 2");
    await waitFor(() => expect(screen.getAllByText(text("error")).length).toBeGreaterThan(0), {
      timeout: 4000,
    });
    expect(screen.queryByText(text("allClear"))).toBeNull();
  });

  it("warns in red at the top when the collector stopped reporting", async () => {
    mockApi("collector-down", allClear);
    renderApp("/");
    await goLive();
    const alert = await screen.findByText(text("collectorDown"));
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.className).toContain("text-red");
    expect(screen.getAllByText(text("stale")).length).toBeGreaterThanOrEqual(4);
    expect(screen.queryByText(text("allClear"))).toBeNull();
  });

  it("shows unavailable, never 0, for counts the backend could not compute", async () => {
    mockApi("healthy", (url) =>
      url.pathname.endsWith("/overview")
        ? json({
            generatedAt: new Date().toISOString(),
            heartbeat: new Date().toISOString(),
            k3sVersion: null,
            nodesReady: null,
            nodesTotal: null,
            workloadsHealthy: null,
            workloadsTotal: null,
            failingChecks: null,
            warningEvents: null,
          })
        : undefined,
    );
    renderApp("/");
    await goLive();
    await waitFor(() =>
      expect(screen.getAllByText(text("unavailable"), { exact: false }).length).toBe(5),
    );
    expect(screen.queryByText("0")).toBeNull();
  });

  it("lists what needs attention", async () => {
    mockApi("default");
    renderApp("/");
    await goLive();
    const heading = await screen.findByRole("heading", { name: text("attention") });
    const items = await waitFor(() => {
      const found = within(heading.parentElement!).getAllByRole("listitem");
      expect(found.length).toBeGreaterThanOrEqual(4);
      return found.map((item) => item.textContent).join("\n");
    });
    expect(items).toMatch(/worker-1[\s\S]*demo\/website[\s\S]*Website HTTP/);
    expect(screen.queryByText(text("allClear"))).toBeNull();
  });
});

it("shows unavailable usage when metrics-server is missing", async () => {
  mockApi("no-metrics");
  renderApp("/nodes/worker-1/");
  await goLive();
  expect(await screen.findByText(`${text("cpu")}: ${text("unavailable")}`)).toBeTruthy();
  expect(screen.getByText(`${text("memory")}: ${text("unavailable")}`)).toBeTruthy();
});

it("shows not found for a resource that no longer exists", async () => {
  mockApi("default");
  renderApp("/nodes/gone/");
  await goLive();
  expect(await screen.findByText(text("notFound"), {}, { timeout: 4000 })).toBeTruthy();
});

it("shows live, then reconnecting after a stream failure", async () => {
  mockApi("healthy");
  renderApp("/");
  await goLive();
  expect(await screen.findByText(text("live"))).toBeTruthy();
  await act(() => FakeEventSource.latest.emitError());
  expect(await screen.findByText(text("reconnecting"))).toBeTruthy();
  expect(screen.getAllByText(text("stale")).length).toBeGreaterThan(0);
});

it("shows the expired message once and stops talking to the API when signed out", async () => {
  const fetchMock = mockApi("default", () => json({ error: "unauthorized" }, 401));
  renderApp("/");
  const message = await screen.findByText(text("expired"));
  expect(message.closest("[role=alert]")).toBeTruthy();
  expect(screen.getByRole("button", { name: text("login") })).toBeTruthy();
  await waitFor(() => expect(FakeEventSource.latest.closed).toBe(true));
  const calls = fetchMock.mock.calls.length;
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(fetchMock.mock.calls.length).toBe(calls);
  expect(screen.getAllByText(text("expired"))).toHaveLength(1);
  expect(FakeEventSource.instances).toHaveLength(1);
});
