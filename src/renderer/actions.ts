// UI actions: small wrappers over window.ergon that know about views and the quick-capture syntax.
import { isoDate, toGraphDate } from "../shared/dates";
import { parseTask } from "../shared/nlparse";
import type { NewTask, Task, TaskList, TaskPatch } from "../shared/types";
import { useUi, type View } from "./state";

const api = () => window.ergon;

export function defaultListId(lists: TaskList[]): string | undefined {
  return (lists.find((l) => l.wellknownListName === "defaultList") ?? lists.find((l) => l.isOwner !== false))?.id;
}

function findList(lists: TaskList[], name: string): TaskList | undefined {
  const n = name.toLocaleLowerCase();
  return lists.find((l) => l.displayName.toLocaleLowerCase() === n) ?? lists.find((l) => l.displayName.toLocaleLowerCase().startsWith(n));
}

/** Creates a task from typed text ("pagar luz amanhã 9h ! #casa"), in the right list for the view. */
export async function quickAdd(text: string, view: View | null): Promise<{ id: string; list: TaskList | undefined } | null> {
  const { snapshot } = useUi.getState();
  const parsed = parseTask(text, new Date());
  if (!parsed.title) return null;
  const named = parsed.list ? findList(snapshot.lists, parsed.list) : undefined;
  const listId = named?.id ?? (view?.kind === "list" ? view.id : defaultListId(snapshot.lists));
  if (!listId) return null;

  const task: NewTask = { title: parsed.title };
  if (parsed.important || (view?.kind === "smart" && view.id === "important")) task.importance = "high";
  const due = parsed.due ?? (view?.kind === "smart" && view.id === "planned" ? isoDate(new Date()) : undefined);
  if (due) task.dueDateTime = toGraphDate(due);
  if (parsed.reminder) {
    task.isReminderOn = true;
    task.reminderDateTime = toGraphDate(parsed.reminder.slice(0, 10), parsed.reminder.slice(11, 16));
  }
  const id = await api().tasks.create(listId, task);
  if (view?.kind === "smart" && view.id === "myday") await api().tasks.setMyDay(id, true);
  return { id, list: snapshot.lists.find((l) => l.id === listId) };
}

export const updateTask = (t: Task, patch: TaskPatch) => api().tasks.update(t.xListId, t.id, patch);

export const toggleComplete = (t: Task) => updateTask(t, { status: t.status === "completed" ? "notStarted" : "completed" });

export const toggleImportant = (t: Task) => updateTask(t, { importance: t.importance === "high" ? "normal" : "high" });

export const toggleMyDay = (t: Task) => api().tasks.setMyDay(t.id, t.xMyDay !== isoDate(new Date()));

export async function deleteTask(t: Task): Promise<void> {
  const { selectedTaskId, set } = useUi.getState();
  if (selectedTaskId === t.id) set({ selectedTaskId: null });
  await api().tasks.remove(t.xListId, t.id);
}

export async function moveTask(t: Task, toListId: string): Promise<void> {
  const newId = await api().tasks.move(t.xListId, t.id, toListId);
  const { selectedTaskId, set } = useUi.getState();
  if (selectedTaskId === t.id) set({ selectedTaskId: newId });
}
