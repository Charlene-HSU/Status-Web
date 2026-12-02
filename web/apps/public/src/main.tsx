import { createRoot, hydrateRoot } from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@status-web/ui";
import { makeRouter } from "./router";
import "./index.css";
const router = makeRouter();
const queryClient = new QueryClient();
const app = (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <RouterProvider router={router} />
    </TooltipProvider>
  </QueryClientProvider>
);
await router.load();
const root = document.getElementById("root")!;
if (root.dataset.hydrate === "true" && !location.search) hydrateRoot(root, app);
else createRoot(root).render(app);
