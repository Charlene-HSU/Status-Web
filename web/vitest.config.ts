import { defineConfig } from "vitest/config";
import yaml from "@modyfi/vite-plugin-yaml";

export default defineConfig({
  plugins: [yaml()],
  test: { environment: "jsdom", include: ["**/src/**/*.test.{ts,tsx}", "tests/**/*.test.ts"] },
});
