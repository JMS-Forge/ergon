import { Bell, CalendarDays, Repeat, Star, Sun } from "lucide-react";
import { dateOf, dueBucket, isoDate } from "../../shared/dates";
import type { Task } from "../../shared/types";
import { toggleComplete, toggleImportant } from "../actions";
import { useUi } from "../state";

export function TaskRow({ task, showList }: { task: Task; showList: boolean }) {
  const { selectedTaskId, snapshot, t, set } = useUi();
  const done = task.status === "completed";
  const today = isoDate(new Date());
  const due = dateOf(task.dueDateTime);
  const bucket = dueBucket(due, today);
  const steps = task.checklistItems ?? [];
  const list = showList ? snapshot.lists.find((l) => l.id === task.xListId) : undefined;

  const meta: React.ReactNode[] = [];
  if (task.xMyDay === today) meta.push(<span key="d"><Sun size={12} /> {t.myDay}</span>);
  if (list) meta.push(<span key="l">{list.displayName}</span>);
  if (steps.length) meta.push(<span key="s">{steps.filter((s) => s.isChecked).length}/{steps.length} {t.steps}</span>);
  if (due)
    meta.push(
      <span key="due" className={!done && bucket === "overdue" ? "overdue" : bucket === "today" ? "today" : undefined}>
        <CalendarDays size={12} /> {bucket === "today" ? t.today : bucket === "tomorrow" ? t.tomorrow : new Date(`${due}T12:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
      </span>,
    );
  if (task.isReminderOn) meta.push(<Bell key="r" size={12} />);
  if (task.recurrence) meta.push(<Repeat key="rep" size={12} />);

  return (
    <div
      className={`task-row${selectedTaskId === task.id ? " selected" : ""}${done ? " done" : ""}${task.xPending ? " pending" : ""}`}
      onClick={() => set({ selectedTaskId: task.id })}
      data-testid="task-row"
      data-title={task.title}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === "Enter" && set({ selectedTaskId: task.id })}
    >
      <button
        className={`check${done ? " checked" : ""}`}
        aria-label={done ? t.markIncomplete : t.markComplete}
        data-testid="toggle-complete"
        onClick={(e) => {
          e.stopPropagation();
          void toggleComplete(task);
        }}
      />
      <div className="task-text">
        <span className="task-title">{task.title}</span>
        {meta.length > 0 && <span className="task-meta">{meta}</span>}
      </div>
      <button
        className={`star${task.importance === "high" ? " on" : ""}`}
        aria-label={t.markImportant}
        data-testid="toggle-important"
        onClick={(e) => {
          e.stopPropagation();
          void toggleImportant(task);
        }}
      >
        <Star size={18} />
      </button>
    </div>
  );
}
