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

/** Minimal MCP client over `ergon --mcp` (newline-delimited JSON-RPC on stdio). */
async function mcpClient() {
  const { spawn } = await import("node:child_process");
  const electronPath = (await import("electron")).default as unknown as string;
  const env: Record<string, string> = { ...(process.env as Record<string, string>), ERGON_AUTH_BASE: fake.authBase, ERGON_GRAPH_BASE: fake.graphBase, ERGON_USER_DATA: userData };
  const proc = spawn(electronPath, [".", "--mcp", "--no-sandbox", ...(process.env.ERGON_E2E_HEADLESS ? ["--ozone-platform=headless"] : [])], { env });
  let buf = "";
  const waiting = new Map<number, (v: any) => void>();
  proc.stdout.on("data", (c: Buffer) => {
    buf += c.toString();
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      const msg = JSON.parse(line);
      waiting.get(msg.id)?.(msg);
    }
  });
  let next = 1;
  const request = (method: string, params: unknown = {}) =>
    new Promise<any>((resolve) => {
      const id = next++;
      waiting.set(id, resolve);
      proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  const init = await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } });
  proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  const call = async (name: string, args: unknown = {}) => {
    const r = await request("tools/call", { name, arguments: args });
    const text = r.result.content[0].text as string;
    return { isError: !!r.result.isError, text, json: r.result.isError ? null : JSON.parse(text) };
  };
  return { init, request, call, close: () => proc.kill() };
}

test("agents read through ergon --mcp and write only to allowed lists", async () => {
  const tasksList = [...fake.state.lists.keys()][0]!;
  fake.addTask(tasksList, "Revisar contrato");
  await signIn();
  await expect(row("Revisar contrato")).toBeVisible();

  const mcp = await mcpClient();
  try {
    expect(mcp.init.result.serverInfo.name).toBe("ergon");
    const tools = await mcp.request("tools/list");
    expect(tools.result.tools.map((t: { name: string }) => t.name)).toEqual(
      expect.arrayContaining(["list_lists", "list_tasks", "search_tasks", "get_task", "create_task", "update_task", "complete_task", "add_step"]),
    );
    const lists = await mcp.call("list_lists");
    expect(lists.json[0]).toMatchObject({ name: "Tarefas", agentsCanChange: false });
    const found = await mcp.call("search_tasks", { query: "contrato" });
    expect(found.json.tasks[0].title).toBe("Revisar contrato");

    const denied = await mcp.call("create_task", { title: "Ligar para o banco" });
    expect(denied.isError).toBe(true);
    expect(denied.text).toContain("Settings > Agents");

    await page.getByTestId("open-settings").click();
    await page.getByTestId("agent-write-Tarefas").check();
    await page.screenshot({ path: "test-results/settings-agents.png" });
    await page.keyboard.press("Escape");
    const created = await mcp.call("create_task", { title: "Ligar para o banco", due_date: "2030-01-15", important: true, steps: ["Achar o contrato"] });
    expect(created.isError).toBe(false);
    await expect(row("Ligar para o banco")).toBeVisible();
    await expect.poll(() => [...fake.state.tasks.values()].some((t) => t.title === "Ligar para o banco")).toBe(true);
    const done = await mcp.call("complete_task", { task_id: created.json.task.id });
    expect(done.json.completed).toBe(true);
  } finally {
    mcp.close();
  }
  const { readFileSync } = await import("node:fs");
  const log = readFileSync(join(userData, "audit.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  expect(log.map((e: { action: string; result: string }) => `${e.action}:${e.result}`)).toEqual(["create_task:denied", "create_task:ok", "complete_task:ok"]);
  expect(JSON.stringify(log)).not.toContain("Ligar para o banco");
});

test("copilot is off by default; on, it shows what it sends and applies only what the user keeps", async () => {
  const { startFakeAi } = await import("./fake-ai");
  const ai = await startFakeAi();
  try {
    const listId = [...fake.state.lists.keys()][0]!;
    fake.addTask(listId, "Declarar imposto");
    await signIn();
    await row("Declarar imposto").click();
    await expect(page.getByTestId("detail")).toBeVisible();
    await expect(page.getByTestId("cp-breakdown")).toHaveCount(0);

    await page.getByTestId("open-settings").click();
    await page.getByTestId("copilot-provider").selectOption("anthropic");
    await page.getByTestId("copilot-url").fill(ai.url);
    await page.getByTestId("copilot-url").blur();
    await page.getByTestId("copilot-key").fill("sk-test");
    await page.getByTestId("copilot-save-key").click();
    await expect(page.getByTestId("copilot-settings")).not.toContainText("Nenhuma chave salva");
    await page.screenshot({ path: "test-results/settings-copilot.png" });
    // Pointing the provider at another endpoint drops the key, which was saved for the old one.
    await page.getByTestId("copilot-url").fill(`${ai.url}/other`);
    await page.getByTestId("copilot-url").blur();
    await expect.poll(() => page.evaluate(async () => (await window.ergon.copilot.status()).hasKey)).toBe(false);
    await page.getByTestId("copilot-url").fill(ai.url);
    await page.getByTestId("copilot-url").blur();
    await page.getByTestId("copilot-key").fill("sk-test");
    await page.getByTestId("copilot-save-key").click();
    await expect.poll(() => page.evaluate(async () => (await window.ergon.copilot.status()).hasKey)).toBe(true);
    await page.keyboard.press("Escape");
    expect(ai.requests).toHaveLength(0);

    ai.answer = { steps: ["Juntar recibos", "Baixar o programa", "Enviar a declaração"], comment: "Três passos, começando pelos recibos." };
    await page.getByTestId("cp-breakdown").click();
    await page.getByTestId("copilot-preview").click();
    await expect(page.getByTestId("copilot-preview-text")).toContainText("Task: Declarar imposto");
    expect(ai.requests).toHaveLength(0);
    await page.getByTestId("copilot-run").click();
    await expect(page.getByTestId("copilot-answer")).toContainText("Três passos");
    await page.getByTestId("copilot").locator("input[type=checkbox]").nth(1).uncheck();
    await page.screenshot({ path: "test-results/copilot-proposal.png" });
    await page.getByTestId("copilot-apply").click();
    await expect(page.getByTestId("copilot")).toHaveCount(0);
    const steps = page.getByTestId("detail").locator(".step:not(.add) input");
    await expect(steps).toHaveCount(2);
    await expect(steps.nth(0)).toHaveValue("Juntar recibos");
    await expect(steps.nth(1)).toHaveValue("Enviar a declaração");
    const created = [...fake.state.tasks.values()].find((t) => t.title === "Declarar imposto")!;
    await expect.poll(() => (fake.state.steps.get(created.id as string) ?? []).length).toBe(2);
    expect(ai.requests).toHaveLength(1);
  } finally {
    await ai.close();
  }
  const { readFileSync } = await import("node:fs");
  const log = readFileSync(join(userData, "audit.log"), "utf8");
  expect(log).toContain('"source":"copilot"');
  expect(log).not.toContain("Declarar imposto");
  expect(readFileSync(join(userData, "settings.json"), "utf8")).not.toContain("sk-test");
});
