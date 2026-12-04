// Date helpers. Graph returns times in the local zone (Prefer: outlook.timezone), so a due date is
// the date part of dueDateTime.dateTime, and new values are written as local time + IANA zone.
import type { DateTimeTZ, DayOfWeek, Recurrence } from "./types";

export const pad = (n: number) => String(n).padStart(2, "0");

export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function localZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/** "YYYY-MM-DD" (+ optional "HH:mm") to a Graph dateTimeTimeZone in the local zone. */
export function toGraphDate(date: string, time = "00:00", zone = localZone()): DateTimeTZ {
  return { dateTime: `${date}T${time}:00.0000000`, timeZone: zone };
}

export function dateOf(v: DateTimeTZ | null | undefined): string | undefined {
  return v?.dateTime?.slice(0, 10);
}

export function timeOf(v: DateTimeTZ | null | undefined): string | undefined {
  return v?.dateTime?.slice(11, 16);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return isoDate(new Date(y, m - 1, d + days));
}

export type DueBucket = "overdue" | "today" | "tomorrow" | "week" | "later" | "none";

export function dueBucket(due: string | undefined, today: string): DueBucket {
  if (!due) return "none";
  if (due < today) return "overdue";
  if (due === today) return "today";
  if (due === addDays(today, 1)) return "tomorrow";
  if (due <= addDays(today, 7)) return "week";
  return "later";
}

export type RepeatKind = "none" | "daily" | "weekdays" | "weekly" | "monthly" | "yearly";

const DAYS: DayOfWeek[] = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** Graph recurrence for a simple repeat choice, anchored on the due date (Graph requires one). */
export function recurrenceFor(kind: RepeatKind, due: string): Recurrence | null {
  if (kind === "none") return null;
  const [y, m, d] = due.split("-").map(Number) as [number, number, number];
  const dow = DAYS[new Date(y, m - 1, d).getDay()]!;
  const range = { type: "noEnd" as const, startDate: due };
  switch (kind) {
    case "daily":
      return { pattern: { type: "daily", interval: 1 }, range };
    case "weekdays":
      return { pattern: { type: "weekly", interval: 1, daysOfWeek: ["monday", "tuesday", "wednesday", "thursday", "friday"], firstDayOfWeek: "sunday" }, range };
    case "weekly":
      return { pattern: { type: "weekly", interval: 1, daysOfWeek: [dow], firstDayOfWeek: "sunday" }, range };
    case "monthly":
      return { pattern: { type: "absoluteMonthly", interval: 1, dayOfMonth: d }, range };
    case "yearly":
      return { pattern: { type: "absoluteYearly", interval: 1, dayOfMonth: d, month: m }, range };
  }
}

export function repeatKindOf(r: Recurrence | null | undefined): RepeatKind {
  if (!r) return "none";
  const p = r.pattern;
  if (p.type === "daily") return "daily";
  if (p.type === "weekly") return p.daysOfWeek?.length === 5 ? "weekdays" : "weekly";
  if (p.type === "absoluteMonthly") return "monthly";
  if (p.type === "absoluteYearly") return "yearly";
  return "none";
}
