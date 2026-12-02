import { afterEach, describe, expect, it } from "vitest";
import { statusSchema } from "@status-web/api-types";
import { makeSummary } from "@status-web/api-types/fixtures";
import { statusMeta, statusOrder } from "@status-web/ui";
import { absoluteTime, relativeTime, uptime } from "./format";
import { normalizeLang, t, template } from "./i18n";
import { site } from "./content";

it("rounds down and distinguishes no observations from complete uptime", () => {
  expect(uptime(0.99996, "en", "No data")).toBe("99.99%");
  expect(uptime(0.999999, "en", "No data")).toBe("99.99%");
  expect(uptime(1, "en", "No data")).toBe("100%");
  expect(uptime(0.5, "zh-TW", "無資料")).toBe("50.00%");
  expect(uptime(0, "en", "No data")).toBe("0.00%");
  expect(uptime(null, "en", "No data")).toBe("No data");
});

describe("relative times", () => {
  const now = Date.parse("2026-06-01T12:00:00Z");
  const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();
  it.each([
    [30, "en", "30 seconds ago"],
    [12 * 60, "en", "12 minutes ago"],
    [3 * 3600, "en", "3 hours ago"],
    [86400, "en", "yesterday"],
    [12 * 60, "zh-TW", "12 分鐘前"],
    [3 * 3600, "zh-TW", "3 小時前"],
  ] as const)("%i seconds ago in %s is %s", (seconds, lang, expected) => {
    expect(relativeTime(ago(seconds), lang, now)).toBe(expected);
  });
});

describe("absolute times", () => {
  const original = process.env.TZ;
  afterEach(() => {
    process.env.TZ = original;
  });
  it("use the visitor's time zone with its short name", () => {
    process.env.TZ = "Asia/Taipei";
    expect(absoluteTime("2026-06-01T06:05:00Z", "en")).toMatch(/2:05:00\s?PM GMT\+8/);
    expect(absoluteTime("2026-06-01T06:05:00Z", "zh-TW")).toMatch(/2026年6月1日.*GMT\+8/);
    process.env.TZ = "UTC";
    expect(absoluteTime("2026-06-01T06:05:00Z", "en")).toMatch(/6:05:00\s?AM UTC/);
  });
});

describe("languages", () => {
  it("maps every zh locale to zh-TW and everything else to en", () => {
    expect(["zh", "zh-CN", "zh-Hant-HK", "ZH-tw"].map(normalizeLang)).toEqual(
      Array(4).fill("zh-TW"),
    );
    expect(["en-GB", "ja", ""].map(normalizeLang)).toEqual(["en", "en", "en"]);
  });
  it("falls back to the other language when one is missing", () => {
    expect(t({ en: "Website", "zh-TW": "" }, "zh-TW")).toBe("Website");
    expect(t({ en: "", "zh-TW": "網站" }, "en")).toBe("網站");
    expect(t("plain", "en")).toBe("plain");
    expect(template("{a} and {b}", { a: 1 })).toBe("1 and {b}");
  });
});

describe("status vocabulary", () => {
  it.each(statusSchema.options)("%s has a color, an icon and labels in both languages", (s) => {
    expect(statusMeta[s].icon).toBeDefined();
    expect(statusMeta[s].color).toMatch(/^text-(green|yellow|red|blue|gray)$/);
    for (const lang of ["en", "zh-TW"] as const) {
      expect(t(site.ui[s], lang)).toBeTruthy();
      expect(t(site.ui[`banner_${s}`], lang)).toBeTruthy();
    }
  });

  it("ranks unknown above maintenance and operational", () => {
    expect(statusOrder).toEqual([
      "major_outage",
      "partial_outage",
      "degraded",
      "unknown",
      "maintenance",
      "operational",
    ]);
    expect(new Set(statusOrder)).toEqual(new Set(statusSchema.options));
  });

  it.each(statusSchema.options)("the %s fixture reports its worst service as overall", (s) => {
    const data = makeSummary(s);
    const worst = data.groups
      .flatMap((g) => g.services.map((service) => service.status))
      .sort((a, b) => statusOrder.indexOf(a) - statusOrder.indexOf(b))[0];
    expect(data.overall).toBe(worst);
  });
});
