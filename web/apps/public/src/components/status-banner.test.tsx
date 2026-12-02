import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider, statusMeta } from "@status-web/ui";
import { makeSummary } from "@status-web/api-types/fixtures";
import type { Summary } from "@status-web/api-types";
import { site } from "../lib/content";
import { t, type Lang } from "../lib/i18n";
import { StatusBanner } from "./status-banner";

afterEach(cleanup);

const now = Date.parse("2026-06-01T12:00:00Z");
const summary = (overall: Summary["overall"], ageSeconds = 0): Summary => ({
  ...makeSummary(overall, new Date(now)),
  generatedAt: new Date(now - ageSeconds * 1000).toISOString(),
});

function show(lang: Lang, props: Partial<Parameters<typeof StatusBanner>[0]> = {}) {
  const retry = vi.fn();
  render(
    <TooltipProvider>
      <StatusBanner lang={lang} loading={false} error={false} retry={retry} now={now} {...props} />
    </TooltipProvider>,
  );
  const heading = screen.getByRole("heading", { level: 1 });
  return { retry, heading, copy: (key: string) => t(site.ui[key], lang) };
}

describe.each(["en", "zh-TW"] as const)("in %s", (lang) => {
  it("shows the loading state, never operational, before the first response", () => {
    const { heading, copy } = show(lang, { loading: true });
    expect(heading.textContent).toBe(copy("loading"));
    expect(heading.className).toContain("text-gray");
    expect(screen.queryByText(copy("banner_operational"))).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows unknown with the fetch error and a retry button when nothing loaded", async () => {
    const { heading, copy, retry } = show(lang, { error: true });
    expect(heading.textContent).toBe(copy("fetchError"));
    expect(heading.className).not.toContain(statusMeta.operational.color);
    await userEvent.click(screen.getByRole("button", { name: copy("retry") }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("keeps the last data with the stale notice when a refetch fails", () => {
    const { heading, copy } = show(lang, { data: summary("degraded"), error: true });
    expect(heading.textContent).toBe(copy("banner_degraded"));
    expect(heading.className).toContain(statusMeta.degraded.color);
    expect(screen.getByRole("status").textContent).toBe(copy("stale"));
    expect(screen.getByRole("button", { name: copy("retry") })).toBeTruthy();
  });

  it("adds the stale notice once data is older than staleAfterSeconds", () => {
    const { heading, copy } = show(lang, {
      data: summary("operational", site.staleAfterSeconds + 60),
    });
    expect(heading.textContent).toBe(copy("banner_operational"));
    expect(heading.className).toContain(statusMeta.operational.color);
    expect(screen.getByRole("status").textContent).toBe(copy("stale"));
  });

  it("shows fresh data with its last-updated time and no notice", () => {
    const data = summary("major_outage", 30);
    const { heading, copy } = show(lang, { data });
    expect(heading.textContent).toBe(copy("banner_major_outage"));
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.querySelector("time")?.getAttribute("dateTime")).toBe(data.generatedAt);
  });
});
