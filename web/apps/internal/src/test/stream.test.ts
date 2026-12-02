import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { connectStream, invalidateMessage, reconnectDelay, type Connection } from "../lib/stream";
import { FakeEventSource, installEventSource, json } from "./harness";

let client: QueryClient;
let invalidate: MockInstance<QueryClient["invalidateQueries"]>;
beforeEach(() => {
  client = new QueryClient();
  invalidate = vi.spyOn(client, "invalidateQueries").mockResolvedValue();
  installEventSource();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("invalidation hints", () => {
  it("invalidates the query key named by the topic", () => {
    invalidateMessage(client, { topic: "nodes" });
    expect(invalidate.mock.calls).toEqual([[{ queryKey: ["nodes"] }]]);
  });
  it.each(["checks", "workloads", "incidents"])("also refreshes services after %s", (topic) => {
    invalidateMessage(client, { topic });
    expect(invalidate.mock.calls).toEqual([[{ queryKey: [topic] }], [{ queryKey: ["services"] }]]);
  });
  it("ignores unknown topics and malformed messages", () => {
    invalidateMessage(client, { topic: "secrets" });
    invalidateMessage(client, "nodes");
    invalidateMessage(client, null);
    expect(invalidate).not.toHaveBeenCalled();
  });
});

it("backs off exponentially from 1 s up to 30 s", () => {
  expect([1, 2, 3, 4, 5, 6, 7, 20].map(reconnectDelay)).toEqual([
    1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000,
  ]);
});

describe("connectStream", () => {
  function connect() {
    const states: Connection["state"][] = [];
    const expired = vi.fn();
    const stop = connectStream(client, (c) => states.push(c.state), expired);
    return { states, expired, stop };
  }

  it("goes live on open and invalidates hinted topics", () => {
    const { states } = connect();
    const source = FakeEventSource.latest;
    expect(source.url).toBe("/api/v1/stream");
    source.emitOpen();
    expect(states).toEqual(["live"]);
    invalidate.mockClear();
    source.emitMessage({ topic: "overview" });
    source.emitRaw("not json");
    expect(invalidate.mock.calls).toEqual([[{ queryKey: ["overview"] }]]);
  });

  it("reopens at once after a planned reconnect without invalidating anything", () => {
    const { states } = connect();
    const first = FakeEventSource.latest;
    first.emitOpen();
    invalidate.mockClear();
    first.emit("reconnect");
    expect(first.closed).toBe(true);
    expect(FakeEventSource.instances).toHaveLength(2);
    FakeEventSource.latest.emitOpen();
    expect(invalidate).not.toHaveBeenCalled();
    expect(states).toEqual(["live", "live"]);
  });

  it("backs off after a failure and invalidates everything on reconnect", async () => {
    vi.useFakeTimers();
    const { states } = connect();
    FakeEventSource.latest.emitOpen();
    invalidate.mockClear();
    await FakeEventSource.latest.emitError();
    expect(states.at(-1)).toBe("reconnecting");
    vi.advanceTimersByTime(999);
    expect(FakeEventSource.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.instances).toHaveLength(2);
    FakeEventSource.latest.emitOpen();
    expect(invalidate).toHaveBeenCalledWith();
  });

  it("checks GET me after three failures and stops when signed out", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => json({ error: "unauthorized" }, 401));
    vi.stubGlobal("fetch", fetchMock);
    const { states, expired } = connect();
    for (let attempt = 1; attempt <= 3; attempt++) {
      await FakeEventSource.latest.emitError();
      if (attempt < 3) vi.advanceTimersByTime(reconnectDelay(attempt));
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toMatch(/\/api\/v1\/me$/);
    expect(states).toEqual(["reconnecting", "reconnecting", "offline"]);
    expect(expired).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(FakeEventSource.instances).toHaveLength(3);
  });

  it("keeps reconnecting while still signed in", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ email: "owner@example.com" })),
    );
    const { expired } = connect();
    for (let attempt = 1; attempt <= 3; attempt++) {
      await FakeEventSource.latest.emitError();
      vi.advanceTimersByTime(reconnectDelay(attempt));
    }
    expect(expired).not.toHaveBeenCalled();
    expect(FakeEventSource.instances).toHaveLength(4);
  });

  it("closes the source and cancels the retry when stopped", async () => {
    vi.useFakeTimers();
    const { stop } = connect();
    await FakeEventSource.latest.emitError();
    stop();
    vi.advanceTimersByTime(60_000);
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.latest.closed).toBe(true);
  });
});
