import { create } from "zustand";
import { isoDate } from "../shared/dates";
import type { CopilotAction } from "../shared/copilot";
import { defaultSettings, type AuthState, type Settings, type Snapshot, type Task } from "../shared/types";
import { dictionaries, type Dict } from "./i18n";

export type SmartView = "myday" | "important" | "planned" | "all";
export type View = { kind: "smart"; id: SmartView } | { kind: "list"; id: string };

interface UiState {
  snapshot: Snapshot;
  auth: AuthState | null;
  settings: Settings;
  view: View;
  selectedTaskId: string | null;
  search: string;
  showCompleted: boolean;
  settingsOpen: boolean;
  /** Copilot action being prepared; "extract" without text asks for the text first. */
  copilot: CopilotAction | { kind: "extract"; listId: string } | null;
  t: Dict;
  set: (patch: Partial<Omit<UiState, "set">>) => void;
}

const empty: Snapshot = { account: null, lists: [], tasks: [], sync: { phase: "idle", pendingOps: 0 } };

export const useUi = create<UiState>((set) => ({
  snapshot: empty,
  auth: null,
  settings: defaultSettings,
  view: { kind: "smart", id: "myday" },
  selectedTaskId: null,
  search: "",
  showCompleted: false,
  settingsOpen: false,
  copilot: null,
  t: dictionaries["pt-BR"],
  set: (patch) => set(patch),
}));

/** Wires main-process pushes into the store. Call once. */
export async function connect(): Promise<void> {
  const api = window.ergon;
  const s = useUi.getState().set;
  const applySettings = (settings: Settings) => {
    s({ settings, t: dictionaries[settings.lang] ?? dictionaries["pt-BR"] });
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.lang = settings.lang;
  };
  api.on("snapshot", (p) => s({ snapshot: p as Snapshot }));
  api.on("auth", (p) => s({ auth: p as AuthState }));
  api.on("settings", (p) => applySettings(p as Settings));
  const [auth, snapshot, settings] = await Promise.all([api.auth.state(), api.data.snapshot(), api.settings.get()]);
  applySettings(settings);
  s({ auth, snapshot });
  // Open on the default list when "My Day" is empty, so first runs do not look blank.
  const today = isoDate(new Date());
  if (!snapshot.tasks.some((t) => t.xMyDay === today)) {
    const def = snapshot.lists.find((l) => l.wellknownListName === "defaultList");
    if (def) s({ view: { kind: "list", id: def.id } });
  }
}

export const today = () => isoDate(new Date());

/** Tasks shown for a view (before splitting completed ones). */
export function tasksForView(snapshot: Snapshot, view: View, search: string): Task[] {
  const q = search.trim().toLocaleLowerCase();
  let tasks = snapshot.tasks;
  if (q) {
    return tasks.filter(
      (t) => t.title.toLocaleLowerCase().includes(q) || (t.body?.content ?? "").toLocaleLowerCase().includes(q) || t.checklistItems?.some((s) => s.displayName.toLocaleLowerCase().includes(q)),
    );
  }
  const td = today();
  if (view.kind === "list") tasks = tasks.filter((t) => t.xListId === view.id);
  else if (view.id === "myday") tasks = tasks.filter((t) => t.xMyDay === td);
  else if (view.id === "important") tasks = tasks.filter((t) => t.importance === "high");
  else if (view.id === "planned") tasks = tasks.filter((t) => !!t.dueDateTime);
  return tasks;
}

export function sortTasks(tasks: Task[], view: View): Task[] {
  const byDue = (a: Task, b: Task) => (a.dueDateTime?.dateTime ?? "9999").localeCompare(b.dueDateTime?.dateTime ?? "9999");
  const byCreated = (a: Task, b: Task) => (b.createdDateTime ?? "").localeCompare(a.createdDateTime ?? "");
  return [...tasks].sort((a, b) => {
    if (view.kind === "smart" && view.id === "planned") return byDue(a, b) || byCreated(a, b);
    if (a.importance !== b.importance) return a.importance === "high" ? -1 : b.importance === "high" ? 1 : 0;
    return byCreated(a, b);
  });
}
