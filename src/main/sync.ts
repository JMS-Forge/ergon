// Incremental sync with Graph delta queries: one delta link for the lists and one per list for its
// tasks. Removed items arrive with "@removed". An expired delta link (410 / syncStateNotFound)
// restarts that collection from scratch. Checklist items are not part of task delta, so they are
// fetched when a task is opened (loadChecklist) and kept across later task updates.
import type { ChecklistItem, Task, TaskList } from "../shared/types";
import { Graph, GraphError } from "./graph";
import type { Store } from "./store";

interface DeltaPage<T> {
  value: (T & { "@removed"?: unknown })[];
  "@odata.nextLink"?: string;
  "@odata.deltaLink"?: string;
}

const enc = encodeURIComponent;
const CONCURRENCY = 4;

export async function syncAll(graph: Graph, store: Store): Promise<void> {
  const listIds = await syncLists(graph, store);
  const queue = [...listIds];
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) await syncTasks(graph, store, id);
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  store.data.lastSync = new Date().toISOString();
  store.changed();
}

async function syncLists(graph: Graph, store: Store): Promise<string[]> {
  const start = store.data.listsDelta ?? "/me/todo/lists/delta";
  const pages = await readDelta<TaskList>(graph, start, () => (store.data.listsDelta = undefined), "/me/todo/lists/delta");
  for (const item of pages.items) {
    if (item["@removed"]) store.removeList(item.id);
    else {
      const { "@removed": _, ...list } = item;
      store.upsertList(list as TaskList);
    }
  }
  if (pages.full) {
    // A full read is the whole truth: lists that were not returned are gone (except ones still being created).
    const seen = new Set(pages.items.filter((i) => !i["@removed"]).map((i) => i.id));
    for (const id of Object.keys(store.data.lists)) if (!seen.has(id) && !store.data.lists[id]?.xPending) store.removeList(id);
  }
  store.data.listsDelta = pages.deltaLink;
  store.changed();
  return Object.keys(store.data.lists).filter((id) => !id.startsWith("tmp-"));
}

async function syncTasks(graph: Graph, store: Store, listId: string): Promise<void> {
  const initial = `/me/todo/lists/${enc(listId)}/tasks/delta`;
  const start = store.data.tasksDelta[listId] ?? initial;
  let pages;
  try {
    pages = await readDelta<Task>(graph, start, () => delete store.data.tasksDelta[listId], initial);
  } catch (err) {
    if (err instanceof GraphError && err.status === 404) {
      store.removeList(listId); // list deleted between the two calls
      return;
    }
    throw err;
  }
  for (const item of pages.items) {
    if (item["@removed"]) store.removeTask(item.id);
    else {
      const { "@removed": _, ...task } = item;
      store.upsertTask({ ...(task as Task), xListId: listId });
    }
  }
  if (pages.full) {
    const seen = new Set(pages.items.filter((i) => !i["@removed"]).map((i) => i.id));
    for (const t of Object.values(store.data.tasks)) {
      if (t.xListId === listId && !seen.has(t.id) && !t.xPending) store.removeTask(t.id);
    }
  }
  store.data.tasksDelta[listId] = pages.deltaLink;
  store.changed();
}

async function readDelta<T>(
  graph: Graph,
  start: string,
  resetLink: () => void,
  initial: string,
): Promise<{ items: (T & { "@removed"?: unknown; id: string })[]; deltaLink: string; full: boolean }> {
  let full = start === initial;
  let next: string | undefined = start;
  const items: (T & { "@removed"?: unknown; id: string })[] = [];
  while (next) {
    let page: DeltaPage<T & { id: string }>;
    try {
      page = await graph.get<DeltaPage<T & { id: string }>>(next);
    } catch (err) {
      if (!full && err instanceof GraphError && (err.status === 410 || err.code === "syncStateNotFound" || err.code === "resyncRequired")) {
        resetLink();
        full = true;
        items.length = 0;
        next = initial;
        continue;
      }
      throw err;
    }
    items.push(...page.value);
    if (page["@odata.deltaLink"]) return { items, deltaLink: page["@odata.deltaLink"], full };
    next = page["@odata.nextLink"];
  }
  throw new GraphError("Delta query ended without a delta link", 0, "no_delta_link");
}

/** Steps of one task (not included in task delta). */
export async function loadChecklist(graph: Graph, store: Store, listId: string, taskId: string): Promise<void> {
  if (taskId.startsWith("tmp-")) return;
  const res = await graph.get<{ value: ChecklistItem[] }>(`/me/todo/lists/${enc(listId)}/tasks/${enc(taskId)}/checklistItems`);
  const task = store.data.tasks[taskId];
  if (!task || task.xPending) return;
  task.checklistItems = res.value;
  store.changed();
}
