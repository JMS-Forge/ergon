// Quick-capture parser: pulls date, time, importance and list out of a free-text
// line (pt-BR and English). Pure function of (input, now); no dependencies.

export interface ParsedTask {
  title: string; // input with the recognized tokens removed, whitespace collapsed, trimmed
  due?: string; // "YYYY-MM-DD" (local date)
  reminder?: string; // "YYYY-MM-DDTHH:mm:00" local time, only when a time was given
  important: boolean; // "!" token (standalone or trailing the text)
  list?: string; // "#name" token (first one), without "#"
}

// Word boundaries that understand unicode (\b does not).
const B = String.raw`(?<![\p{L}\p{N}])`;
const E = String.raw`(?![\p{L}\p{N}])`;
const re = (src: string) => new RegExp(src, "gu");

const pad = (n: number) => String(n).padStart(2, "0");
const fmtDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

// Lowercase and strip accents one UTF-16 unit at a time, so indexes in the
// folded text line up with the original and we can cut both in sync.
const fold = (s: string) =>
  s.split("").map((c) => c.normalize("NFD").charAt(0).toLowerCase().charAt(0) || c).join("");

const WEEKDAY: Record<string, number> = {
  dom: 0, sun: 0, seg: 1, mon: 1, ter: 2, tue: 2, qua: 3, wed: 3,
  qui: 4, thu: 4, sex: 5, fri: 5, sab: 6, sat: 6,
};
const MONTH: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};
const MONTH_RE =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const WEEKDAY_RE =
  "segunda(?:-feira)?|seg|terca(?:-feira)?|ter|quarta(?:-feira)?|qua|quinta(?:-feira)?|qui|sexta(?:-feira)?|sex|" +
  "sabado|sab|domingo|dom|monday|mon|tuesday|tues?|wednesday|wed|thursday|thurs?|friday|fri|saturday|sat|sunday|sun";

export function parseTask(input: string, now: Date): ParsedTask {
  let text = input;
  let low = fold(input);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  // Blank out a recognized token in both strings, keeping them aligned.
  const cut = (start: number, len: number) => {
    const gap = " ".repeat(len);
    text = text.slice(0, start) + gap + text.slice(start + len);
    low = low.slice(0, start) + gap + low.slice(start + len);
  };
  // First match of `rx` that `accept` approves (returns non-undefined) is removed.
  // Rejecting lets us leave look-alikes (e.g. "32/13") in the title.
  const take = <T>(rx: RegExp, accept: (m: RegExpMatchArray) => T | undefined): T | undefined => {
    for (const m of low.matchAll(rx)) {
      const v = accept(m);
      if (v !== undefined) {
        cut(m.index ?? 0, m[0].length);
        return v;
      }
    }
    return undefined;
  };

  // "#list": read the name from the original text, since folding lowercases it.
  let list: string | undefined;
  take(re(String.raw`${B}#([\p{L}\p{N}_-]+)`), (m) => {
    const at = m.index ?? 0;
    list = text.slice(at + 1, at + m[0].length);
    return true;
  });

  const important = take(re(String.raw`(?<!\S)!(?!\S)|!$`), () => true) ?? false;

  // A date that does not exist (31/02) must not be silently shifted by Date.
  const exact = (y: number, mo: number, d: number): Date | undefined => {
    const dt = new Date(y, mo, d);
    return dt.getMonth() === mo && dt.getDate() === d ? dt : undefined;
  };
  // Day/month without year: this year, or next one when already past.
  const nextYearly = (mo: number, d: number): Date | undefined => {
    const dt = exact(today.getFullYear(), mo, d);
    if (dt && dt >= today) return dt;
    return exact(today.getFullYear() + 1, mo, d);
  };
  const monthIndex = (s: string) => MONTH[s.slice(0, 3)];

  // Rules are tried in order; the first that matches wins. More specific
  // phrases come first so "depois de amanhã" is not eaten by "amanhã".
  const dateRules: Array<[RegExp, (m: RegExpMatchArray) => Date | undefined]> = [
    [re(`${B}(?:depois\\s+de\\s+amanha|day\\s+after\\s+tomorrow)${E}`), () => addDays(today, 2)],
    [re(`${B}(?:amanha|tomorrow)${E}`), () => addDays(today, 1)],
    [re(`${B}(?:hoje|today)${E}`), () => today],
    [re(`${B}(?:em|in)\\s+(\\d{1,3})\\s+(dias?|days?|semanas?|weeks?)${E}`),
      (m) => addDays(today, Number(m[1]) * (/^(?:s|w)/.test(m[2] ?? "") ? 7 : 1))],
    [re(`${B}(?:semana\\s+que\\s+vem|proxima\\s+semana|next\\s+week)${E}`), () => addDays(today, 7)],
    [re(`${B}(?:(?:na|no|next|proxima|proximo|on)\\s+)?(${WEEKDAY_RE})${E}`), (m) => {
      const name = m[1] ?? "";
      const prefixed = /\s/.test(m[0].trim());
      // "ter" (to have) and "sat" (past of sit) are common words: require a prefix.
      if (!prefixed && (name === "ter" || name === "sat")) return undefined;
      const target = WEEKDAY[name.slice(0, 3)];
      if (target === undefined) return undefined;
      // Strictly after today: the same weekday means next week.
      return addDays(today, ((target - today.getDay() + 7) % 7) || 7);
    }],
    [re(`${B}(?:dia\\s+)?(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?(?![\\p{L}\\p{N}/])`), (m) => {
      const d = Number(m[1]), mo = Number(m[2]) - 1;
      if (m[3] === undefined) return nextYearly(mo, d);
      return exact(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), mo, d);
    }],
    [re(`${B}(${MONTH_RE})\\s+(\\d{1,2})(?:st|nd|rd|th)?${E}`), (m) => nextYearly(monthIndex(m[1] ?? "") ?? -1, Number(m[2]))],
    [re(`${B}(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_RE})${E}`), (m) => nextYearly(monthIndex(m[2] ?? "") ?? -1, Number(m[1]))],
    [re(`${B}(?:no\\s+)?dia\\s+(\\d{1,2})(?![\\p{L}\\p{N}/:])`), (m) => {
      // Scan forward so "dia 31" skips months that do not have a 31st.
      const d = Number(m[1]);
      for (let i = 0; i < 13; i++) {
        const first = new Date(today.getFullYear(), today.getMonth() + i, 1);
        const dt = exact(first.getFullYear(), first.getMonth(), d);
        if (dt && dt >= today) return dt;
      }
      return undefined;
    }],
  ];
  let date: Date | undefined;
  for (const [rx, fn] of dateRules) {
    date = take(rx, fn);
    if (date) break;
  }

  // A bare number is never a time: it needs h, am/pm, HH:MM, or an "às/at" before it.
  const hm = (h: number, mi: number) => (h < 24 && mi < 60 ? h * 60 + mi : undefined);
  const prefix = String.raw`(?:(?:as|at)\s+)?`;
  const guard = String.raw`(?<![\p{L}\p{N}:/])`;
  const timeRules: Array<[RegExp, (m: RegExpMatchArray) => number | undefined]> = [
    [re(`${guard}${prefix}(\\d{1,2})(?::(\\d{2}))?\\s?(am|pm)${E}`), (m) => {
      const h = Number(m[1]);
      if (h < 1 || h > 12) return undefined;
      return hm((h % 12) + (m[3] === "pm" ? 12 : 0), Number(m[2] ?? 0));
    }],
    [re(`${guard}${prefix}(\\d{1,2})(?:h(\\d{2})?|:(\\d{2}))(?![\\p{L}\\p{N}:/])`),
      (m) => hm(Number(m[1]), Number(m[2] ?? m[3] ?? 0))],
    [re(`${B}(?:as|at)\\s+(\\d{1,2})(?![\\p{L}\\p{N}:/])`), (m) => hm(Number(m[1]), 0)],
  ];
  let minutes: number | undefined;
  for (const [rx, fn] of timeRules) {
    minutes = take(rx, fn);
    if (minutes !== undefined) break;
  }

  const result: ParsedTask = { title: text.replace(/\s+/g, " ").trim(), important };
  if (minutes !== undefined) {
    // No date given: today if the time is still ahead of now, otherwise tomorrow.
    if (!date) {
      const nowMin = now.getHours() * 60 + now.getMinutes();
      date = minutes > nowMin ? today : addDays(today, 1);
    }
    result.reminder = `${fmtDate(date)}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}:00`;
  }
  if (date) result.due = fmtDate(date);
  if (list !== undefined) result.list = list;
  return result;
}
