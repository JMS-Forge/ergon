// Data model. Lists and tasks keep the Microsoft Graph To Do shape, so what the API returns can be
// stored as is; local-only fields are prefixed with "x".

export type TaskStatus = "notStarted" | "inProgress" | "completed" | "waitingOnOthers" | "deferred";
export type Importance = "low" | "normal" | "high";

/** Graph dateTimeTimeZone. Ergon asks Graph for local time (Prefer: outlook.timezone). */
export interface DateTimeTZ {
  dateTime: string;
  timeZone: string;
}

export type RecurrenceType = "daily" | "weekly" | "absoluteMonthly" | "absoluteYearly";
export type DayOfWeek = "sunday" | "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday";

export interface Recurrence {
  pattern: {
    type: RecurrenceType;
    interval: number;
    daysOfWeek?: DayOfWeek[];
    dayOfMonth?: number;
    month?: number;
    firstDayOfWeek?: DayOfWeek;
  };
  range: { type: "noEnd" | "endDate" | "numbered"; startDate: string; endDate?: string; numberOfOccurrences?: number };
}

export interface ChecklistItem {
  id: string;
  displayName: string;
  isChecked: boolean;
  createdDateTime?: string;
  checkedDateTime?: string;
}

export interface Task {
  id: string;
  title: string;
  status: TaskStatus;
  importance: Importance;
  isReminderOn?: boolean;
  reminderDateTime?: DateTimeTZ | null;
  dueDateTime?: DateTimeTZ | null;
  completedDateTime?: DateTimeTZ | null;
  body?: { content: string; contentType: "text" | "html" };
  categories?: string[];
  recurrence?: Recurrence | null;
  createdDateTime?: string;
  lastModifiedDateTime?: string;
  checklistItems?: ChecklistItem[];
  /** Local: list the task belongs to. */
  xListId: string;
  /** Local: "My Day" is not exposed by Graph, so Ergon keeps it on this machine (YYYY-MM-DD). */
  xMyDay?: string;
  /** Local: there are queued changes not yet confirmed by the server. */
  xPending?: boolean;
}

export type WellKnownList = "none" | "defaultList" | "flaggedEmails" | "unknownFutureValue";

export interface TaskList {
  id: string;
  displayName: string;
  isOwner?: boolean;
  isShared?: boolean;
  wellknownListName?: WellKnownList;
  xPending?: boolean;
}

export interface Account {
  id: string;
  name: string;
  username: string;
}

export type SyncPhase = "idle" | "syncing" | "offline" | "error";

export interface SyncState {
  phase: SyncPhase;
  lastSync?: string;
  pendingOps: number;
  message?: string;
}

export interface Snapshot {
  account: Account | null;
  lists: TaskList[];
  tasks: Task[];
  sync: SyncState;
}

/** Fields the UI may change on a task. */
export type TaskPatch = Partial<
  Pick<
    Task,
    | "title"
    | "status"
    | "importance"
    | "isReminderOn"
    | "reminderDateTime"
    | "dueDateTime"
    | "body"
    | "categories"
    | "recurrence"
  >
>;

export interface NewTask extends TaskPatch {
  title: string;
}

export type Theme = "system" | "light" | "dark";
export type Lang = "pt-BR" | "en";

export interface Settings {
  theme: Theme;
  lang: Lang;
  quickCaptureShortcut: string;
  showWindowShortcut: string;
  launchAtLogin: boolean;
  closeToTray: boolean;
  /** Application (client) ID typed by the user; overrides the built-in one. */
  clientId: string;
  /** Lists that agents (MCP) may change. The Copilot needs no list permission: the user confirms each change. */
  agentWritableLists: string[];
  /** "off" | "anthropic" | "openai" | "ollama". Off by default: nothing is sent to any AI. */
  copilotProvider: string;
  /** Empty: the provider's default model. */
  copilotModel: string;
  /** Empty: the provider's official endpoint (or local Ollama). */
  copilotBaseUrl: string;
}

export const defaultSettings: Settings = {
  theme: "system",
  lang: "pt-BR",
  quickCaptureShortcut: "CommandOrControl+Alt+Space",
  showWindowShortcut: "CommandOrControl+Alt+E",
  launchAtLogin: false,
  closeToTray: true,
  clientId: "",
  agentWritableLists: [],
  copilotProvider: "off",
  copilotModel: "",
  copilotBaseUrl: "",
};

export type AuthState =
  | { status: "signedOut"; configured: boolean }
  | { status: "signingIn" }
  | { status: "signedIn"; account: Account; keychain: boolean }
  | { status: "error"; message: string };
