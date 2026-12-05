import { CopilotDialog } from "./components/Copilot";
import { useEffect } from "react";
import { toggleComplete, toggleImportant, toggleMyDay } from "./actions";
import { Detail } from "./components/Detail";
import { Login, QuickCapture, SettingsDialog } from "./components/Screens";
import { Sidebar } from "./components/Sidebar";
import { TaskList } from "./components/TaskList";
import { useUi } from "./state";

export function App({ quick }: { quick: boolean }) {
  const { auth, snapshot, selectedTaskId, settingsOpen, copilot } = useUi();
  useShortcuts(!quick);

  if (quick) return <QuickCapture />;
  if (!auth) return null;
  if (auth.status !== "signedIn") return <Login />;

  const selected = selectedTaskId ? snapshot.tasks.find((x) => x.id === selectedTaskId) : undefined;
  return (
    <div className={`shell${selected ? " with-detail" : ""}`}>
      <Sidebar />
      <TaskList />
      {selected && <Detail task={selected} />}
      {settingsOpen && <SettingsDialog />}
      {copilot && <CopilotDialog key={JSON.stringify(copilot)} />}
    </div>
  );
}

/** In-window shortcuts. Global ones (quick capture, show window) are registered by main. */
function useShortcuts(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const { snapshot, selectedTaskId, set, settingsOpen } = useUi.getState();
      const mod = e.ctrlKey || e.metaKey;
      const typing = e.target instanceof HTMLElement && (e.target.matches("input, textarea, select") || e.target.isContentEditable);
      const task = selectedTaskId ? snapshot.tasks.find((x) => x.id === selectedTaskId) : undefined;
      const focus = (id: string) => {
        e.preventDefault();
        document.getElementById(id)?.focus();
      };

      if (mod && e.key.toLowerCase() === "n") return focus("new-task");
      if (mod && e.key.toLowerCase() === "f") return focus("search");
      if (mod && e.key === ",") return set({ settingsOpen: true });
      if (mod && e.key.toLowerCase() === "r") {
        e.preventDefault();
        return void window.ergon.data.syncNow();
      }
      if (e.key === "Escape") {
        if (useUi.getState().copilot) return set({ copilot: null });
        if (settingsOpen) return set({ settingsOpen: false });
        if (!typing && task) return set({ selectedTaskId: null });
      }
      if (!task || typing) return;
      if (mod && e.key.toLowerCase() === "d") {
        e.preventDefault();
        void toggleComplete(task);
      } else if (mod && e.key.toLowerCase() === "i") {
        e.preventDefault();
        void toggleImportant(task);
      } else if (mod && e.key.toLowerCase() === "t") {
        e.preventDefault();
        void toggleMyDay(task);
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const rows = [...document.querySelectorAll<HTMLElement>("[data-testid=task-row]")];
        const i = rows.findIndex((r) => r.classList.contains("selected"));
        const next = rows[i + (e.key === "ArrowDown" ? 1 : -1)];
        if (next) {
          e.preventDefault();
          next.click();
          next.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
