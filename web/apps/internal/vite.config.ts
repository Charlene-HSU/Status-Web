import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import yaml from "@modyfi/vite-plugin-yaml";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import { fileURLToPath } from "node:url";
import { mockApi } from "./src/mocks/middleware";

export default defineConfig(({ mode }) => ({
  plugins: [
    {
      name: "dev-csp",
      apply: "serve",
      transformIndexHtml: (html) =>
        html.replace(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/i, ""),
    },
    tanstackRouter({ target: "react", autoCodeSplitting: false }),
    react(),
    tailwind(),
    yaml(),
    ...(mode === "api" ? [] : [mockApi()]),
  ],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: { target: "es2022" },
  ssr: { noExternal: ["@status-web/ui", "@status-web/api-types"] },
  server: {
    port: 5174,
    strictPort: true,
    ...(mode === "api"
      ? { proxy: { "/api": process.env.STATUS_INTERNAL_API_PROXY || "http://127.0.0.1:8082" } }
      : {}),
  },
}));
