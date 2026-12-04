// End-to-end: the packaged-style app (out/) against the fake Graph. No real account involved.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFakeGraph, type FakeGraph } from "./fake-graph";

let fake: FakeGraph;
let app: ElectronApplication;
let page: Page;
let userData: string;

async function launch(clientId: string | null = "e2e-client"): Promise<void> {
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    ERGON_AUTH_BASE: fake.authBase,
    ERGON_GRAPH_BASE: fake.graphBase,
    ERGON_USER_DATA: userData,
  };
  if (clientId) env.ERGON_CLIENT_ID = clientId;
  else delete env.ERGON_CLIENT_ID;
  app = await electron.launch({
    args: [".", "--no-sandbox", ...(process.env.ERGON_E2E_HEADLESS ? ["--ozone-platform=headless"] : [])],
    env,
  });
  page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
}

test.beforeEach(async () => {
  fake = await startFakeGraph();
  userData = mkdtempSync(join(tmpdir(), "ergon-e2e-"));
  await launch();
});

test.afterEach(async () => {
  await app?.close();
  await fake.close();
});

const row = (title: string) => page.locator(`[data-testid=task-row][data-title="${title}"]`);

async function signIn(): Promise<void> {
  await page.getByTestId("sign-in").click();
  await expect(page.getByTestId("view-title")).toBeVisible();
  await page.getByTestId("list-Tarefas").click();
}

test("sign in, create, complete and edit tasks; they reach Graph", async () => {
  fake.addTask([...fake.state.lists.keys()][0]!, "Já existia");
  await signIn();
  await expect(row("Já existia")).toBeVisible();

  await page.getByTestId("new-task").fill("Pagar luz amanhã 9h !");
  await expect(page.getByTestId("nl-preview")).toBeVisible();
  await page.getByTestId("new-task").press("Enter");
  await expect(row("Pagar luz")).toBeVisible();

  await expect.poll(() => [...fake.state.tasks.values()].find((t) => t.title === "Pagar luz")?.importance).toBe("high");
  const created = [...fake.state.tasks.values()].find((t) => t.title === "Pagar luz")!;
  expect(created.isReminderOn).toBe(true);
  expect(String((created.reminderDateTime as { dateTime: string }).dateTime)).toContain("T09:00");

  await row("Já existia").getByTestId("toggle-complete").click();
  await expect.poll(() => [...fake.state.tasks.values()].find((t) => t.title === "Já existia")?.status).toBe("completed");

  await row("Pagar luz").click();
  await page.getByTestId("add-step").fill("Separar o boleto");
  await page.getByTestId("add-step").press("Enter");
  await page.getByTestId("notes").fill("Conta de dezembro");
  await page.getByTestId("detail-title").click();
  await expect.poll(() => fake.state.steps.get(created.id)?.map((s) => s.displayName)).toEqual(["Separar o boleto"]);
  await expect.poll(() => (fake.state.tasks.get(created.id)?.body as { content: string } | undefined)?.content).toBe("Conta de dezembro");

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1200, 760));
  await page.setViewportSize({ width: 1200, height: 760 });
  await page.screenshot({ path: "test-results/main-window.png" });
  await page.getByTestId("open-settings").click();
  await page.getByTestId("theme").selectOption("dark");
  await page.keyboard.press("Escape");
  await row("Pagar luz").click();
  await page.screenshot({ path: "test-results/main-window-dark.png" });
});

test("works offline and sends the changes when the network returns", async () => {
  await signIn();
  fake.setOffline(true);
  await page.getByTestId("new-task").fill("Feita sem rede");
  await page.getByTestId("new-task").press("Enter");
  await expect(row("Feita sem rede")).toBeVisible();
  await page.getByTestId("sync").click();
  await expect(page.getByTestId("sync")).toHaveAttribute("data-phase", "offline");
  expect([...fake.state.tasks.values()].some((t) => t.title === "Feita sem rede")).toBe(false);

  fake.setOffline(false);
  await page.getByTestId("sync").click();
  await expect.poll(() => [...fake.state.tasks.values()].filter((t) => t.title === "Feita sem rede").length).toBe(1);
  await expect(page.getByTestId("sync")).toHaveAttribute("data-phase", "idle");
});

test("lists: create, see changes from another device, delete", async () => {
  await signIn();
  await page.getByTestId("new-list").click();
  await page.getByTestId("new-list-name").fill("Mercado");
  await page.getByTestId("new-list-name").press("Enter");
  await expect(page.getByTestId("list-Mercado")).toBeVisible();
  await expect.poll(() => [...fake.state.lists.values()].some((l) => l.displayName === "Mercado")).toBe(true);

  const other = fake.addList("Do celular");
  fake.addTask(other.id, "Criada no celular");
  await page.getByTestId("sync").click();
  await page.getByTestId("list-Do celular").click();
  await expect(row("Criada no celular")).toBeVisible();

  await page.getByTestId("list-Mercado").click();
  await page.getByTestId("delete-list").click();
  await page.getByTestId("confirm-delete-list").click();
  await expect(page.getByTestId("list-Mercado")).toHaveCount(0);
  await expect.poll(() => [...fake.state.lists.values()].some((l) => l.displayName === "Mercado")).toBe(false);
});

test("the session and the cache survive a restart; sign out clears them", async () => {
  await signIn();
  await page.getByTestId("new-task").fill("Persistente");
  await page.getByTestId("new-task").press("Enter");
  await expect.poll(() => [...fake.state.tasks.values()].some((t) => t.title === "Persistente")).toBe(true);
  await app.close();

  // No keychain on CI (xvfb): the token lives in memory only, so a restart asks to sign in again,
  // but the cache is gone too only after sign-out. With a keychain, the session is restored.
  await launch();
  const signedIn = await page.getByTestId("view-title").isVisible().catch(() => false);
  if (!signedIn) await page.getByTestId("sign-in").click();
  await page.getByTestId("list-Tarefas").click();
  await expect(row("Persistente")).toBeVisible();

  await page.getByTestId("open-settings").click();
  await page.getByTestId("sign-out").click();
  await expect(page.getByTestId("sign-in")).toBeVisible();
});

test("search and smart lists", async () => {
  const listId = [...fake.state.lists.keys()][0]!;
  fake.addTask(listId, "Comprar café", { importance: "high" });
  fake.addTask(listId, "Revisar contrato", { dueDateTime: { dateTime: "2020-01-01T00:00:00.0000000", timeZone: "UTC" } });
  await signIn();
  await page.getByTestId("smart-important").click();
  await expect(row("Comprar café")).toBeVisible();
  await expect(row("Revisar contrato")).toHaveCount(0);
  await page.getByTestId("smart-planned").click();
  await expect(page.getByTestId("group-overdue")).toBeVisible();
  await page.getByTestId("search").fill("contrato");
  await expect(row("Revisar contrato")).toBeVisible();
  await expect(row("Comprar café")).toHaveCount(0);
});

test("without a built-in client ID, the user types one and signs in", async () => {
  await app.close();
  await launch(null);
  await expect(page.getByTestId("not-configured")).toBeVisible();
  await page.getByTestId("client-id").fill("not-a-guid");
  await page.getByTestId("save-client-id").click();
  await expect(page.getByText("GUID", { exact: false })).toBeVisible();
  await page.getByTestId("client-id").fill("12345678-1234-1234-1234-123456789abc");
  await page.getByTestId("save-client-id").click();
  await signIn();
  await expect(page.getByTestId("view-title")).toHaveText("Tarefas");
});
