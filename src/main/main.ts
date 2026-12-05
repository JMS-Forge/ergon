// Electron shell: windows, IPC, tray, global shortcuts, reminders. All data work is in Engine.
import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, Notification, safeStorage, session, shell, Tray } from "electron";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { AUTH_BASE, isClientId, runtimeConfig } from "../shared/config";
import { defaultSettings, type NewTask, type Settings, type TaskPatch } from "../shared/types";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { spawn } from "node:child_process";
import type { Server } from "node:net";
import { isoDate } from "../shared/dates";
import { runBridge, startAgentServer } from "./agent-socket";
import { AuditLog } from "./audit";
import type { SecretStore } from "./auth";
import { Engine } from "./engine";
import { createMcpServer } from "./mcp";
import * as z from "zod";
import { COPILOT_DEFAULTS, type CopilotAction, type CopilotStatus, type ProposedChange } from "../shared/copilot";
import { toGraphDate } from "../shared/dates";
import { checkEndpoint, preview as copilotPreview, runCopilot, type CopilotConfig, type CopilotData } from "./copilot";

// Development and test overrides (fake Graph, separate data folder) only in unpackaged runs: an
// installed Ergon ignores them, so nothing in the environment can point it at another endpoint.
const DEV_ENV = app.isPackaged
  ? { ERGON_CLIENT_ID: process.env.ERGON_CLIENT_ID }
  : { ERGON_CLIENT_ID: process.env.ERGON_CLIENT_ID, ERGON_AUTH_BASE: process.env.ERGON_AUTH_BASE, ERGON_GRAPH_BASE: process.env.ERGON_GRAPH_BASE };
if (!app.isPackaged && process.env.ERGON_USER_DATA) app.setPath("userData", process.env.ERGON_USER_DATA);
const TEST_MODE = runtimeConfig(DEV_ENV).authBase !== AUTH_BASE;

/** `ergon --mcp`: a stdio bridge for agents (Claude Code) to the running app; no window, no lock. */
const MCP_MODE = process.argv.includes("--mcp");
if (MCP_MODE) {
  const launch = () => {
    const args = app.isPackaged ? ["--hidden"] : [app.getAppPath(), "--hidden"];
    spawn(process.env.APPIMAGE || process.execPath, args, { detached: true, stdio: "ignore", env: { ...process.env } }).unref();
  };
  runBridge(app.getPath("userData"), launch, (m) => process.stderr.write(`ergon: ${m}\n`)).then(
    () => app.exit(0),
    (err: Error) => {
      process.stderr.write(`ergon: ${err.message}\n`);
      app.exit(1);
    },
  );
} else if (!app.requestSingleInstanceLock()) app.exit(0);

const root = join(__dirname, "..", "..");
const rendererIndex = join(root, "out", "renderer", "index.html");
const rendererUrl = pathToFileURL(rendererIndex).href;
const preload = join(root, "out", "preload", "preload.js");
const iconPath = join(root, "static", "Icon.png");
const trayIconPath = join(root, "static", "IconTray.png");

let mainWindow: BrowserWindow | null = null;
let quickWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let settings: Settings = { ...defaultSettings };
let audit = new AuditLog(null);
let agentServer: Server | null = null;
/** One key per provider, so switching provider never sends a key to another service. */
const copilotKeys: Partial<Record<string, Promise<SecretStore>>> = {};
const copilotKey = (): Promise<SecretStore | null> => {
  const p = settings.copilotProvider;
  if (p !== "anthropic" && p !== "openai" && p !== "ollama") return Promise.resolve(null);
  copilotKeys[p] ??= keychainSecrets(`copilot-${p}.bin`);
  return copilotKeys[p]!;
};

// ---------- settings

const settingsFile = () => join(app.getPath("userData"), "settings.json");

function loadSettings(): Settings {
  try {
    return { ...defaultSettings, ...(JSON.parse(readFileSync(settingsFile(), "utf8")) as Partial<Settings>) };
  } catch {
    return { ...defaultSettings };
  }
}

function saveSettings(): void {
  mkdirSync(app.getPath("userData"), { recursive: true });
  writeFileSync(settingsFile(), JSON.stringify(settings, null, 2), { mode: 0o600 });
}

// ---------- secrets (OS keychain through safeStorage)

async function keychainSecrets(name = "auth.bin"): Promise<SecretStore> {
  const file = join(app.getPath("userData"), name);
  // On Linux "basic_text" means no keyring is running: Chromium would "encrypt" with a fixed key.
  const usable =
    (await safeStorage.isAsyncEncryptionAvailable()) && (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text");
  let memory: string | null = null;
  const store: SecretStore = {
    protected: usable,
    async load() {
      if (!usable) return memory;
      if (!existsSync(file)) return null;
      const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(readFileSync(file));
      if (shouldReEncrypt) await store.save(result);
      return result;
    },
    async save(value) {
      if (!usable) {
        memory = value; // no keychain: never write the token in clear text
        return;
      }
      writeFileSync(file, await safeStorage.encryptStringAsync(value), { mode: 0o600 });
    },
    async clear() {
      memory = null;
      rmSync(file, { force: true });
    },
  };
  return store;
}

/** In tests the "browser" is a plain request that follows the fake login redirect. */
async function openBrowser(url: string): Promise<void> {
  if (TEST_MODE) {
    await fetch(url);
    return;
  }
  await shell.openExternal(url);
}

// ---------- engine

let engine!: Engine;

async function createEngine(): Promise<Engine> {
  // Precedence: ERGON_CLIENT_ID (development), then the ID typed in Ergon, then the built-in one.
  const cfg = runtimeConfig({ ...DEV_ENV, ERGON_CLIENT_ID: DEV_ENV.ERGON_CLIENT_ID || settings.clientId || undefined });
  return new Engine({
    cfg,
    dataDir: app.getPath("userData"),
    secrets: await keychainSecrets(),
    openBrowser,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    emit: (what) => {
      if (what === "snapshot") broadcast("snapshot", engine.snapshot());
      else broadcast("auth", engine.authState());
    },
  });
}

function broadcast(channel: string, payload: unknown): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(channel, payload);
}

// ---------- windows

function secureWebPreferences(): Electron.WebPreferences {
  return { preload, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: true };
}

function lockDown(win: BrowserWindow): void {
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.on("will-frame-navigate", (e) => {
    if (!e.isMainFrame || e.url.split("#")[0] !== rendererUrl) e.preventDefault();
  });
  win.webContents.on("will-redirect", (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 640,
    minHeight: 420,
    show: false,
    title: "Ergon",
    icon: iconPath,
    autoHideMenuBar: true,
    backgroundColor: "#14182e",
    webPreferences: secureWebPreferences(),
  });
  lockDown(win);
  void win.loadFile(rendererIndex);
  win.once("ready-to-show", () => {
    if (!process.argv.includes("--hidden")) win.show();
  });
  win.on("focus", () => engine.setFocused(true));
  win.on("blur", () => engine.setFocused(false));
  win.on("close", (e) => {
    if (!quitting && settings.closeToTray && tray) {
      e.preventDefault();
      win.hide();
    }
  });
  return win;
}

function showMain(): void {
  if (!mainWindow || mainWindow.isDestroyed()) mainWindow = createMainWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function toggleMain(): void {
  if (mainWindow?.isVisible() && mainWindow.isFocused()) mainWindow.hide();
  else showMain();
}

function showQuickCapture(): void {
  if (!quickWindow || quickWindow.isDestroyed()) {
    quickWindow = new BrowserWindow({
      width: 560,
      height: 150,
      show: false,
      frame: false,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      center: true,
      title: "Ergon",
      backgroundColor: "#1f2a4d",
      webPreferences: secureWebPreferences(),
    });
    lockDown(quickWindow);
    void quickWindow.loadFile(rendererIndex, { hash: "quick" });
    quickWindow.on("blur", () => quickWindow?.hide());
    quickWindow.once("ready-to-show", () => quickWindow?.show());
  } else {
    quickWindow.center();
    quickWindow.show();
  }
  quickWindow.focus();
  quickWindow.webContents.send("focus-new-task", null);
}

// ---------- tray, shortcuts, login item

function setupTray(): void {
  const image = nativeImage.createFromPath(trayIconPath).resize({ width: 22, height: 22 });
  tray = new Tray(image);
  tray.setToolTip("Ergon");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Abrir o Ergon", click: showMain },
      { label: "Nova tarefa rápida", click: showQuickCapture },
      { label: "Sincronizar agora", click: () => void engine.syncNow() },
      { type: "separator" },
      { label: "Sair", click: () => { quitting = true; app.quit(); } },
    ]),
  );
  tray.on("click", toggleMain);
}

let registeredShortcuts = "";

/**
 * Global shortcuts. On GNOME/KDE Wayland each registration goes through the desktop portal, which
 * shows a permission dialog: register only when the shortcuts actually change, and never in test
 * or unpackaged runs (set ERGON_SHORTCUTS=1 to try them while developing).
 */
function registerShortcuts(): void {
  if (TEST_MODE || (!app.isPackaged && process.env.ERGON_SHORTCUTS !== "1")) return;
  const wanted = `${settings.quickCaptureShortcut}|${settings.showWindowShortcut}`;
  if (wanted === registeredShortcuts) return;
  registeredShortcuts = wanted;
  globalShortcut.unregisterAll();
  const tryRegister = (accel: string, fn: () => void) => {
    if (!accel) return;
    try {
      globalShortcut.register(accel, fn);
    } catch {
      /* invalid accelerator typed in settings: ignore */
    }
  };
  tryRegister(settings.quickCaptureShortcut, showQuickCapture);
  tryRegister(settings.showWindowShortcut, toggleMain);
}

function applyLoginItem(): void {
  if (process.platform === "linux") {
    const dir = join(homedir(), ".config", "autostart");
    const file = join(dir, "ergon.desktop");
    const exec = linuxExecPath();
    if (settings.launchAtLogin && exec) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, `[Desktop Entry]\nType=Application\nName=Ergon\nExec=${desktopQuote(exec)} --hidden\nX-GNOME-Autostart-enabled=true\n`, { mode: 0o644 });
    } else rmSync(file, { force: true });
  } else if (app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: settings.launchAtLogin, args: ["--hidden"] });
  }
}

/** The installed binary (or the AppImage file). Unpackaged runs have no stable path: no autostart. */
function linuxExecPath(): string | null {
  if (!app.isPackaged) return null;
  const candidate = process.env.APPIMAGE && existsSync(process.env.APPIMAGE) ? process.env.APPIMAGE : process.execPath;
  return /[\x00-\x1f\x7f]/.test(candidate) ? null : candidate;
}

/** Desktop Entry spec quoting: escape " ` $ \ inside quotes, and % as %%. */
function desktopQuote(path: string): string {
  return `"${path.replace(/[\\"`$]/g, (c) => `\\${c}`).replace(/%/g, "%%")}"`;
}

// ---------- reminders (while Ergon runs; the To Do apps notify on their own too)

const notified = new Set<string>();
function checkReminders(): void {
  const now = Date.now();
  for (const t of engine.snapshot().tasks) {
    if (!t.isReminderOn || !t.reminderDateTime || t.status === "completed") continue;
    const at = new Date(t.reminderDateTime.dateTime).getTime(); // local time, see Graph "Prefer" header
    const key = `${t.id}@${t.reminderDateTime.dateTime}`;
    if (at <= now && now - at < 10 * 60_000 && !notified.has(key)) {
      notified.add(key);
      // Task titles can come from anywhere; some Linux notification servers read markup in the body.
      const body = t.title.replace(/[<>&]/g, "").slice(0, 120);
      const n = new Notification({ title: "Ergon", body, icon: iconPath });
      n.on("click", showMain);
      n.show();
    }
  }
}

// ---------- IPC

const str = (v: unknown, name: string, max = 10_000): string => {
  if (typeof v !== "string" || v.length > max) throw new Error(`invalid ${name}`);
  return v;
};
const obj = <T>(v: unknown, name: string): T => {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error(`invalid ${name}`);
  return v as T;
};

function registerIpc(): void {
  const handle = (channel: string, fn: (...args: unknown[]) => unknown) =>
    ipcMain.handle(channel, (event, ...args) => {
      // Only our own pages may call in.
      if (event.senderFrame?.url.split("#")[0] !== rendererUrl) throw new Error("forbidden");
      return fn(...args);
    });
  const mutate = <T>(fn: () => T): T => {
    const r = fn();
    engine.changed();
    return r;
  };

  handle("auth:state", () => engine.authState());
  handle("auth:signIn", () => engine.signIn());
  handle("auth:signOut", () => engine.signOut());

  handle("data:snapshot", () => engine.snapshot());
  handle("data:syncNow", () => engine.syncNow());
  handle("data:loadChecklist", (l, t) => engine.loadChecklist(str(l, "listId", 512), str(t, "taskId", 512)));

  handle("lists:create", (name) => mutate(() => engine.outbox.createList(str(name, "name", 255))));
  handle("lists:rename", (id, name) => mutate(() => engine.outbox.renameList(str(id, "listId", 512), str(name, "name", 255))));
  handle("lists:remove", (id) => mutate(() => engine.outbox.removeList(str(id, "listId", 512))));

  handle("tasks:create", (l, t) => mutate(() => engine.outbox.createTask(str(l, "listId", 512), obj<NewTask>(t, "task"))));
  handle("tasks:update", (l, t, p) => mutate(() => engine.outbox.updateTask(str(l, "listId", 512), str(t, "taskId", 512), obj<TaskPatch>(p, "patch"))));
  handle("tasks:remove", (l, t) => mutate(() => engine.outbox.removeTask(str(l, "listId", 512), str(t, "taskId", 512))));
  handle("tasks:move", (f, t, to) => mutate(() => engine.outbox.moveTask(str(f, "listId", 512), str(t, "taskId", 512), str(to, "listId", 512))));
  handle("tasks:setMyDay", (t, on) =>
    mutate(() => {
      const day = new Date();
      const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
      engine.store.setMyDay(str(t, "taskId", 512), on ? iso : null);
      engine.store.changed();
    }),
  );

  handle("steps:add", (l, t, name) => mutate(() => engine.outbox.addStep(str(l, "listId", 512), str(t, "taskId", 512), str(name, "name", 255))));
  handle("steps:update", (l, t, s, p) =>
    mutate(() => engine.outbox.updateStep(str(l, "listId", 512), str(t, "taskId", 512), str(s, "stepId", 512), obj(p, "patch"))),
  );
  handle("steps:remove", (l, t, s) => mutate(() => engine.outbox.removeStep(str(l, "listId", 512), str(t, "taskId", 512), str(s, "stepId", 512))));

  handle("copilot:status", () => copilotStatus());
  handle("copilot:setKey", async (k) => {
    const key = str(k, "key", 512).trim();
    const store = await copilotKey();
    if (!store) throw new Error("choose a provider first");
    if (key) await store.save(key);
    else await store.clear();
    return copilotStatus();
  });
  handle("copilot:preview", async (a) => copilotPreview(copilotAction(a), copilotData(), await copilotConfig()));
  handle("copilot:run", async (a) => {
    const action = copilotAction(a);
    const cfg = await copilotConfig();
    try {
      const { proposal, chars } = await runCopilot(action, copilotData(), cfg);
      audit.write({ source: "copilot", action: action.kind, provider: cfg.provider, model: cfg.model, chars, result: "ok" });
      return proposal;
    } catch (err) {
      audit.write({ source: "copilot", action: action.kind, provider: cfg.provider, model: cfg.model, result: "error", detail: String((err as Error).message).slice(0, 120) });
      throw err;
    }
  });
  handle("copilot:apply", (c) => {
    const changes = z.array(CHANGE).max(50).parse(c) as ProposedChange[];
    const n = applyChanges(changes);
    audit.write({ source: "copilot", action: "apply", result: "ok", detail: `${n} change(s)` });
    engine.changed();
    return n;
  });

  handle("settings:get", () => settings);
  handle("settings:set", async (p) => {
    const patch = obj<Partial<Settings>>(p, "settings");
    if (typeof patch.clientId === "string") {
      const id = patch.clientId.trim();
      if (id && !isClientId(id)) throw new Error("invalid client ID");
      patch.clientId = id;
      if (!DEV_ENV.ERGON_CLIENT_ID) await engine.setClientId(id || runtimeConfig({}).clientId);
    }
    if ("agentWritableLists" in patch) {
      const v = patch.agentWritableLists;
      if (!Array.isArray(v) || v.length > 1000 || !v.every((x) => typeof x === "string" && x.length <= 512)) throw new Error("invalid list ids");
      settings.agentWritableLists = [...new Set(v)];
    }
    if (typeof patch.copilotProvider === "string" && !["off", "anthropic", "openai", "ollama"].includes(patch.copilotProvider)) throw new Error("invalid provider");
    if (typeof patch.copilotModel === "string" && !/^[\w.:/@-]{0,128}$/.test(patch.copilotModel.trim())) throw new Error("invalid model");
    if (typeof patch.copilotBaseUrl === "string") {
      patch.copilotBaseUrl = patch.copilotBaseUrl.trim();
      if (patch.copilotBaseUrl) checkEndpoint(patch.copilotBaseUrl);
    }
    // A new provider starts from its own defaults; a key is bound to the endpoint it was saved for,
    // so pointing the provider somewhere else drops the key and asks for it again.
    if (typeof patch.copilotProvider === "string" && patch.copilotProvider !== settings.copilotProvider) {
      patch.copilotModel = "";
      patch.copilotBaseUrl = "";
    } else if (typeof patch.copilotBaseUrl === "string" && patch.copilotBaseUrl !== settings.copilotBaseUrl) {
      await (await copilotKey())?.clear();
    }
    const allowed = (Object.keys(defaultSettings) as (keyof Settings)[]).filter((k) => !Array.isArray(defaultSettings[k]));
    for (const k of allowed) if (k in patch && typeof patch[k] === typeof defaultSettings[k]) (settings as unknown as Record<string, unknown>)[k] = patch[k];
    saveSettings();
    registerShortcuts();
    applyLoginItem();
    broadcast("settings", settings);
    return settings;
  });

  handle("app:version", () => app.getVersion());
  handle("app:openExternal", (u) => {
    const url = str(u, "url", 2048);
    if (!/^https:\/\//i.test(url)) throw new Error("only https links");
    return shell.openExternal(url);
  });
  handle("app:hideQuickCapture", () => quickWindow?.hide());
  handle("app:openAuditLog", async () => {
    if (!audit.file) return;
    if (!existsSync(audit.file)) writeFileSync(audit.file, "", { mode: 0o600 });
    await shell.openPath(audit.file);
  });
}

// ---------- lifecycle

app.on("second-instance", showMain);
app.on("before-quit", () => {
  quitting = true;
  engine?.stop();
});
app.on("window-all-closed", () => {
  if (!tray) app.quit();
});
app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  agentServer?.close();
});

// ---------- Copilot

async function copilotStatus(): Promise<CopilotStatus> {
  const store = await copilotKey();
  return { provider: settings.copilotProvider as CopilotStatus["provider"], hasKey: !!(await store?.load()), keychain: store?.protected ?? true };
}

async function copilotConfig(): Promise<CopilotConfig> {
  const provider = settings.copilotProvider;
  if (provider !== "anthropic" && provider !== "openai" && provider !== "ollama") throw new Error("the Copilot is off");
  const apiKey = (await (await copilotKey())?.load()) ?? null;
  if (provider !== "ollama" && !apiKey) throw new Error("no API key: add it in Settings > Copilot");
  return {
    provider,
    model: settings.copilotModel.trim() || COPILOT_DEFAULTS[provider].model,
    baseUrl: settings.copilotBaseUrl || COPILOT_DEFAULTS[provider].baseUrl,
    apiKey,
    lang: settings.lang,
  };
}

function copilotData(): CopilotData {
  const d = engine.store.data;
  return { tasks: d.tasks, lists: d.lists, today: isoDate(new Date()) };
}

const ID = z.string().min(1).max(512);
const ACTION = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("breakdown"), taskId: ID }),
  z.object({ kind: z.literal("triage"), taskId: ID }),
  z.object({ kind: z.literal("planDay") }),
  z.object({ kind: z.literal("extract"), listId: ID, text: z.string().min(1).max(20_000) }),
  z.object({ kind: z.literal("summarize"), listId: ID }),
]);
const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const CHANGE = z.discriminatedUnion("type", [
  z.object({ type: z.literal("createTask"), listId: ID, title: z.string().min(1).max(255), due: DAY.nullable(), important: z.boolean(), note: z.string().max(4000).nullable() }),
  z.object({ type: z.literal("addStep"), taskId: ID, text: z.string().min(1).max(255) }),
  z.object({ type: z.literal("myDay"), taskId: ID, reason: z.string().max(400) }),
  z.object({ type: z.literal("setDue"), taskId: ID, due: DAY.nullable() }),
  z.object({ type: z.literal("setImportant"), taskId: ID, important: z.boolean() }),
]);

const copilotAction = (a: unknown) => ACTION.parse(a) as CopilotAction;

/** Applies the changes the user kept; unknown lists or tasks are skipped. Returns how many were applied. */
function applyChanges(changes: ProposedChange[]): number {
  const d = engine.store.data;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  let n = 0;
  for (const c of changes) {
    if (c.type === "createTask") {
      if (!d.lists[c.listId]) continue;
      engine.outbox.createTask(c.listId, {
        title: c.title,
        importance: c.important ? "high" : "normal",
        dueDateTime: c.due ? toGraphDate(c.due, "00:00", zone) : null,
        body: c.note ? { content: c.note, contentType: "text" } : undefined,
      });
      n++;
      continue;
    }
    const t = d.tasks[engine.outbox.resolve(c.taskId)];
    if (!t) continue;
    if (c.type === "addStep") engine.outbox.addStep(t.xListId, t.id, c.text);
    else if (c.type === "myDay") engine.store.setMyDay(t.id, isoDate(new Date()));
    else if (c.type === "setDue") engine.outbox.updateTask(t.xListId, t.id, { dueDateTime: c.due ? toGraphDate(c.due, "00:00", zone) : null });
    else engine.outbox.updateTask(t.xListId, t.id, { importance: c.important ? "high" : "normal" });
    n++;
  }
  engine.store.changed();
  return n;
}

/** Serves MCP to `ergon --mcp` bridges: one MCP session per connection. */
async function startAgents(): Promise<void> {
  try {
    agentServer = await startAgentServer(app.getPath("userData"), async (socket) => {
      const server = createMcpServer({
        engine,
        audit,
        writableLists: () => settings.agentWritableLists,
        version: app.getVersion(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        today: () => isoDate(new Date()),
        flush: () => Promise.race([engine.syncNow().catch(() => {}), new Promise<void>((r) => setTimeout(r, 8000))]),
      });
      socket.on("close", () => void server.close().catch(() => {}));
      await server.connect(new StdioServerTransport(socket, socket));
    });
  } catch (err) {
    console.error("agent channel unavailable:", (err as Error).message);
  }
}

void app.whenReady().then(async () => {
  if (MCP_MODE) return;
  app.setAppUserModelId("io.github.jms_forge.ergon");
  settings = loadSettings();
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: "editMenu" },
      {
        label: "View",
        submenu: [
          ...(app.isPackaged ? [] : [{ role: "reload" as const }, { role: "toggleDevTools" as const }]),
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { role: "togglefullscreen" },
        ],
      },
    ]),
  );
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === "notifications"));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === "notifications");
  session.defaultSession.setDevicePermissionHandler(() => false);

  audit = new AuditLog(join(app.getPath("userData"), "audit.log"));
  engine = await createEngine();
  registerIpc();
  await startAgents();
  mainWindow = createMainWindow();
  if (!TEST_MODE) setupTray();
  registerShortcuts();
  await engine.init();
  setInterval(checkReminders, 30_000);
});
