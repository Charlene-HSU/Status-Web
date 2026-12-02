import { expect, it } from "vitest";
import { uptime } from "./format";
it("rounds down and distinguishes no observations from complete uptime", () => {
  expect(uptime(0.99996, "en", "No data")).toBe("99.99%");
  expect(uptime(1, "en", "No data")).toBe("100%");
  expect(uptime(null, "en", "No data")).toBe("No data");
});
