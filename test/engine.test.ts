import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startFakeGraph, type FakeGraph } from "../e2e/fake-graph";
import type { SecretStore } from "../src/main/auth";
import { Engine } from "../src/main/engine";
import { pkcePair, accountFromIdToken } from "../src/main/auth";
import { Graph, GraphError, retryDelay } from "../src/main/graph";
import { runtimeConfig } from "../src/shared/config";

function memorySecrets(): SecretStore & { value: string | null } {
  return {
    protected: true,
    value: null,
    async load() {
      return this.value;
    },
    async save(v) {
      this.value = v;
    },
    async clear() {
      this.value = null;
    },
  };
}

let fake: FakeGraph;
let engine: Engine;
let secrets: ReturnType<typeof memorySecrets>;

function makeEngine(): Engine {
  return new Engine({
    cfg: { clientId: "test-client", authBase: fake.authBase, graphBase: fake.graphBase },
    dataDir: null,
    secrets,
    openBrowser: async (url) => void (await fetch(url)),
    timeZone: "America/Porto_Velho",
    emit: () => {},
  });
}

beforeEach(async () => {
  fake = await startFakeGraph();
  secrets = memorySecrets();
  engine = makeEngine();
});

afterEach(async () => {
  engine.stop();
  await fake.close();
});

const tasksOf = (listId: string) => engine.snapshot().tasks.filter((t) => t.xListId === listId);
const defaultList = () => engine.snapshot().lists.find((l) => l.wellknownListName === "defaultList")!;

describe("sign-in", () => {
  it("signs in with PKCE through the loopback redirect and keeps the refresh token", async () => {
    const state = await engine.signIn();
    expect(state).toMatchObject({ status: "signedIn", account: { id: "user-1", username: "teste@example.com" } });
    expect(JSON.parse(secrets.value!).refreshToken).toMatch(/^rt-/);
  });

  it("restores the session in a new run without a browser", async () => {
    await engine.signIn();
    engine.stop();
    const again = makeEngine();
    await again.init();
    expect(again.authState()).toMatchObject({ status: "signedIn" });
    again.stop();
  });

  it("refuses to sign in without a client ID", async () => {
    const e = new Engine({
      cfg: { clientId: "", authBase: fake.authBase, graphBase: fake.graphBase },
      dataDir: null,
      secrets,
      openBrowser: async () => {},
      timeZone: "UTC",
      emit: () => {},
    });
    expect(await e.signIn()).toMatchObject({ status: "error" });
  });

  it("signing out forgets the token and the data", async () => {
    await engine.signIn();
    await engine.syncNow();
    await engine.signOut();
    expect(secrets.value).toBeNull();
    expect(engine.snapshot().lists).toHaveLength(0);
  });
});

describe("sync", () => {
  beforeEach(async () => {
    await engine.signIn();
  });

  it("pulls lists and tasks, then only changes", async () => {
    const work = fake.addList("Trabalho");
    for (let i = 0; i < 120; i++) fake.addTask(work.id, `Tarefa ${i}`); // more than one page
    await engine.syncNow();
    expect(engine.snapshot().lists.map((l) => l.displayName)).toEqual(["Tarefas", "Trabalho"]);
    expect(tasksOf(work.id)).toHaveLength(120);

    // Another device completes one task and deletes another.
    const [a, b] = [...fake.state.tasks.values()];
    await fetchGraph(`/me/todo/lists/${work.id}/tasks/${a!.id}`, "PATCH", { status: "completed" });
    await fetchGraph(`/me/todo/lists/${work.id}/tasks/${b!.id}`, "DELETE");

    const before = fake.requests.length;
    await engine.syncNow();
    expect(tasksOf(work.id)).toHaveLength(119);
    expect(engine.snapshot().tasks.find((t) => t.id === a!.id)?.status).toBe("completed");
    // incremental: one delta call for lists and one per list, no full re-read
    expect(fake.requests.length - before).toBe(3);
  });

  it("creates offline with temporary ids and swaps them for server ids on reconnect", async () => {
    await engine.syncNow();
    fake.setOffline(true);
    const listId = engine.outbox.createList("Mercado");
    const taskId = engine.outbox.createTask(listId, { title: "Leite", importance: "high" });
    engine.outbox.addStep(listId, taskId, "Integral");
    engine.outbox.updateTask(listId, taskId, { title: "Leite e pão" });
    await engine.syncNow();
    expect(engine.snapshot().sync.phase).toBe("offline");
    expect(engine.snapshot().sync.pendingOps).toBe(3); // the rename was folded into the create

    fake.setOffline(false);
    await engine.syncNow();
    const snap = engine.snapshot();
    expect(snap.sync.pendingOps).toBe(0);
    const list = snap.lists.find((l) => l.displayName === "Mercado")!;
    expect(list.id.startsWith("tmp-")).toBe(false);
    const task = snap.tasks.find((t) => t.xListId === list.id)!;
    expect(task).toMatchObject({ title: "Leite e pão", importance: "high" });
    expect(task.xPending).toBeFalsy();
    const server = [...fake.state.tasks.values()].find((t) => t.title === "Leite e pão")!;
    expect(fake.state.steps.get(server.id)?.map((s) => s.displayName)).toEqual(["Integral"]);
  });

  it("deleting something created offline never reaches the server", async () => {
    await engine.syncNow();
    fake.setOffline(true);
    const taskId = engine.outbox.createTask(defaultList().id, { title: "Rascunho" });
    engine.outbox.removeTask(defaultList().id, taskId);
    expect(engine.snapshot().sync.pendingOps).toBe(0);
    fake.setOffline(false);
    await engine.syncNow();
    expect([...fake.state.tasks.values()].some((t) => t.title === "Rascunho")).toBe(false);
  });

  it("moves a task to another list with its steps", async () => {
    await engine.syncNow();
    const from = defaultList().id;
    const to = engine.outbox.createList("Casa");
    const id = engine.outbox.createTask(from, { title: "Pintar parede" });
    engine.outbox.addStep(from, id, "Comprar tinta");
    await engine.syncNow();
    const realTo = engine.snapshot().lists.find((l) => l.displayName === "Casa")!.id;
    const realId = engine.snapshot().tasks.find((t) => t.title === "Pintar parede")!.id;
    expect(to).not.toBe(realTo);

    engine.outbox.moveTask(from, realId, realTo);
    await engine.syncNow();
    const moved = engine.snapshot().tasks.filter((t) => t.title === "Pintar parede");
    expect(moved).toHaveLength(1);
    expect(moved[0]!.xListId).toBe(realTo);
    const server = [...fake.state.tasks.values()].filter((t) => t.title === "Pintar parede");
    expect(server.map((t) => t.listId)).toEqual([realTo]);
    expect(fake.state.steps.get(server[0]!.id)?.[0]?.displayName).toBe("Comprar tinta");
  });

  it("loads steps on demand and keeps them across task updates from delta", async () => {
    const t = fake.addTask(defaultList()?.id ?? [...fake.state.lists.keys()][0]!, "Viagem");
    await engine.syncNow();
    const listId = defaultList().id;
    await fetchGraph(`/me/todo/lists/${listId}/tasks/${t.id}/checklistItems`, "POST", { displayName: "Passaporte" });
    await engine.loadChecklist(listId, t.id);
    await fetchGraph(`/me/todo/lists/${listId}/tasks/${t.id}`, "PATCH", { importance: "high" });
    await engine.syncNow();
    const local = engine.snapshot().tasks.find((x) => x.id === t.id)!;
    expect(local.importance).toBe("high");
    expect(local.checklistItems?.map((s) => s.displayName)).toEqual(["Passaporte"]);
  });

  it("drops an edit to a task already deleted on the server", async () => {
    await engine.syncNow();
    const listId = defaultList().id;
    const t = fake.addTask(listId, "Some");
    await engine.syncNow();
    fake.state.tasks.delete(t.id); // gone on the server without a delta entry yet
    engine.outbox.updateTask(listId, t.id, { title: "Editada" });
    await engine.syncNow();
    expect(engine.snapshot().sync.pendingOps).toBe(0);
  });
});

describe("graph client", () => {
  it("never follows a paging link to another host", () => {
    const g = new Graph({ base: "https://graph.microsoft.com/v1.0", token: async () => "x", timeZone: "UTC" });
    expect(() => g.url("https://evil.example/v1.0/me")).toThrow(GraphError);
    expect(() => g.url("https://graph.microsoft.com/beta/me")).toThrow(GraphError);
    expect(g.url("https://graph.microsoft.com/v1.0/me/todo/lists/delta?$deltatoken=1")).toContain("deltatoken");
  });

  it("honors Retry-After and caps it", () => {
    expect(retryDelay("3", 0)).toBe(3000);
    expect(retryDelay("9999", 0)).toBe(120_000);
    expect(retryDelay(null, 2)).toBe(4000);
  });

  it("retries throttled requests", async () => {
    let calls = 0;
    const g = new Graph({
      base: "https://graph.microsoft.com/v1.0",
      token: async () => "x",
      timeZone: "UTC",
      sleep: async () => {},
      fetch: (async () => {
        calls++;
        return calls < 3 ? new Response("", { status: 429, headers: { "Retry-After": "1" } }) : new Response('{"ok":true}', { status: 200 });
      }) as typeof fetch,
    });
    expect(await g.get("/me")).toEqual({ ok: true });
    expect(calls).toBe(3);
  });
});

describe("auth helpers and config", () => {
  it("makes an S256 PKCE pair", async () => {
    const { verifier, challenge } = pkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const { createHash } = await import("node:crypto");
    expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
  });

  it("reads display claims from an ID token", () => {
    const payload = Buffer.from(JSON.stringify({ oid: "o", name: "N", preferred_username: "u@x" })).toString("base64url");
    expect(accountFromIdToken(`h.${payload}.s`)).toEqual({ id: "o", name: "N", username: "u@x" });
  });

  it("only accepts test endpoints on loopback, and only both together", () => {
    const mixed = runtimeConfig({ ERGON_GRAPH_BASE: "https://evil.example/v1.0", ERGON_AUTH_BASE: "http://127.0.0.1:9/oauth2/v2.0" });
    expect(mixed.graphBase).toBe("https://graph.microsoft.com/v1.0");
    expect(mixed.authBase).toBe("https://login.microsoftonline.com/common/oauth2/v2.0");
    const fake = runtimeConfig({ ERGON_GRAPH_BASE: "http://127.0.0.1:9/v1.0", ERGON_AUTH_BASE: "http://localhost:9/oauth2/v2.0/" });
    expect(fake).toMatchObject({ graphBase: "http://127.0.0.1:9/v1.0", authBase: "http://localhost:9/oauth2/v2.0" });
    expect(runtimeConfig({ ERGON_GRAPH_BASE: "http://localhost.evil.example/v1.0", ERGON_AUTH_BASE: "http://localhost@evil.example/x" }).graphBase).toBe(
      "https://graph.microsoft.com/v1.0",
    );
  });

  it("keeps the account folder inside the data folder whatever the id", () => {
    const e = new Engine({ cfg: runtimeConfig({}), dataDir: "/data", secrets: memorySecrets(), openBrowser: async () => {}, timeZone: "UTC", emit: () => {} });
    const dir = (e as unknown as { accountDir(id: string): string }).accountDir("..");
    const { dirname, join, basename } = path;
    expect(dirname(dir)).toBe(join("/data", "accounts"));
    expect(basename(dir)).toMatch(/^[0-9a-f]{32}$/);
  });
});

/** Changes made "on another device" go through the fake's own API so they land in its delta log. */
async function fetchGraph(path: string, method: string, body?: unknown): Promise<void> {
  const res = await fetch(`${fake.graphBase}${path}`, {
    method,
    headers: { Authorization: "Bearer at-other-device", "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status}`);
}
