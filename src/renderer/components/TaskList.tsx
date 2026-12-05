import { CopilotButton } from "./Copilot";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDown, ChevronRight, CircleAlert, Plus, RefreshCw, Trash2, WifiOff } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { dateOf, dueBucket, isoDate } from "../../shared/dates";
import { parseTask } from "../../shared/nlparse";
import type { Task } from "../../shared/types";
import { quickAdd } from "../actions";
import { sortTasks, tasksForView, useUi } from "../state";
import { TaskRow } from "./TaskRow";

type Row = { kind: "task"; task: Task } | { kind: "header"; key: string; label: string; count: number; toggle?: boolean };

export function TaskList() {
  const { snapshot, view, search, showCompleted, t, set } = useUi();
  const scrollRef = useRef<HTMLDivElement>(null);
  const today = isoDate(new Date());

  const list = view.kind === "list" ? snapshot.lists.find((l) => l.id === view.id) : undefined;
  const title = search
    ? `${t.search}: “${search}”`
    : view.kind === "list"
      ? (list?.displayName ?? "")
      : { myday: t.myDay, important: t.important, planned: t.planned, all: t.all }[view.id];

  const rows = useMemo<Row[]>(() => {
    const all = sortTasks(tasksForView(snapshot, view, search), view);
    const open = all.filter((x) => x.status !== "completed");
    const done = all.filter((x) => x.status === "completed");
    const out: Row[] = [];
    if (!search && view.kind === "smart" && view.id === "planned") {
      const groups: [string, string][] = [
        ["overdue", t.overdue],
        ["today", t.today],
        ["tomorrow", t.tomorrow],
        ["week", t.thisWeek],
        ["later", t.later],
      ];
      for (const [key, label] of groups) {
        const items = open.filter((x) => dueBucket(dateOf(x.dueDateTime), today) === key);
        if (items.length) out.push({ kind: "header", key, label, count: items.length }, ...items.map((task) => ({ kind: "task" as const, task })));
      }
    } else out.push(...open.map((task) => ({ kind: "task" as const, task })));
    if (done.length) {
      out.push({ kind: "header", key: "done", label: t.completed, count: done.length, toggle: true });
      if (showCompleted || search) out.push(...done.map((task) => ({ kind: "task" as const, task })));
    }
    return out;
  }, [snapshot, view, search, showCompleted, t, today]);

  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (rows[i]?.kind === "header" ? 40 : 56),
    overscan: 12,
  });

  const subtitle =
    view.kind === "smart" && view.id === "myday" && !search
      ? new Date().toLocaleDateString(useUi.getState().settings.lang, { weekday: "long", day: "numeric", month: "long" })
      : null;

  return (
    <section className="tasks" aria-label={title}>
      <header className="tasks-head">
        <div>
          <h1 data-testid="view-title">{title}</h1>
          {subtitle && <p className="subtitle">{subtitle}</p>}
        </div>
        <div className="head-actions">
          {!search && view.kind === "smart" && view.id === "myday" && <CopilotButton action={{ kind: "planDay" }} label={t.cpPlanDay} testId="cp-plan-day" />}
          {!search && list && <CopilotButton action={{ kind: "extract", listId: list.id }} label={t.cpExtract} testId="cp-extract" />}
          {!search && list && <CopilotButton action={{ kind: "summarize", listId: list.id }} label={t.cpSummarize} testId="cp-summarize" />}
          <SyncBadge />
          {list && list.wellknownListName === "none" && list.isOwner !== false && <DeleteList listId={list.id} />}
        </div>
      </header>

      {!search && <AddTask />}

      <div className="task-scroll" ref={scrollRef} data-testid="task-scroll">
        {rows.length === 0 ? (
          <p className="empty">{search ? t.noResults : t.noTasks}</p>
        ) : (
          <div style={{ height: virtual.getTotalSize(), position: "relative" }}>
            {virtual.getVirtualItems().map((v) => {
              const row = rows[v.index]!;
              return (
                <div key={row.kind === "task" ? row.task.id : row.key} data-index={v.index} ref={virtual.measureElement} className="vrow" style={{ transform: `translateY(${v.start}px)` }}>
                  {row.kind === "task" ? (
                    <TaskRow task={row.task} showList={view.kind === "smart" || !!search} />
                  ) : (
                    <button className={`group-head ${row.key}`} disabled={!row.toggle} onClick={() => row.toggle && set({ showCompleted: !showCompleted })} data-testid={`group-${row.key}`}>
                      {row.toggle ? showCompleted || search ? <ChevronDown size={16} /> : <ChevronRight size={16} /> : null}
                      {row.label} <em>{row.count}</em>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

function AddTask() {
  const { t, view, snapshot } = useUi();
  const [text, setText] = useState("");
  const preview = useMemo(() => (text.trim() ? parseTask(text, new Date()) : null), [text]);
  const hasChips = preview && (preview.due || preview.reminder || preview.important || preview.list);

  const submit = async () => {
    const value = text.trim();
    if (!value) return;
    setText("");
    await quickAdd(value, view);
  };

  return (
    <div className="add-task">
      <Plus size={20} />
      <input
        id="new-task"
        data-testid="new-task"
        placeholder={t.addTask}
        title={t.addTaskHint}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") void submit();
          if (e.key === "Escape") setText("");
        }}
        disabled={snapshot.lists.length === 0}
      />
      {hasChips && (
        <div className="chips" data-testid="nl-preview">
          {preview.due && <span className="chip">{new Date(`${preview.due}T12:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</span>}
          {preview.reminder && <span className="chip">⏰ {preview.reminder.slice(11, 16)}</span>}
          {preview.important && <span className="chip star">★</span>}
          {preview.list && <span className="chip">#{preview.list}</span>}
        </div>
      )}
    </div>
  );
}

function SyncBadge() {
  const { snapshot, t } = useUi();
  const s = snapshot.sync;
  const icon = s.phase === "offline" ? <WifiOff size={16} /> : s.phase === "error" ? <CircleAlert size={16} /> : <RefreshCw size={16} className={s.phase === "syncing" ? "spin" : undefined} />;
  const label =
    s.phase === "offline" ? t.offline : s.phase === "error" ? `${t.syncError}: ${s.message ?? ""}` : s.phase === "syncing" ? t.syncing : s.lastSync ? `${t.synced} ${new Date(s.lastSync).toLocaleTimeString()}` : t.syncNow;
  return (
    <button className={`icon-btn sync ${s.phase}`} title={`${label}${s.pendingOps ? ` · ${s.pendingOps} ${t.pending}` : ""}`} aria-label={t.syncNow} onClick={() => void window.ergon.data.syncNow()} data-testid="sync" data-phase={s.phase}>
      {icon}
      {s.pendingOps > 0 && <em>{s.pendingOps}</em>}
    </button>
  );
}

function DeleteList({ listId }: { listId: string }) {
  const { t, set } = useUi();
  const [asking, setAsking] = useState(false);
  if (asking)
    return (
      <span className="confirm" role="alertdialog" aria-label={t.confirmDeleteList}>
        <span>{t.confirmDeleteList}</span>
        <button
          className="danger-btn"
          data-testid="confirm-delete-list"
          onClick={() => {
            setAsking(false);
            set({ view: { kind: "smart", id: "all" }, selectedTaskId: null });
            void window.ergon.lists.remove(listId);
          }}
        >
          {t.delete}
        </button>
        <button className="secondary" onClick={() => setAsking(false)}>
          {t.close}
        </button>
      </span>
    );
  return (
    <button className="icon-btn" title={t.deleteList} aria-label={t.deleteList} data-testid="delete-list" onClick={() => setAsking(true)}>
      <Trash2 size={18} />
    </button>
  );
}
