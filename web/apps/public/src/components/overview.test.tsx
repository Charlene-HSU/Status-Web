import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { makeSummary } from "@status-web/api-types/fixtures";
import { TooltipProvider } from "@status-web/ui";
import { summaryQuery } from "../lib/api";
import { t } from "../lib/i18n";
import { makeRouter } from "../router";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each(["en", "zh-TW"] as const)("links services that have a website in %s", async (lang) => {
  vi.stubGlobal("scrollTo", vi.fn());
  const summary = makeSummary();
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(summaryQuery.queryKey, summary);
  const router = makeRouter(`/${lang}/`);
  await router.load();
  render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  );

  for (const service of summary.groups[0].services) {
    const name = t(service.name, lang);
    const heading = await screen.findByRole("heading", { level: 3, name });
    if (service.url) {
      expect(within(heading).getByRole("link", { name }).getAttribute("href")).toBe(service.url);
    } else {
      expect(within(heading).queryByRole("link")).toBeNull();
    }
  }
});
