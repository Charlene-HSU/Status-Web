import { defineConfig } from "vitest/config";
import { parse } from "yaml";

export default defineConfig({
  plugins: [
    {
      name: "test-yaml",
      transform(source, id) {
        if (id.endsWith(".yaml")) return "export default " + JSON.stringify(parse(source));
      },
    },
  ],
  esbuild: { jsx: "automatic" },
  test: { environment: "jsdom", include: ["**/src/**/*.test.{ts,tsx}", "tests/**/*.test.ts"] },
});
