import { describe, it, expect } from "vitest";
import { parseTask } from "../src/shared/nlparse";

// Friday, 2026-12-04 10:00 local.
const now = new Date(2026, 11, 4, 10, 0);
const p = (s: string) => parseTask(s, now);

describe("relative days", () => {
  it("amanhã with time, ! and title cleanup", () => {
    expect(p("Pagar luz amanhã 9h !")).toEqual({
      title: "Pagar luz", due: "2026-12-05", reminder: "2026-12-05T09:00:00", important: true,
    });
  });
  it("amanha without accent / tomorrow", () => {
    expect(p("Ligar amanha").due).toBe("2026-12-05");
    expect(p("Call mom TOMORROW")).toMatchObject({ title: "Call mom", due: "2026-12-05" });
  });
  it("hoje / today", () => {
    expect(p("Estudar hoje")).toMatchObject({ title: "Estudar", due: "2026-12-04" });
    expect(p("Gym today").due).toBe("2026-12-04");
  });
  it("depois de amanhã / day after tomorrow", () => {
    expect(p("Dentista depois de amanhã")).toMatchObject({ title: "Dentista", due: "2026-12-06" });
    expect(p("Dentist day after tomorrow").due).toBe("2026-12-06");
  });
  it("em N dias / in N days", () => {
    expect(p("Revisar em 3 dias")).toMatchObject({ title: "Revisar", due: "2026-12-07" });
    expect(p("Review in 10 days").due).toBe("2026-12-14");
  });
  it("semana que vem / next week", () => {
    expect(p("Planejar semana que vem")).toMatchObject({ title: "Planejar", due: "2026-12-11" });
    expect(p("Plan next week").due).toBe("2026-12-11");
  });
});

describe("weekdays", () => {
  it("resolves to the next occurrence, with prefixes", () => {
    expect(p("Reunião na segunda")).toMatchObject({ title: "Reunião", due: "2026-12-07" });
    expect(p("Churrasco no sábado").due).toBe("2026-12-05");
    expect(p("Missa domingo").due).toBe("2026-12-06");
    expect(p("Aula terça").due).toBe("2026-12-08");
    expect(p("Feira próxima quarta").due).toBe("2026-12-09");
  });
  it("same weekday as today means next week", () => {
    expect(p("Relatório sexta").due).toBe("2026-12-11");
    expect(p("Report next friday")).toMatchObject({ title: "Report", due: "2026-12-11" });
  });
  it("abbreviations and English", () => {
    expect(p("Treino seg").due).toBe("2026-12-07");
    expect(p("Lunch on wed").due).toBe("2026-12-09");
    expect(p("Meeting monday").due).toBe("2026-12-07");
  });
  it("ambiguous words need a prefix", () => {
    expect(p("Ter que pagar")).toEqual({ title: "Ter que pagar", important: false });
    expect(p("Reunião no ter").due).toBe("2026-12-08");
  });
});

describe("dates", () => {
  it("dia N: this month, next month when past, today when equal", () => {
    expect(p("Aluguel dia 15")).toMatchObject({ title: "Aluguel", due: "2026-12-15" });
    expect(p("Boleto dia 2").due).toBe("2027-01-02");
    expect(p("Hoje é dia 4").due).toBe("2026-12-04");
  });
  it("dd/mm, dd/mm/yyyy, dd/mm/yy", () => {
    expect(p("Festa 15/12")).toMatchObject({ title: "Festa", due: "2026-12-15" });
    expect(p("Viagem 15/12/2027").due).toBe("2027-12-15");
    expect(p("Viagem 15/12/27").due).toBe("2027-12-15");
  });
  it("dd/mm already past rolls to next year", () => {
    expect(p("Aniversário 10/03").due).toBe("2027-03-10");
  });
  it("invalid dates stay in the title", () => {
    expect(p("Ver 31/02")).toEqual({ title: "Ver 31/02", important: false });
  });
  it("english month names", () => {
    expect(p("Party dec 15")).toMatchObject({ title: "Party", due: "2026-12-15" });
    expect(p("Trip 15 jan").due).toBe("2027-01-15");
  });
});

describe("times", () => {
  it("9h, 9h30, 14:30, às 14h, at 9", () => {
    expect(p("A 9h30 amanhã").reminder).toBe("2026-12-05T09:30:00");
    expect(p("Reunião amanhã às 14:30")).toMatchObject({ title: "Reunião", reminder: "2026-12-05T14:30:00" });
    expect(p("Café amanhã as 14h").reminder).toBe("2026-12-05T14:00:00");
    expect(p("Call tomorrow at 9").reminder).toBe("2026-12-05T09:00:00");
  });
  it("am/pm", () => {
    expect(p("Call tomorrow 9am").reminder).toBe("2026-12-05T09:00:00");
    expect(p("Dinner tomorrow 9:30pm").reminder).toBe("2026-12-05T21:30:00");
    expect(p("Lunch tomorrow 12pm").reminder).toBe("2026-12-05T12:00:00");
    expect(p("Wake tomorrow 12am").reminder).toBe("2026-12-05T00:00:00");
  });
  it("time still ahead today sets due to today", () => {
    expect(p("Remédio 14:30")).toEqual({
      title: "Remédio", due: "2026-12-04", reminder: "2026-12-04T14:30:00", important: false,
    });
  });
  it("time already past rolls to tomorrow", () => {
    expect(p("Remédio 8h")).toMatchObject({ due: "2026-12-05", reminder: "2026-12-05T08:00:00" });
    expect(p("Remédio 10h").due).toBe("2026-12-05"); // equal to now is not ahead
  });
  it("explicit date and time", () => {
    expect(p("Show 20/12 às 21h")).toEqual({
      title: "Show", due: "2026-12-20", reminder: "2026-12-20T21:00:00", important: false,
    });
  });
  it("hoje with a past time stays today", () => {
    expect(p("Algo hoje 8h")).toMatchObject({ due: "2026-12-04", reminder: "2026-12-04T08:00:00" });
  });
  it("out-of-range times are ignored", () => {
    expect(p("Ver 25h")).toEqual({ title: "Ver 25h", important: false });
    expect(p("Ver 13pm").reminder).toBeUndefined();
  });
});

describe("bare numbers are not times", () => {
  it("keeps quantities and chapters", () => {
    expect(p("comprar 2 pães")).toEqual({ title: "comprar 2 pães", important: false });
    expect(p("ler capítulo 9")).toEqual({ title: "ler capítulo 9", important: false });
    expect(p("buy 3 apples tomorrow")).toMatchObject({ title: "buy 3 apples", due: "2026-12-05" });
  });
});

describe("importance and list", () => {
  it("standalone and trailing !", () => {
    expect(p("! Pagar conta").important).toBe(true);
    expect(p("Pagar conta!")).toMatchObject({ title: "Pagar conta", important: true });
    expect(p("Pagar conta").important).toBe(false);
  });
  it("#list keeps case and unicode, first one only", () => {
    expect(p("Comprar leite #Mercado")).toMatchObject({ title: "Comprar leite", list: "Mercado" });
    expect(p("Ideia #pós-treino_2")).toMatchObject({ title: "Ideia", list: "pós-treino_2" });
    expect(p("x #a #b")).toMatchObject({ list: "a", title: "x #b" });
  });
  it("combines everything", () => {
    expect(p("Enviar proposta sexta às 16h #trabalho !")).toEqual({
      title: "Enviar proposta", due: "2026-12-11", reminder: "2026-12-11T16:00:00",
      important: true, list: "trabalho",
    });
  });
  it("plain text is untouched", () => {
    expect(p("  Só   uma   tarefa  ")).toEqual({ title: "Só uma tarefa", important: false });
  });
});
