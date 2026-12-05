import { CopilotButton } from "./Copilot";
import { Bell, CalendarDays, Plus, Repeat, Star, Sun, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { dateOf, isoDate, recurrenceFor, repeatKindOf, timeOf, toGraphDate, type RepeatKind } from "../../shared/dates";
import type { Task } from "../../shared/types";
import { deleteTask, moveTask, toggleComplete, toggleImportant, toggleMyDay, updateTask } from "../actions";
import { useUi } from "../state";

export function Detail({ task }: { task: Task }) {
  const { t, snapshot, set } = useUi();
  const today = isoDate(new Date());
  const due = dateOf(task.dueDateTime) ?? "";
  const repeat = repeatKindOf(task.recurrence);

  useEffect(() => {
    void window.ergon.data.loadChecklist(task.xListId, task.id);
  }, [task.id, task.xListId]);

  const setDue = (date: string) => {
    if (!date) return void updateTask(task, { dueDateTime: null, recurrence: null });
    const patch: Parameters<typeof updateTask>[1] = { dueDateTime: toGraphDate(date) };
    if (repeat !== "none") patch.recurrence = recurrenceFor(repeat, date);
    void updateTask(task, patch);
  };

  const setReminder = (value: string) => {
    if (!value) return void updateTask(task, { isReminderOn: false, reminderDateTime: null });
    void updateTask(task, { isReminderOn: true, reminderDateTime: toGraphDate(value.slice(0, 10), value.slice(11, 16)) });
  };

  const setRepeat = (kind: RepeatKind) => {
    const anchor = due || today;
    void updateTask(task, kind === "none" ? { recurrence: null } : { recurrence: recurrenceFor(kind, anchor), dueDateTime: toGraphDate(anchor) });
  };

  const reminderValue = task.isReminderOn && task.reminderDateTime ? `${dateOf(task.reminderDateTime)}T${timeOf(task.reminderDateTime)}` : "";

  return (
    <aside className="detail" aria-label={task.title} data-testid="detail">
      <div className="detail-scroll">
        <div className="card title-card">
          <button className={`check${task.status === "completed" ? " checked" : ""}`} aria-label={t.markComplete} onClick={() => void toggleComplete(task)} />
          <EditableTitle task={task} />
          <button className={`star${task.importance === "high" ? " on" : ""}`} aria-label={t.markImportant} onClick={() => void toggleImportant(task)}>
            <Star size={20} />
          </button>
        </div>

        <div className="copilot-row">
          <CopilotButton action={{ kind: "breakdown", taskId: task.id }} label={t.cpBreakdown} testId="cp-breakdown" />
          <CopilotButton action={{ kind: "triage", taskId: task.id }} label={t.cpTriage} testId="cp-triage" />
        </div>

        <div className="card steps">
          {(task.checklistItems ?? []).map((s) => (
            <div className={`step${s.isChecked ? " done" : ""}`} key={s.id}>
              <button className={`check small${s.isChecked ? " checked" : ""}`} aria-label={t.markComplete} onClick={() => void window.ergon.steps.update(task.xListId, task.id, s.id, { isChecked: !s.isChecked })} />
              <input
                defaultValue={s.displayName}
                key={s.displayName}
                onBlur={(e) => {
                  const v = e.currentTarget.value.trim();
                  if (v && v !== s.displayName) void window.ergon.steps.update(task.xListId, task.id, s.id, { displayName: v });
                }}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
              <button className="icon-btn tiny" aria-label={t.delete} onClick={() => void window.ergon.steps.remove(task.xListId, task.id, s.id)}>
                <X size={14} />
              </button>
            </div>
          ))}
          <label className="step add">
            <Plus size={16} />
            <input
              placeholder={t.addStep}
              data-testid="add-step"
              onKeyDown={(e) => {
                const v = e.currentTarget.value.trim();
                if (e.key === "Enter" && v) {
                  void window.ergon.steps.add(task.xListId, task.id, v);
                  e.currentTarget.value = "";
                }
              }}
            />
          </label>
        </div>

        <div className="card">
          <button className={`row-btn${task.xMyDay === today ? " on" : ""}`} onClick={() => void toggleMyDay(task)} data-testid="toggle-myday">
            <Sun size={18} /> {task.xMyDay === today ? t.removeFromMyDay : t.addToMyDay}
          </button>
        </div>

        <div className="card fields">
          <label className="field">
            <Bell size={18} />
            <span>{t.remindMe}</span>
            <input type="datetime-local" value={reminderValue} onChange={(e) => setReminder(e.target.value)} data-testid="reminder" />
          </label>
          <label className="field">
            <CalendarDays size={18} />
            <span>{t.dueDate}</span>
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} data-testid="due" />
          </label>
          <label className="field">
            <Repeat size={18} />
            <span>{t.repeat}</span>
            <select value={repeat} onChange={(e) => setRepeat(e.target.value as RepeatKind)} data-testid="repeat">
              <option value="none">{t.repeatNone}</option>
              <option value="daily">{t.repeatDaily}</option>
              <option value="weekdays">{t.repeatWeekdays}</option>
              <option value="weekly">{t.repeatWeekly}</option>
              <option value="monthly">{t.repeatMonthly}</option>
              <option value="yearly">{t.repeatYearly}</option>
            </select>
          </label>
        </div>

        <div className="card">
          <label className="field">
            <span>{t.moveTo}</span>
            <select value={task.xListId} onChange={(e) => void moveTask(task, e.target.value)} data-testid="move-to">
              {snapshot.lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.displayName}
                </option>
              ))}
            </select>
          </label>
        </div>

        <Notes task={task} />
      </div>

      <footer className="detail-foot">
        <button className="icon-btn" onClick={() => set({ selectedTaskId: null })} aria-label={t.close} title={t.close}>
          <X size={18} />
        </button>
        <span>{task.createdDateTime ? `${t.createdOn} ${new Date(task.createdDateTime).toLocaleDateString()}` : ""}</span>
        <button className="icon-btn danger" onClick={() => void deleteTask(task)} aria-label={t.deleteTask} title={t.deleteTask} data-testid="delete-task">
          <Trash2 size={18} />
        </button>
      </footer>
    </aside>
  );
}

function EditableTitle({ task }: { task: Task }) {
  const [value, setValue] = useState(task.title);
  useEffect(() => setValue(task.title), [task.title]);
  const save = () => {
    const v = value.trim();
    if (v && v !== task.title) void updateTask(task, { title: v });
    else setValue(task.title);
  };
  return (
    <textarea
      className={`title-input${task.status === "completed" ? " done" : ""}`}
      rows={1}
      value={value}
      data-testid="detail-title"
      onChange={(e) => setValue(e.target.value.replace(/\n/g, " "))}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}

/** Graph may store notes as HTML (when written by Outlook); show its text and save plain text. */
function Notes({ task }: { task: Task }) {
  const { t } = useUi();
  const text = task.body?.contentType === "html" ? htmlToText(task.body.content) : (task.body?.content ?? "");
  const [value, setValue] = useState(text);
  useEffect(() => setValue(text), [text]);
  return (
    <div className="card">
      <textarea
        className="notes"
        placeholder={t.notes}
        value={value}
        data-testid="notes"
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => value !== text && void updateTask(task, { body: { content: value, contentType: "text" } })}
      />
    </div>
  );
}

function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return (doc.body.textContent ?? "").trim();
}
