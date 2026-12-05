// Optimistic writes. Every change is applied to the local store at once and queued as an Op; the
// queue drains in order to Graph and survives restarts and offline periods. Objects created
// offline get a temporary id ("tmp-…") that is swapped for the server id when the create succeeds.
import { randomUUID } from "node:crypto";
import type { ChecklistItem, NewTask, Task, TaskList, TaskPatch } from "../shared/types";
import { AuthError } from "./auth";
import { Graph, GraphError, OfflineError } from "./graph";
import type { Store } from "./store";

export type Op = { id: string; attempts: number } & (
  | { kind: "createList"; tempId: string; displayName: string }
  | { kind: "renameList"; listId: string; displayName: string }
  | { kind: "deleteList"; listId: string }
  | { kind: "createTask"; listId: string; tempId: string; task: NewTask }
  | { kind: "updateTask"; listId: string; taskId: string; patch: TaskPatch }
  | { kind: "deleteTask"; listId: string; taskId: string }
  | { kind: "addStep"; listId: string; taskId: string; tempId: string; displayName: string; isChecked?: boolean }
  | { kind: "updateStep"; listId: string; taskId: string; stepId: string; patch: { displayName?: string; isChecked?: boolean } }
  | { kind: "deleteStep"; listId: string; taskId: string; stepId: string }
);

type OpInput = Op extends infer O ? (O extends Op ? Omit<O, "id" | "attempts"> : never) : never;

export type DrainResult = "done" | "offline" | "signedOut" | "retryLater";

export const isTemp = (id: string) => id.startsWith("tmp-");
const tempId = () => `tmp-${randomUUID()}`;
const enc = encodeURIComponent;

export class Outbox {
  private draining: Promise<DrainResult> | null = null;
  /** Temporary id -> server id, for callers (agents) still holding a temporary id. */
  private readonly aliases = new Map<string, string>();

  /** The current id of an object, following temporary ids the server has since replaced. */
  resolve(id: string): string {
    let cur = id;
    for (let i = 0; i < 5 && this.aliases.has(cur); i++) cur = this.aliases.get(cur)!;
    return cur;
  }
  lastError: string | null = null;

  constructor(
    private readonly store: Store,
    private readonly graph: () => Graph | null,
    private readonly onChange: () => void,
  ) {}

  get size(): number {
    return this.store.data.outbox.length;
  }

  // ---- public operations (optimistic)

  createList(displayName: string): string {
    const id = tempId();
    this.store.upsertList({ id, displayName, isOwner: true, wellknownListName: "none", xPending: true });
    this.push({ kind: "createList", tempId: id, displayName });
    return id;
  }

  renameList(listId: string, displayName: string): void {
    const list = this.store.data.lists[listId];
    if (!list) return;
    this.store.upsertList({ ...list, displayName, xPending: true });
    if (isTemp(listId)) {
      const op = this.ops().find((o) => o.kind === "createList" && o.tempId === listId);
      if (op && op.kind === "createList") op.displayName = displayName;
      this.changed();
    } else this.push({ kind: "renameList", listId, displayName });
  }

  removeList(listId: string): void {
    this.store.removeList(listId);
    if (isTemp(listId)) this.dropReferences(listId);
    else {
      this.dropReferences(listId);
      this.push({ kind: "deleteList", listId });
    }
  }

  createTask(listId: string, input: NewTask): string {
    const id = tempId();
    const task: Task = {
      id,
      title: input.title,
      status: input.status ?? "notStarted",
      importance: input.importance ?? "normal",
      isReminderOn: input.isReminderOn ?? false,
      reminderDateTime: input.reminderDateTime ?? null,
      dueDateTime: input.dueDateTime ?? null,
      body: input.body,
      categories: input.categories ?? [],
      recurrence: input.recurrence ?? null,
      createdDateTime: new Date().toISOString(),
      lastModifiedDateTime: new Date().toISOString(),
      checklistItems: [],
      xListId: listId,
      xPending: true,
    };
    this.store.data.tasks[id] = task;
    this.push({ kind: "createTask", listId, tempId: id, task: input });
    return id;
  }

  updateTask(listId: string, taskId: string, patch: TaskPatch): void {
    const task = this.store.data.tasks[taskId];
    if (!task) return;
    const completed = patch.status === "completed" && task.status !== "completed";
    Object.assign(task, patch, { xPending: true, lastModifiedDateTime: new Date().toISOString() });
    if (completed) task.completedDateTime = { dateTime: new Date().toISOString(), timeZone: "UTC" };
    if (patch.status && patch.status !== "completed") task.completedDateTime = null;

    const last = this.ops().at(-1);
    if (last?.kind === "updateTask" && last.taskId === taskId && last.attempts === 0) {
      last.patch = { ...last.patch, ...patch };
      this.changed();
    } else if (isTemp(taskId)) {
      const create = this.ops().find((o) => o.kind === "createTask" && o.tempId === taskId);
      if (create && create.kind === "createTask" && create.attempts === 0) {
        create.task = { ...create.task, ...patch };
        this.changed();
      } else this.push({ kind: "updateTask", listId, taskId, patch });
    } else this.push({ kind: "updateTask", listId, taskId, patch });
  }

  removeTask(listId: string, taskId: string): void {
    this.store.removeTask(taskId);
    const createPending = this.ops().some((o) => o.kind === "createTask" && o.tempId === taskId && o.attempts === 0);
    this.dropReferences(taskId);
    if (!createPending) this.push({ kind: "deleteTask", listId, taskId });
  }

  /** Graph has no move: copy the task (with its steps) to the target list, then delete the original. */
  moveTask(fromListId: string, taskId: string, toListId: string): string {
    const task = this.store.data.tasks[taskId];
    if (!task || fromListId === toListId) return taskId;
    const { title, status, importance, isReminderOn, reminderDateTime, dueDateTime, body, categories, recurrence } = task;
    const newId = this.createTask(toListId, { title, status, importance, isReminderOn, reminderDateTime, dueDateTime, body, categories, recurrence });
    if (task.xMyDay) this.store.setMyDay(newId, task.xMyDay);
    for (const step of task.checklistItems ?? []) this.addStep(toListId, newId, step.displayName, step.isChecked);
    this.removeTask(fromListId, taskId);
    return newId;
  }

  addStep(listId: string, taskId: string, displayName: string, isChecked = false): void {
    const task = this.store.data.tasks[taskId];
    if (!task) return;
    const id = tempId();
    task.checklistItems = [...(task.checklistItems ?? []), { id, displayName, isChecked }];
    task.xPending = true;
    this.push({ kind: "addStep", listId, taskId, tempId: id, displayName, isChecked });
  }

  updateStep(listId: string, taskId: string, stepId: string, patch: { displayName?: string; isChecked?: boolean }): void {
    const task = this.store.data.tasks[taskId];
    const step = task?.checklistItems?.find((s) => s.id === stepId);
    if (!task || !step) return;
    Object.assign(step, patch);
    task.xPending = true;
    const add = this.ops().find((o) => o.kind === "addStep" && o.tempId === stepId && o.attempts === 0);
    if (add && add.kind === "addStep") {
      if (patch.displayName !== undefined) add.displayName = patch.displayName;
      if (patch.isChecked !== undefined) add.isChecked = patch.isChecked;
      this.changed();
    } else this.push({ kind: "updateStep", listId, taskId, stepId, patch });
  }

  removeStep(listId: string, taskId: string, stepId: string): void {
    const task = this.store.data.tasks[taskId];
    if (!task) return;
    task.checklistItems = (task.checklistItems ?? []).filter((s) => s.id !== stepId);
    const addPending = this.ops().some((o) => o.kind === "addStep" && o.tempId === stepId && o.attempts === 0);
    this.dropReferences(stepId);
    if (!addPending) this.push({ kind: "deleteStep", listId, taskId, stepId });
  }

  // ---- draining

  drain(): Promise<DrainResult> {
    this.draining ??= this.drainLoop().finally(() => (this.draining = null));
    return this.draining;
  }

  private async drainLoop(): Promise<DrainResult> {
    const graph = this.graph();
    if (!graph) return "signedOut";
    while (this.ops().length > 0) {
      const op = this.ops()[0]!;
      op.attempts++;
      try {
        await this.send(graph, op);
        this.ops().shift();
        this.lastError = null;
      } catch (err) {
        if (err instanceof OfflineError) return this.stop("offline", op);
        if (err instanceof AuthError) return this.stop(err.code === "signed_out" || err.code === "invalid_grant" ? "signedOut" : "retryLater", op);
        if (err instanceof GraphError && (err.status >= 500 || err.status === 429)) return this.stop("retryLater", op);
        // The server refused this change for good (gone, invalid): drop it and let sync restore the truth.
        this.ops().shift();
        this.lastError = err instanceof Error ? err.message : String(err);
        const listId = "listId" in op ? op.listId : undefined;
        if (listId) delete this.store.data.tasksDelta[listId];
        else delete this.store.data.listsDelta;
      }
      this.settlePending();
      this.changed();
    }
    return "done";
  }

  private stop(result: DrainResult, op: Op): DrainResult {
    op.attempts = Math.max(op.attempts, 1);
    this.changed();
    return result;
  }

  private async send(graph: Graph, op: Op): Promise<void> {
    const listPath = (id: string) => `/me/todo/lists/${enc(id)}`;
    const taskPath = (l: string, t: string) => `${listPath(l)}/tasks/${enc(t)}`;
    switch (op.kind) {
      case "createList": {
        const res = await graph.post<TaskList>("/me/todo/lists", { displayName: op.displayName });
        this.store.renameId("list", op.tempId, res.id);
        this.remap(op.tempId, res.id);
        this.store.upsertList({ ...res, xPending: false });
        return;
      }
      case "renameList": {
        const res = await graph.patch<TaskList>(listPath(op.listId), { displayName: op.displayName });
        this.store.upsertList({ ...res, xPending: false });
        return;
      }
      case "deleteList":
        return ignore404(graph.delete(listPath(op.listId)));
      case "createTask": {
        const res = await graph.post<Task>(`${listPath(op.listId)}/tasks`, toGraphTask(op.task));
        const local = this.store.data.tasks[op.tempId];
        this.store.renameId("task", op.tempId, res.id);
        this.remap(op.tempId, res.id);
        this.store.data.tasks[res.id] = { ...res, xListId: op.listId, checklistItems: local?.checklistItems ?? [], xMyDay: this.store.data.myDay[res.id], xPending: true };
        return;
      }
      case "updateTask": {
        const res = await ignore404(graph.patch<Task>(taskPath(op.listId, op.taskId), toGraphTask(op.patch)));
        const local = this.store.data.tasks[op.taskId];
        if (res && local) Object.assign(local, res, { xListId: op.listId, checklistItems: local.checklistItems });
        return;
      }
      case "deleteTask":
        return ignore404(graph.delete(taskPath(op.listId, op.taskId)));
      case "addStep": {
        const res = await graph.post<ChecklistItem>(`${taskPath(op.listId, op.taskId)}/checklistItems`, {
          displayName: op.displayName,
          isChecked: op.isChecked ?? false,
        });
        const task = this.store.data.tasks[op.taskId];
        const step = task?.checklistItems?.find((s) => s.id === op.tempId);
        if (step) Object.assign(step, res);
        this.remap(op.tempId, res.id);
        return;
      }
      case "updateStep":
        await ignore404(
          graph.patch(`${taskPath(op.listId, op.taskId)}/checklistItems/${enc(op.stepId)}`, {
            ...(op.patch.displayName !== undefined && { displayName: op.patch.displayName }),
            ...(op.patch.isChecked !== undefined && { isChecked: op.patch.isChecked }),
          }),
        );
        return;
      case "deleteStep":
        return ignore404(graph.delete(`${taskPath(op.listId, op.taskId)}/checklistItems/${enc(op.stepId)}`));
    }
  }

  // ---- internals

  private ops(): Op[] {
    return this.store.data.outbox;
  }

  private push(op: OpInput): void {
    this.ops().push({ ...op, id: randomUUID(), attempts: 0 } as Op);
    this.changed();
  }

  /** After a create, later ops that referred to the temporary id now use the server id. */
  private remap(from: string, to: string): void {
    this.aliases.set(from, to);
    for (const op of this.ops()) {
      const o = op as Record<string, unknown>;
      for (const k of ["listId", "taskId", "stepId"]) if (o[k] === from) o[k] = to;
    }
  }

  private dropReferences(id: string): void {
    this.store.data.outbox = this.ops().filter((o) => {
      if (o.attempts > 0) return true; // already on the wire: keep, the server answer decides
      const r = o as Record<string, unknown>;
      return r.tempId !== id && r.listId !== id && r.taskId !== id && r.stepId !== id;
    });
    this.changed();
  }

  /** Clears xPending on objects with nothing left in the queue. */
  private settlePending(): void {
    const busy = new Set<string>();
    for (const o of this.ops()) {
      const r = o as Record<string, unknown>;
      for (const k of ["tempId", "listId", "taskId"]) if (typeof r[k] === "string") busy.add(r[k] as string);
    }
    for (const t of Object.values(this.store.data.tasks)) if (t.xPending && !busy.has(t.id)) t.xPending = false;
    for (const l of Object.values(this.store.data.lists)) if (l.xPending && !busy.has(l.id)) l.xPending = false;
  }

  private changed(): void {
    this.store.changed();
    this.onChange();
  }
}

/** Only fields Graph accepts on create/update. */
export function toGraphTask(t: TaskPatch): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of ["title", "status", "importance", "isReminderOn", "reminderDateTime", "dueDateTime", "body", "categories", "recurrence"] as const) {
    if (t[k] !== undefined) out[k] = t[k];
  }
  return out;
}

async function ignore404<T>(p: Promise<T>): Promise<T | undefined> {
  try {
    return await p;
  } catch (err) {
    if (err instanceof GraphError && err.status === 404) return undefined;
    throw err;
  }
}
