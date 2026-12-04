// Ties sign-in, the local store, the outbox and sync together. No Electron imports, so it runs in
// tests with a fake Graph.
import { createHash } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { RuntimeConfig } from "../shared/config";
import type { AuthState, Snapshot, SyncState } from "../shared/types";
import { Auth, AuthError, type SecretStore } from "./auth";
import { Graph, OfflineError } from "./graph";
import { Outbox } from "./outbox";
import { Store } from "./store";
import { loadChecklist, syncAll } from "./sync";

export interface EngineDeps {
  cfg: RuntimeConfig;
  dataDir: string | null;
  secrets: SecretStore;
  openBrowser: (url: string) => Promise<void>;
  timeZone: string;
  /** Called (throttled) when the snapshot or the auth state changed. */
  emit: (what: "snapshot" | "auth") => void;
}

const FOCUSED_INTERVAL = 30_000;
const BACKGROUND_INTERVAL = 5 * 60_000;

export class Engine {
  readonly auth: Auth;
  store: Store;
  outbox: Outbox;
  private graph: Graph | null = null;
  private sync: SyncState = { phase: "idle", pendingOps: 0 };
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private emitTimer: NodeJS.Timeout | null = null;
  private authError: string | null = null;
  private signingIn = false;
  focused = true;

  constructor(private readonly deps: EngineDeps) {
    this.auth = new Auth(deps.cfg, deps.secrets, deps.openBrowser, () => deps.emit("auth"));
    this.store = new Store(null);
    this.outbox = this.makeOutbox();
  }

  async init(): Promise<void> {
    const account = await this.auth.restore();
    if (account) this.openAccount(account.id);
    this.schedule(0);
  }

  authState(): AuthState {
    if (this.signingIn) return { status: "signingIn" };
    const account = this.auth.currentAccount;
    if (account) return { status: "signedIn", account, keychain: this.auth.keychain };
    if (this.authError) return { status: "error", message: this.authError };
    return { status: "signedOut", configured: this.auth.configured };
  }

  async signIn(): Promise<AuthState> {
    this.signingIn = true;
    this.authError = null;
    this.deps.emit("auth");
    try {
      const account = await this.auth.signIn();
      this.openAccount(account.id);
      this.store.data.account = account;
      this.store.changed();
      this.schedule(0);
    } catch (err) {
      this.authError = err instanceof Error ? err.message : String(err);
    } finally {
      this.signingIn = false;
      this.deps.emit("auth");
      this.emitSnapshot();
    }
    return this.authState();
  }

  async signOut(): Promise<AuthState> {
    const id = this.auth.currentAccount?.id;
    await this.auth.signOut();
    this.store.flush();
    if (id && this.deps.dataDir) rmSync(this.accountDir(id), { recursive: true, force: true });
    this.store = new Store(null);
    this.outbox = this.makeOutbox();
    this.graph = null;
    this.sync = { phase: "idle", pendingOps: 0 };
    this.emitSnapshot();
    return this.authState();
  }

  /** Switches the app registration. Tokens are bound to it, so a signed-in session ends. */
  async setClientId(clientId: string): Promise<void> {
    if (clientId === this.deps.cfg.clientId) return;
    if (this.auth.currentAccount) await this.signOut();
    this.deps.cfg.clientId = clientId;
    this.authError = null;
    this.deps.emit("auth");
  }

  snapshot(): Snapshot {
    const d = this.store.data;
    const lists = d.listOrder.map((id) => d.lists[id]).filter((l) => !!l);
    return {
      account: this.auth.currentAccount,
      lists,
      tasks: Object.values(d.tasks),
      sync: { ...this.sync, pendingOps: this.outbox.size, lastSync: d.lastSync },
    };
  }

  /** Sends queued changes, pulls server changes, then sends again what arrived meanwhile. */
  syncNow(): Promise<void> {
    this.running ??= this.runSync().finally(() => {
      this.running = null;
      this.schedule();
    });
    return this.running;
  }

  async loadChecklist(listId: string, taskId: string): Promise<void> {
    if (!this.graph) return;
    try {
      await loadChecklist(this.graph, this.store, listId, taskId);
      this.emitSnapshot();
    } catch (err) {
      if (!(err instanceof OfflineError)) throw err;
    }
  }

  /** After a local change: show it now, send it soon. */
  changed(): void {
    this.emitSnapshot();
    if (!this.running) this.schedule(500);
  }

  setFocused(focused: boolean): void {
    const wasFocused = this.focused;
    this.focused = focused;
    if (focused && !wasFocused) this.schedule(0);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.store.flush();
  }

  // ---- internals

  private async runSync(): Promise<void> {
    if (!this.graph) return;
    this.setPhase("syncing");
    try {
      const sent = await this.outbox.drain();
      if (sent === "offline") return this.setPhase("offline", "Sem conexão");
      if (sent === "signedOut") return this.setPhase("idle");
      await syncAll(this.graph, this.store);
      await this.outbox.drain();
      this.setPhase(this.outbox.lastError ? "error" : "idle", this.outbox.lastError ?? undefined);
    } catch (err) {
      if (err instanceof OfflineError) this.setPhase("offline", "Sem conexão");
      else if (err instanceof AuthError && err.code === "signed_out") this.setPhase("idle");
      else this.setPhase("error", err instanceof Error ? err.message : String(err));
    }
  }

  private setPhase(phase: SyncState["phase"], message?: string): void {
    this.sync = { ...this.sync, phase, message };
    this.emitSnapshot();
  }

  private schedule(delay?: number): void {
    if (this.timer) clearTimeout(this.timer);
    if (!this.auth.currentAccount) return;
    const wait = delay ?? (this.sync.phase === "offline" ? 15_000 : this.focused ? FOCUSED_INTERVAL : BACKGROUND_INTERVAL);
    this.timer = setTimeout(() => void this.syncNow(), wait);
  }

  private openAccount(id: string): void {
    this.store.flush();
    this.store = new Store(this.deps.dataDir ? this.accountDir(id) : null);
    this.store.data.account = this.auth.currentAccount;
    this.outbox = this.makeOutbox();
    this.graph = new Graph({
      base: this.deps.cfg.graphBase,
      token: (force) => this.auth.accessToken(force),
      timeZone: this.deps.timeZone,
    });
    this.emitSnapshot();
  }

  private accountDir(id: string): string {
    // Hashed: the id comes from the ID token and must never shape a path (".." would escape).
    return join(this.deps.dataDir!, "accounts", createHash("sha256").update(id).digest("hex").slice(0, 32));
  }

  private makeOutbox(): Outbox {
    return new Outbox(this.store, () => this.graph, () => this.emitSnapshot());
  }

  private emitSnapshot(): void {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      this.deps.emit("snapshot");
    }, 16);
  }
}
