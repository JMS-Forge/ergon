// Contract between the renderer and the main process (exposed as window.ergon by the preload).
import type { CopilotAction, CopilotPreview, CopilotStatus, Proposal, ProposedChange } from "./copilot";
import type { AuthState, NewTask, Settings, Snapshot, TaskPatch } from "./types";

export interface ErgonApi {
  auth: {
    state(): Promise<AuthState>;
    signIn(): Promise<AuthState>;
    signOut(): Promise<AuthState>;
  };
  data: {
    snapshot(): Promise<Snapshot>;
    syncNow(): Promise<void>;
    loadChecklist(listId: string, taskId: string): Promise<void>;
  };
  lists: {
    create(displayName: string): Promise<string>;
    rename(listId: string, displayName: string): Promise<void>;
    remove(listId: string): Promise<void>;
  };
  tasks: {
    create(listId: string, task: NewTask): Promise<string>;
    update(listId: string, taskId: string, patch: TaskPatch): Promise<void>;
    remove(listId: string, taskId: string): Promise<void>;
    move(fromListId: string, taskId: string, toListId: string): Promise<string>;
    setMyDay(taskId: string, on: boolean): Promise<void>;
  };
  steps: {
    add(listId: string, taskId: string, displayName: string): Promise<void>;
    update(listId: string, taskId: string, stepId: string, patch: { displayName?: string; isChecked?: boolean }): Promise<void>;
    remove(listId: string, taskId: string, stepId: string): Promise<void>;
  };
  copilot: {
    status(): Promise<CopilotStatus>;
    /** Saves the API key in the keychain ("" removes it). It is never sent back to the page. */
    setKey(key: string): Promise<CopilotStatus>;
    preview(action: CopilotAction): Promise<CopilotPreview>;
    run(action: CopilotAction): Promise<Proposal>;
    apply(changes: ProposedChange[]): Promise<number>;
  };
  settings: {
    get(): Promise<Settings>;
    set(patch: Partial<Settings>): Promise<Settings>;
  };
  app: {
    version(): Promise<string>;
    openExternal(url: string): Promise<void>;
    hideQuickCapture(): Promise<void>;
    /** Opens the local audit log of agent and Copilot actions. */
    openAuditLog(): Promise<void>;
  };
  /** Subscribe to pushes from main. Returns an unsubscribe function. */
  on(channel: "snapshot" | "auth" | "settings" | "focus-new-task", fn: (payload: unknown) => void): () => void;
}

/** IPC channel names, one per method, "<group>:<method>". */
export const INVOKE_CHANNELS = [
  "auth:state", "auth:signIn", "auth:signOut",
  "data:snapshot", "data:syncNow", "data:loadChecklist",
  "lists:create", "lists:rename", "lists:remove",
  "tasks:create", "tasks:update", "tasks:remove", "tasks:move", "tasks:setMyDay",
  "steps:add", "steps:update", "steps:remove",
  "copilot:status", "copilot:setKey", "copilot:preview", "copilot:run", "copilot:apply",
  "settings:get", "settings:set",
  "app:version", "app:openExternal", "app:hideQuickCapture", "app:openAuditLog",
] as const;

export type InvokeChannel = (typeof INVOKE_CHANNELS)[number];
export const PUSH_CHANNELS = ["snapshot", "auth", "settings", "focus-new-task"] as const;
