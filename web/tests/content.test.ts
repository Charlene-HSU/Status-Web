import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

// Content checks for site.yaml (see the apps' AGENTS.md, "User-facing content").
const root = join(import.meta.dirname, "..");
const load = (app: string) =>
  parse(readFileSync(join(root, app, "src/content/site.yaml"), "utf8")) as {
    ui: Record<string, unknown>;
  };
const placeholders = (value: string) => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

/** Every literal key passed to the app's copy helper, e.g. copy("retry") or text("retry"). */
function usedKeys(app: string, helper: string) {
  const dir = join(root, app, "src");
  const pattern = new RegExp(String.raw`\b${helper}\(\s*"([\w-]+)"`, "g");
  return [
    ...new Set(
      readdirSync(dir, { recursive: true, encoding: "utf8" })
        .filter((file) => /\.tsx?$/.test(file) && !/(\.test\.|(^|\/)test\/)/.test(file))
        .flatMap((file) =>
          [...readFileSync(join(dir, file), "utf8").matchAll(pattern)].map((m) => m[1]),
        ),
    ),
  ];
}

const statuses = [
  "operational",
  "degraded",
  "partial_outage",
  "major_outage",
  "maintenance",
  "unknown",
];
const incidentStates = [
  "investigating",
  "identified",
  "monitoring",
  "resolved",
  "scheduled",
  "in_progress",
  "completed",
];

describe("public site.yaml", () => {
  const { ui } = load("apps/public");

  it.each(Object.entries(ui))(
    "%s is filled in both languages with matching placeholders",
    (_, value) => {
      expect(value).toMatchObject({ en: expect.any(String), "zh-TW": expect.any(String) });
      const pair = value as { en: string; "zh-TW": string };
      expect(pair.en.trim()).not.toBe("");
      expect(pair["zh-TW"].trim()).not.toBe("");
      expect(placeholders(pair["zh-TW"])).toEqual(placeholders(pair.en));
    },
  );

  it("defines every key the components ask for", () => {
    const keys = usedKeys("apps/public", "copy");
    expect(keys.length).toBeGreaterThan(10);
    expect(keys.filter((key) => !(key in ui))).toEqual([]);
  });
});

describe("internal site.yaml", () => {
  const { ui } = load("apps/internal");

  it("holds plain, non-empty Traditional Chinese strings", () => {
    for (const [key, value] of Object.entries(ui)) {
      expect(typeof value, key).toBe("string");
      expect((value as string).trim(), key).not.toBe("");
    }
  });

  it("defines every key the components ask for", () => {
    const keys = usedKeys("apps/internal", "text");
    expect(keys.length).toBeGreaterThan(20);
    expect(keys.filter((key) => !(key in ui))).toEqual([]);
  });

  it("labels every status, impact and incident state", () => {
    const needed = [
      ...statuses,
      ...incidentStates,
      "minor",
      "major",
      "critical",
      "live",
      "reconnecting",
      "offline",
    ];
    expect(needed.filter((key) => !(key in ui))).toEqual([]);
  });
});
