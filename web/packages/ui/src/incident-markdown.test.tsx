import { afterEach, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { IncidentMarkdown, safeLink } from "./incident-markdown";

afterEach(cleanup);
const show = (markdown: string) =>
  render(<IncidentMarkdown>{markdown}</IncidentMarkdown>).container;

it("shows raw HTML as text instead of rendering it", () => {
  const html = show('<script>alert(1)</script><b onclick="x()">bold</b>\n\n<img src="x">');
  expect(html.querySelector("script, b, img")).toBeNull();
  expect(html.textContent).toContain("bold");
});

it("links only https and mailto targets, in a new tab", () => {
  const html = show(
    [
      "[ok](https://example.com)",
      "[mail](mailto:owner@example.com)",
      "[js](javascript:alert(1))",
      "[http](http://example.com)",
      "[relative](/admin)",
      "[data](data:text/html,hi)",
    ].join(" "),
  );
  const links = [...html.querySelectorAll("a")];
  expect(links.map((a) => a.getAttribute("href"))).toEqual([
    "https://example.com",
    "mailto:owner@example.com",
  ]);
  for (const a of links) {
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
  }
  for (const label of ["js", "http", "relative", "data"])
    expect([...html.querySelectorAll("span")].some((s) => s.textContent === label)).toBe(true);
});

it("does not render images", () => {
  const html = show("![tracker](https://example.com/pixel.png)");
  expect(html.querySelector("img")).toBeNull();
});

it("renders the allowed Markdown and shifts headings to start at h3", () => {
  const html = show("# Title\n\n## Sub\n\n- *one*\n- `two`\n\n| a | b |\n| - | - |\n| 1 | 2 |");
  expect(html.querySelector("h1, h2")).toBeNull();
  expect([...html.querySelectorAll("h3")].map((h) => h.textContent)).toEqual(["Title", "Sub"]);
  expect(html.querySelector("ul em")?.textContent).toBe("one");
  expect(html.querySelector("code")?.textContent).toBe("two");
  expect(html.querySelector("table td")?.textContent).toBe("1");
});

it("accepts only https and mailto as safe links", () => {
  expect(safeLink("HTTPS://example.com")).toBe("HTTPS://example.com");
  expect(safeLink("mailto:a@b.c")).toBe("mailto:a@b.c");
  expect(safeLink(" javascript:alert(1)")).toBeUndefined();
  expect(safeLink("//evil.example")).toBeUndefined();
  expect(safeLink(undefined)).toBeUndefined();
});
