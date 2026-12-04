import { CalendarDays, Home, List, ListTodo, Plus, Search, Settings, Star, Sun, Users } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { isoDate } from "../../shared/dates";
import type { TaskList } from "../../shared/types";
import { useUi, type SmartView, type View } from "../state";

export function Sidebar() {
  const { snapshot, view, t, search, set } = useUi();
  const [editing, setEditing] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const today = isoDate(new Date());

  const counts = useMemo(() => {
    const open = snapshot.tasks.filter((x) => x.status !== "completed");
    const byList = new Map<string, number>();
    for (const x of open) byList.set(x.xListId, (byList.get(x.xListId) ?? 0) + 1);
    return {
      myday: open.filter((x) => x.xMyDay === today).length,
      important: open.filter((x) => x.importance === "high").length,
      planned: open.filter((x) => x.dueDateTime).length,
      all: open.length,
      byList,
    };
  }, [snapshot.tasks, today]);

  const smart: { id: SmartView; label: string; icon: React.ReactNode }[] = [
    { id: "myday", label: t.myDay, icon: <Sun size={18} /> },
    { id: "important", label: t.important, icon: <Star size={18} /> },
    { id: "planned", label: t.planned, icon: <CalendarDays size={18} /> },
    { id: "all", label: t.all, icon: <ListTodo size={18} /> },
  ];

  const go = (v: View) => set({ view: v, search: "", selectedTaskId: null });
  const active = (v: View) => !search && view.kind === v.kind && view.id === v.id;

  // The name is asked first: the list id changes when the server confirms it, so it cannot key an input.
  const createList = async (name: string) => {
    setCreating(false);
    if (!name.trim()) return;
    const id = await window.ergon.lists.create(name.trim());
    go({ kind: "list", id });
  };

  const listIcon = (l: TaskList) =>
    l.wellknownListName === "defaultList" ? <Home size={18} /> : l.isShared ? <Users size={18} /> : <List size={18} />;

  return (
    <nav className="sidebar" aria-label={t.lists}>
      <label className="search">
        <Search size={16} />
        <input
          ref={searchRef}
          id="search"
          data-testid="search"
          type="search"
          placeholder={t.search}
          value={search}
          onChange={(e) => set({ search: e.target.value, selectedTaskId: null })}
          onKeyDown={(e) => e.key === "Escape" && set({ search: "" })}
        />
      </label>

      <ul className="nav">
        {smart.map((s) => (
          <li key={s.id}>
            <button className={active({ kind: "smart", id: s.id }) ? "nav-item active" : "nav-item"} onClick={() => go({ kind: "smart", id: s.id })} data-testid={`smart-${s.id}`}>
              {s.icon}
              <span>{s.label}</span>
              {counts[s.id] > 0 && <em>{counts[s.id]}</em>}
            </button>
          </li>
        ))}
      </ul>

      <div className="nav-sep" />

      <ul className="nav lists">
        {snapshot.lists
          .filter((l) => l.wellknownListName !== "flaggedEmails" || counts.byList.get(l.id))
          .map((l) => (
            <li key={l.id}>
              {editing === l.id ? (
                <input
                  className="nav-edit"
                  autoFocus
                  defaultValue={l.displayName}
                  onFocus={(e) => e.currentTarget.select()}
                  onBlur={(e) => {
                    const name = e.currentTarget.value.trim();
                    if (name && name !== l.displayName) void window.ergon.lists.rename(l.id, name);
                    setEditing(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") setEditing(null);
                  }}
                />
              ) : (
                <button
                  className={active({ kind: "list", id: l.id }) ? "nav-item active" : "nav-item"}
                  onClick={() => go({ kind: "list", id: l.id })}
                  onDoubleClick={() => l.wellknownListName === "none" && setEditing(l.id)}
                  data-testid={`list-${l.displayName}`}
                  title={l.isShared ? t.sharedList : undefined}
                >
                  {listIcon(l)}
                  <span className={l.xPending ? "pending" : undefined}>{l.displayName}</span>
                  {(counts.byList.get(l.id) ?? 0) > 0 && <em>{counts.byList.get(l.id)}</em>}
                </button>
              )}
            </li>
          ))}
        {creating && (
          <li>
            <input
              className="nav-edit"
              autoFocus
              placeholder={t.untitledList}
              data-testid="new-list-name"
              onBlur={(e) => void createList(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") setCreating(false);
              }}
            />
          </li>
        )}
      </ul>

      <div className="sidebar-foot">
        <button className="nav-item" onClick={() => setCreating(true)} data-testid="new-list">
          <Plus size={18} />
          <span>{t.newList}</span>
        </button>
        <button className="icon-btn" onClick={() => set({ settingsOpen: true })} title={t.settings} aria-label={t.settings} data-testid="open-settings">
          <Settings size={18} />
        </button>
      </div>
    </nav>
  );
}
