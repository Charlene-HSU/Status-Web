import { expect, it } from "vitest";
import { makeSummary } from "./fixtures";
import { statusSchema, summarySchema } from "./index";
it.each(statusSchema.options)("parses the %s public fixture and strips extra fields", (state) => {
  const data = summarySchema.parse({ ...makeSummary(state), namespace: "private" });
  expect(data.overall).toBe(state);
  expect(data.groups[0].services[0].days).toHaveLength(90);
  expect(data).not.toHaveProperty("namespace");
});
