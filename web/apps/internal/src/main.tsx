import { createRoot } from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toast, TooltipProvider } from "@status-web/ui";
import { router } from "./router";
import "./index.css";
const client = new QueryClient();
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <TooltipProvider>
      <Toast.Provider>
        <RouterProvider router={router} />
      </Toast.Provider>
    </TooltipProvider>
  </QueryClientProvider>,
);
