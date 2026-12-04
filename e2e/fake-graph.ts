// A small stand-in for the Microsoft identity platform and the Graph To Do API, used by unit and
// e2e tests so they never touch a real account. Only the subset Ergon uses is implemented.
// Run alone: node e2e/fake-graph.ts [port]   (Node strips the types)
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

type Item = Record<string, unknown> & { id: string };
interface Change {
  seq: number;
  kind: "list" | "task";
  listId?: string;
  id: string;
  removed: boolean;
}

export interface FakeGraph {
  url: string;
  authBase: string;
  graphBase: string;
  state: { lists: Map<string, Item>; tasks: Map<string, Item & { listId: string }>; steps: Map<string, Item[]> };
  /** While offline, Graph requests are dropped at the socket (like no network). */
  setOffline(on: boolean): void;
  /** Change data "from another device". */
  addList(displayName: string): Item;
  addTask(listId: string, title: string, extra?: Record<string, unknown>): Item;
  requests: { method: string; path: string }[];
  close(): Promise<void>;
}

export async function startFakeGraph(port = 0): Promise<FakeGraph> {
  const lists = new Map<string, Item>();
  const tasks = new Map<string, Item & { listId: string }>();
  const steps = new Map<string, Item[]>();
  const log: Change[] = [];
  const requests: { method: string; path: string }[] = [];
  let seq = 0;
  let offline = false;

  const now = () => new Date().toISOString();
  const touch = (kind: "list" | "task", id: string, listId?: string, removed = false) => log.push({ seq: ++seq, kind, id, listId, removed });

  const addList = (displayName: string, wellknownListName = "none"): Item => {
    const l: Item = { id: `L${randomUUID()}`, displayName, isOwner: true, isShared: false, wellknownListName };
    lists.set(l.id, l);
    touch("list", l.id);
    return l;
  };
  const addTask = (listId: string, title: string, extra: Record<string, unknown> = {}): Item => {
    const t = {
      id: `T${randomUUID()}`,
      title,
      status: "notStarted",
      importance: "normal",
      isReminderOn: false,
      categories: [],
      createdDateTime: now(),
      lastModifiedDateTime: now(),
      body: { content: "", contentType: "text" },
      ...extra,
      listId,
    };
    tasks.set(t.id, t);
    touch("task", t.id, listId);
    return publicTask(t);
  };
  const publicTask = (t: Item & { listId?: string }): Item => {
    const { listId: _, ...rest } = t;
    return rest as Item;
  };

  addList("Tarefas", "defaultList");

  const server: Server = createServer((req, res) => void handle(req, res));
  const sockets = new Set<import("node:net").Socket>();
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const text = Buffer.concat(chunks).toString("utf8");
    if (!text) return {};
    if ((req.headers["content-type"] ?? "").includes("x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(text));
    return JSON.parse(text) as Record<string, unknown>;
  }

  function send(res: ServerResponse, status: number, payload?: unknown): void {
    if (payload === undefined) {
      res.writeHead(status).end();
      return;
    }
    res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(payload));
  }

  function delta(kind: "list" | "task", path: string, url: URL, listId?: string) {
    const since = Number(url.searchParams.get("$deltatoken") ?? "-1");
    const full = since < 0;
    const latest = new Map<string, Change>();
    for (const c of log) if (c.kind === kind && (kind === "list" || c.listId === listId) && c.seq > since) latest.set(c.id, c);
    const value: Item[] = [];
    for (const c of latest.values()) {
      const item = kind === "list" ? lists.get(c.id) : tasks.get(c.id);
      if (c.removed || !item) {
        if (!full) value.push({ id: c.id, "@removed": { reason: "deleted" } });
      } else value.push(kind === "list" ? item : publicTask(item));
    }
    // Two pages when there is enough data, to exercise nextLink.
    const page = Number(url.searchParams.get("$skip") ?? "0");
    const size = 50;
    const slice = value.slice(page * size, page * size + size);
    const more = value.length > (page + 1) * size;
    const link = new URL(`${base}/v1.0${path}`);
    if (more) {
      if (!full) link.searchParams.set("$deltatoken", String(since));
      link.searchParams.set("$skip", String(page + 1));
      return { value: slice, "@odata.nextLink": link.toString() };
    }
    link.searchParams.set("$deltatoken", String(seq));
    return { value: slice, "@odata.deltaLink": link.toString() };
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", base);
    const method = req.method ?? "GET";
    requests.push({ method, path: url.pathname });

    // ---- identity platform
    if (url.pathname === "/oauth2/v2.0/authorize") {
      const redirect = new URL(url.searchParams.get("redirect_uri")!);
      redirect.searchParams.set("code", "fake-code");
      redirect.searchParams.set("state", url.searchParams.get("state") ?? "");
      res.writeHead(302, { Location: redirect.toString() }).end();
      return;
    }
    if (url.pathname === "/oauth2/v2.0/token" && method === "POST") {
      const b = await body(req);
      if (b.grant_type === "authorization_code" && (b.code !== "fake-code" || !b.code_verifier)) return send(res, 400, { error: "invalid_grant" });
      const claims = Buffer.from(JSON.stringify({ oid: "user-1", name: "Pessoa Teste", preferred_username: "teste@example.com" })).toString("base64url");
      return send(res, 200, {
        access_token: `at-${randomUUID()}`,
        refresh_token: `rt-${randomUUID()}`,
        id_token: `e30.${claims}.sig`,
        expires_in: 3600,
      });
    }

    // ---- Graph
    if (!url.pathname.startsWith("/v1.0/")) return send(res, 404);
    if (offline) {
      req.socket.destroy();
      return;
    }
    if (!(req.headers.authorization ?? "").startsWith("Bearer at-")) return send(res, 401, { error: { code: "InvalidAuthenticationToken", message: "no token" } });
    const path = url.pathname.slice("/v1.0".length);
    const parts = path.split("/").filter(Boolean).map(decodeURIComponent); // me todo lists {id} tasks {id} checklistItems {id}
    if (parts[0] !== "me" || parts[1] !== "todo" || parts[2] !== "lists") return send(res, 404);
    const [, , , listId, sub, taskId, sub2, stepId] = parts;

    if (listId === "delta" && method === "GET") return send(res, 200, delta("list", path, url));
    if (!listId) {
      if (method === "POST") return send(res, 201, addList(String((await body(req)).displayName ?? "")));
      return send(res, 200, { value: [...lists.values()] });
    }
    const list = lists.get(listId);
    if (!list) return send(res, 404, { error: { code: "ErrorItemNotFound", message: "list not found" } });
    if (!sub) {
      if (method === "PATCH") {
        Object.assign(list, await body(req));
        touch("list", listId);
        return send(res, 200, list);
      }
      if (method === "DELETE") {
        lists.delete(listId);
        touch("list", listId, undefined, true);
        for (const t of [...tasks.values()]) if (t.listId === listId) tasks.delete(t.id);
        return send(res, 204);
      }
      return send(res, 200, list);
    }
    if (sub !== "tasks") return send(res, 404);
    if (taskId === "delta" && method === "GET") return send(res, 200, delta("task", path, url, listId));
    if (!taskId) {
      if (method === "POST") {
        const b = await body(req);
        return send(res, 201, addTask(listId, String(b.title ?? ""), b));
      }
      return send(res, 200, { value: [...tasks.values()].filter((t) => t.listId === listId).map(publicTask) });
    }
    const task = tasks.get(taskId);
    if (!task || task.listId !== listId) return send(res, 404, { error: { code: "ErrorItemNotFound", message: "task not found" } });
    if (!sub2) {
      if (method === "PATCH") {
        const b = await body(req);
        Object.assign(task, b, { lastModifiedDateTime: now() });
        if (b.status === "completed") task.completedDateTime = { dateTime: now(), timeZone: "UTC" };
        touch("task", taskId, listId);
        return send(res, 200, publicTask(task));
      }
      if (method === "DELETE") {
        tasks.delete(taskId);
        touch("task", taskId, listId, true);
        return send(res, 204);
      }
      return send(res, 200, publicTask(task));
    }
    if (sub2 !== "checklistItems") return send(res, 404);
    const items = steps.get(taskId) ?? [];
    steps.set(taskId, items);
    if (!stepId) {
      if (method === "POST") {
        const b = await body(req);
        const item: Item = { id: `S${randomUUID()}`, displayName: String(b.displayName ?? ""), isChecked: !!b.isChecked, createdDateTime: now() };
        items.push(item);
        return send(res, 201, item);
      }
      return send(res, 200, { value: items });
    }
    const step = items.find((s) => s.id === stepId);
    if (!step) return send(res, 404, { error: { code: "ErrorItemNotFound", message: "step not found" } });
    if (method === "PATCH") {
      Object.assign(step, await body(req));
      return send(res, 200, step);
    }
    if (method === "DELETE") {
      steps.set(taskId, items.filter((s) => s.id !== stepId));
      return send(res, 204);
    }
    return send(res, 200, step);
  }

  return {
    url: base,
    authBase: `${base}/oauth2/v2.0`,
    graphBase: `${base}/v1.0`,
    state: { lists, tasks, steps },
    setOffline(on) {
      offline = on;
    },
    addList: (name) => addList(name),
    addTask,
    requests,
    close: () =>
      new Promise((r) => {
        for (const s of sockets) s.destroy();
        server.close(() => r());
      }),
  };
}

// CLI: print the base URL and keep running.
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/"))) {
  const fake = await startFakeGraph(Number(process.argv[2] ?? 0));
  console.log(fake.url);
}
