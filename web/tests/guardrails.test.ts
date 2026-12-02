import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Code rules shared by both apps and the UI package (see the apps' AGENTS.md).
const root = join(import.meta.dirname, "..");
const sourceDirs = ["apps/public/src", "apps/internal/src", "packages/ui/src"];

function sources(extensions = /\.(tsx?|css)$/) {
  return sourceDirs.flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
      .filter((file) => extensions.test(file))
      .filter((file) => !/(\.test\.tsx?$|routeTree\.gen\.ts$|(^|\/)test\/)/.test(file))
      .map((file) => {
        const path = join(dir, file);
        return { path, code: readFileSync(join(root, path), "utf8") };
      }),
  );
}

function offenders(pattern: RegExp, files = sources(), allowed: string[] = []) {
  return files
    .filter(({ path }) => !allowed.includes(path))
    .flatMap(({ path, code }) =>
      code
        .split("\n")
        .map((line, index) => ({ line, index }))
        .filter(({ line }) => new RegExp(pattern.source, pattern.flags.replace("g", "")).test(line))
        .map(({ line, index }) => `${path}:${index + 1}: ${line.trim()}`),
    );
}

const palettes =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";

describe("styling", () => {
  it("uses no arbitrary Tailwind values", () => {
    // Arbitrary variants such as [&_td]:p-4 are allowed; values such as w-[13px] are not.
    expect(offenders(/(^|[\s"'`:])!?-?[a-z][a-z0-9-]*-\[[^\]]+\]/)).toEqual([]);
  });

  it("uses no Tailwind defaults that tokens.css resets", () => {
    const reset = new RegExp(
      String.raw`(^|[\s"'\x60:])(text-(xs|sm|base|lg|\d?xl)|(text|bg|border|fill|stroke|ring|outline|divide|from|to|via)-(${palettes})-\d{2,3}|(text|bg|border)-white|shadow(-\w+)?|font-(serif|display))(?=[\s"'\x60/]|$)`,
    );
    expect(offenders(reset)).toEqual([]);
  });
});

describe("components", () => {
  it("renders interactive elements only through the Base UI primitives", () => {
    expect(
      offenders(/<(button|input|select|textarea)\b/, sources(/\.tsx$/), [
        "packages/ui/src/primitives.tsx",
      ]),
    ).toEqual([]);
  });

  it("imports lucide icons by name", () => {
    expect(offenders(/import\s+\*\s+as\s+\w+\s+from\s+["']lucide-react["']/)).toEqual([]);
  });

  it("never injects raw HTML", () => {
    expect(offenders(/dangerouslySetInnerHTML|rehype-raw|\.innerHTML\s*=/)).toEqual([]);
  });

  it("uses no root-relative hrefs (router links and content paths only)", () => {
    expect(offenders(/\bhref=["']\//, sources(/\.tsx$/))).toEqual([]);
  });

  it("touches localStorage only in the public language helper", () => {
    expect(offenders(/localStorage/, sources(), ["apps/public/src/lib/i18n.ts"])).toEqual([]);
  });
});

describe.each(["apps/public", "apps/internal"])("%s/index.html", (app) => {
  const html = readFileSync(join(root, app, "index.html"), "utf8");

  it("loads no third-party scripts and no inline scripts", () => {
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
    expect(scripts.length).toBeGreaterThan(0);
    for (const [, attributes, body] of scripts) {
      const src = attributes.match(/\bsrc="([^"]+)"/)?.[1];
      expect(src, relative(root, app)).toMatch(/^\/src\//);
      expect(body.trim()).toBe("");
    }
    expect(html).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
  });

  it("sets a self-only Content Security Policy", () => {
    expect(html).toMatch(/http-equiv="Content-Security-Policy"/);
    expect(html).toMatch(/default-src 'self'/);
    expect(html).toMatch(/connect-src 'self'/);
    expect(html).toMatch(/frame-src 'none'/);
  });
});

it("keeps the internal dashboard out of search engines", () => {
  const html = readFileSync(join(root, "apps/internal/index.html"), "utf8");
  expect(html).toMatch(/<meta name="robots" content="noindex, nofollow"/);
  expect(html).toMatch(/<html lang="zh-TW">/);
  const robots = readFileSync(join(root, "apps/internal/public/robots.txt"), "utf8");
  expect(robots).toMatch(/Disallow:\s*\/\s*$/m);
});
