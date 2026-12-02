import { expect, it } from "vitest";
import { age, bytes, cpu, date, percentage } from "../lib/format";
import { filtersSchema } from "../lib/filters";
import { localized, template, text } from "../lib/content";

const now = Date.parse("2026-01-02T00:00:00Z");
const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();

it("formats ages like kubectl", () => {
  expect(age(null, now)).toBe("—");
  expect(age(ago(45), now)).toBe("45s");
  expect(age(ago(12 * 60 + 30), now)).toBe("12m");
  expect(age(ago(3 * 3600 + 59), now)).toBe("3h");
  expect(age(ago(5 * 86400), now)).toBe("5d");
  expect(age(new Date(now + 5000).toISOString(), now)).toBe("0s");
});

it("formats bytes in MiB and GiB", () => {
  expect(bytes(null)).toBe("—");
  expect(bytes(512 * 2 ** 20)).toBe("512 MiB");
  expect(bytes(3 * 2 ** 30)).toBe("3 GiB");
  expect(bytes(1.25 * 2 ** 30)).toBe("1.3 GiB");
});

it("formats CPU millicores and percentages without rounding up", () => {
  expect(cpu(null)).toBe("—");
  expect(cpu(830.9)).toBe("830m");
  expect(percentage(null)).toBe("—");
  expect(percentage(0.99996)).toBe("99.99%");
  expect(percentage(1)).toBe("100%");
});

it("formats dates for zh-TW", () => {
  const value = date("2026-03-04T05:06:07Z");
  expect(value).toMatch(/2026年3月4日/);
});

it("falls back to safe defaults for invalid search params", () => {
  expect(filtersSchema.parse({ kind: "Pod", since: "1y", sort: "age", desc: "x" })).toMatchObject({
    kind: undefined,
    since: "1h",
    sort: "name",
    desc: false,
    q: "",
  });
});

it("resolves copy, templates and localized values", () => {
  expect(text("overview")).toBe("總覽");
  expect(text("missing-key")).toBe("missing-key");
  expect(template(text("updated"), { time: "5s" })).toBe("最後更新：5s");
  expect(template("{a} {b}", { a: 1 })).toBe("1 {b}");
  expect(localized({ en: "Website", "zh-TW": "網站" })).toBe("網站");
  expect(localized({ en: "Website", "zh-TW": "" })).toBe("Website");
  expect(localized("plain")).toBe("plain");
});
