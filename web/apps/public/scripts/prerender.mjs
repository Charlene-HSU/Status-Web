import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { render } from "../dist-ssr/entry-server.js";
const shell = await readFile("dist/index.html", "utf8");
for (const path of ["/", "/en/", "/zh-TW/", "/en/incidents/", "/zh-TW/incidents/", "/404.html"]) {
  const output = join("dist", path.endsWith("/") ? path + "index.html" : path);
  await mkdir(dirname(output), { recursive: true });
  const body = await render(path);
  if (!body.includes("<h1")) throw new Error("Missing prerendered heading at " + path);
  const html = shell
    .replace('lang="en"', path.startsWith("/zh-TW/") ? 'lang="zh-TW"' : 'lang="en"')
    .replace(
      '<div id="root"></div>',
      () => '<div id="root" data-hydrate="' + !path.endsWith("404.html") + '">' + body + "</div>",
    );
  await writeFile(output, html);
}
