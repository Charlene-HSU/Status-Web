import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { text } from "../lib/content";
import { goLive, installEventSource, json, mockApi, renderApp } from "./harness";

beforeEach(() => installEventSource());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Call = [URL, RequestInit];
const writes = (fetchMock: ReturnType<typeof mockApi>) =>
  (fetchMock.mock.calls as unknown as Call[])
    .filter(([, init]) => init?.method && init.method !== "GET")
    .map(([url, init]) => ({
      path: new URL(String(url)).pathname,
      method: init.method,
      body: JSON.parse(String(init.body)),
    }));

async function open(path: string, fetchMock = mockApi("default")) {
  const user = userEvent.setup();
  const app = renderApp(path);
  await goLive();
  await screen.findByRole("button", { name: /儲存/ });
  return { user, fetchMock, ...app };
}
const titleInput = () => screen.getAllByLabelText(text("title"))[0];
const dialog = () => screen.queryByRole("alertdialog");

it("rejects a save without a title or an affected service", async () => {
  const { user, fetchMock } = await open("/incidents/new/");
  await user.click(screen.getByRole("button", { name: text("saveDraft") }));
  expect((await screen.findByRole("alert")).textContent).toBe(text("validation"));
  await user.type(titleInput(), "網站中斷");
  await user.click(screen.getByRole("button", { name: text("saveDraft") }));
  expect((await screen.findByRole("alert")).textContent).toBe(text("validation"));
  expect(writes(fetchMock)).toEqual([]);
});

it("saves a new incident as a draft without asking, then opens it", async () => {
  const { user, fetchMock, router } = await open("/incidents/new/");
  await user.type(titleInput(), "網站中斷");
  await user.click(await screen.findByRole("checkbox", { name: "網站" }));
  await user.click(screen.getByRole("button", { name: text("saveDraft") }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/incidents/created/"));
  expect(dialog()).toBeNull();
  expect(writes(fetchMock)).toEqual([
    {
      path: "/api/v1/incidents",
      method: "POST",
      body: {
        title: { en: "", "zh-TW": "網站中斷" },
        impact: "minor",
        affectedServiceIds: ["website"],
        published: false,
      },
    },
  ]);
  expect(await screen.findByText(text("saved"))).toBeTruthy();
  expect(screen.getByRole("button", { name: text("publish") })).toBeTruthy();
});

it("asks for confirmation before publishing a draft", async () => {
  const { user, fetchMock } = await open("/incidents/incident-0/");
  await user.click(screen.getByRole("button", { name: text("publish") }));
  const confirm = await screen.findByRole("alertdialog");
  expect(confirm.textContent).toContain(text("confirmDescription"));
  await user.click(within(confirm).getByRole("button", { name: text("cancel") }));
  await waitFor(() => expect(dialog()).toBeNull());
  expect(writes(fetchMock)).toEqual([]);

  await user.click(screen.getByRole("button", { name: text("publish") }));
  await user.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", { name: text("confirm") }),
  );
  await waitFor(() => expect(writes(fetchMock)).toHaveLength(1));
  expect(writes(fetchMock)[0]).toMatchObject({
    path: "/api/v1/incidents/incident-0",
    method: "PATCH",
    body: { published: true, revision: 1 },
  });
  await waitFor(() => expect(screen.queryByRole("button", { name: text("publish") })).toBeNull());
});

it("asks for confirmation before updating a published incident", async () => {
  const { user, fetchMock } = await open("/incidents/maintenance-1/");
  await user.type(screen.getAllByLabelText(text("body"))[0], "維護開始");
  await user.click(screen.getByRole("button", { name: text("addUpdate") }));
  const confirm = await screen.findByRole("alertdialog");
  await user.click(within(confirm).getByRole("button", { name: text("confirm") }));
  await waitFor(() => expect(writes(fetchMock)).toHaveLength(1));
  expect(writes(fetchMock)[0]).toEqual({
    path: "/api/v1/incidents/maintenance-1/updates",
    method: "POST",
    body: { state: "scheduled", body: { en: "", "zh-TW": "維護開始" }, revision: 1 },
  });
});

it("keeps the form filled and shows the error when a save fails", async () => {
  const fetchMock = mockApi("default", (_, init) =>
    init.method === "PATCH" ? json({ error: "conflict" }, 409) : undefined,
  );
  const { user } = await open("/incidents/incident-0/", fetchMock);
  await user.clear(titleInput());
  await user.type(titleInput(), "新標題");
  await user.click(screen.getByRole("button", { name: text("save") }));
  expect((await screen.findByRole("alert")).textContent).toBe(text("saveError"));
  expect((titleInput() as HTMLInputElement).value).toBe("新標題");
});

it("previews the body with the shared, safe Markdown renderer", async () => {
  const { user } = await open("/incidents/incident-0/");
  await user.click(screen.getAllByLabelText(text("body"))[0]);
  await user.paste("**重點** <b>raw</b> [bad](javascript:alert(1)) [ok](https://example.com)");
  await user.click(screen.getAllByRole("tab", { name: text("preview") })[0]);
  const panel = await waitFor(() => {
    const strong = document.querySelector("[role=tabpanel] strong");
    expect(strong?.textContent).toBe("重點");
    return strong!.closest("[role=tabpanel]") as HTMLElement;
  });
  expect(panel.querySelector("b")).toBeNull();
  const links = [...panel.querySelectorAll("a")].map((a) => a.getAttribute("href"));
  expect(links).toEqual(["https://example.com"]);
  expect(within(panel).getByText("bad").tagName).toBe("SPAN");
});

it("blocks navigation away from unsaved changes until the owner confirms", async () => {
  const { user, router } = await open("/incidents/incident-0/");
  await user.type(titleInput(), "！");
  const overview = within(screen.getByRole("navigation")).getByRole("link", {
    name: text("overview"),
  });
  await user.click(overview);
  const confirm = await screen.findByRole("alertdialog");
  expect(confirm.textContent).toContain(text("discardTitle"));
  await user.click(within(confirm).getByRole("button", { name: text("cancel") }));
  await waitFor(() => expect(dialog()).toBeNull());
  expect(router.state.location.pathname).toBe("/incidents/incident-0/");

  await user.click(overview);
  await user.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", { name: text("discard") }),
  );
  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
});

it("lets the owner leave a form with no changes", async () => {
  const { user, router } = await open("/incidents/incident-0/");
  await user.click(
    within(screen.getByRole("navigation")).getByRole("link", { name: text("overview") }),
  );
  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  expect(dialog()).toBeNull();
});
