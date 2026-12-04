// Local cache of one account: lists, tasks, delta links, "My Day" and the outbox. Kept in memory
// and written to a JSON file (atomic rename, mode 0600) a moment after each change.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Account, Task, TaskList } from "../shared/types";
import type { Op } from "./outbox";

export interface StoreData {
  version: 1;
  account: Account | null;
  lists: Record<string, TaskList>;
  tasks: Record<string, Task>;
  listOrder: string[];
  listsDelta?: string;
  tasksDelta: Record<string, string>;
  myDay: Record<string, string>;
  outbox: Op[];
  lastSync?: string;
}

export function emptyData(account: Account | null = null): StoreData {
  return { version: 1, account, lists: {}, tasks: {}, listOrder: [], tasksDelta: {}, myDay: {}, outbox: [] };
}

export class Store {
  data: StoreData;
  private timer: NodeJS.Timeout | null = null;
  private readonly file: string | null;

  /** dir = null keeps everything in memory (tests). */
  constructor(dir: string | null) {
    this.file = dir ? join(dir, "store.json") : null;
    if (dir) mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.data = this.read();
  }

  private read(): StoreData {
    if (!this.file) return emptyData();
    try {
      const parsed = JSON.parse(readFileSync(this.file, "utf8")) as StoreData;
      return parsed.version === 1 ? { ...emptyData(), ...parsed } : emptyData();
    } catch {
      return emptyData();
    }
  }

  reset(account: Account | null): void {
    this.data = emptyData(account);
    this.changed();
  }

  /** Schedules a write; call after every mutation. */
  changed(): void {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => this.flush(), 300);
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.file) return;
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
    renameSync(tmp, this.file);
  }

  // ---- lists

  upsertList(list: TaskList): void {
    const prev = this.data.lists[list.id];
    this.data.lists[list.id] = { ...prev, ...list };
    if (!this.data.listOrder.includes(list.id)) this.data.listOrder.push(list.id);
  }

  removeList(listId: string): void {
    delete this.data.lists[listId];
    delete this.data.tasksDelta[listId];
    this.data.listOrder = this.data.listOrder.filter((id) => id !== listId);
    for (const t of Object.values(this.data.tasks)) if (t.xListId === listId) this.removeTask(t.id);
  }

  // ---- tasks

  /** Server version of a task. Local fields and steps loaded before survive, since delta omits steps. */
  upsertTask(task: Task): void {
    const prev = this.data.tasks[task.id];
    if (prev?.xPending) return; // local edits win until the outbox confirms them
    this.data.tasks[task.id] = {
      ...task,
      checklistItems: task.checklistItems ?? prev?.checklistItems,
      xMyDay: this.data.myDay[task.id],
    };
  }

  removeTask(taskId: string): void {
    delete this.data.tasks[taskId];
    delete this.data.myDay[taskId];
  }

  /** Replaces a temporary id by the one the server assigned. */
  renameId(kind: "list" | "task", tempId: string, realId: string): void {
    if (kind === "list") {
      const list = this.data.lists[tempId];
      if (list) {
        delete this.data.lists[tempId];
        this.data.lists[realId] = { ...list, id: realId };
      }
      this.data.listOrder = this.data.listOrder.map((id) => (id === tempId ? realId : id));
      for (const t of Object.values(this.data.tasks)) if (t.xListId === tempId) t.xListId = realId;
    } else {
      const task = this.data.tasks[tempId];
      if (task) {
        delete this.data.tasks[tempId];
        this.data.tasks[realId] = { ...task, id: realId };
      }
      if (this.data.myDay[tempId]) {
        this.data.myDay[realId] = this.data.myDay[tempId]!;
        delete this.data.myDay[tempId];
      }
    }
  }

  setMyDay(taskId: string, date: string | null): void {
    if (date) this.data.myDay[taskId] = date;
    else delete this.data.myDay[taskId];
    const t = this.data.tasks[taskId];
    if (t) t.xMyDay = date ?? undefined;
  }
}
