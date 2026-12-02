import { site } from "./lib/content";
import { t } from "./lib/i18n";
import { renderToString } from "react-dom/server";
import { RouterProvider } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@status-web/ui";
import { makeRouter } from "./router";
export async function render(url: string) {
  if (url === "/404.html")
    return renderToString(
      <main className="mx-auto max-w-content p-8">
        <h1 className="text-h1">
          {t(site.ui.notFound, "en")} / {t(site.ui.notFound, "zh-TW")}
        </h1>
        <a href={new URL("en/", site.meta.url).pathname}>English</a> ·{" "}
        <a href={new URL("zh-TW/", site.meta.url).pathname}>繁體中文</a>
      </main>,
    );
  const router = makeRouter(url);
  await router.load();
  return renderToString(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
