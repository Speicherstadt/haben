import { describe, expect, it } from "vitest";
import { verjaehrungsAufgaben } from "./uebersicht-verjaehrung.ts";

const erste = { id: "a", number: "RE-2023-001", customer: "Nordwerk" };

describe("Aufgabe zur Verjährung (#4379)", () => {
  it("zeigt ohne Forderung nichts", () => {
    expect(verjaehrungsAufgaben(null)).toEqual([]);
  });

  it("führt bei einer zur Rechnung, als Hinweis mit „voraussichtlich“", () => {
    expect(verjaehrungsAufgaben({ jahr: 2026, count: 1, open: 95_000, erste, bis: "2023-03-10" })).toMatchObject([
      {
        title: "Rechnung RE-2023-001 verjährt voraussichtlich am 31.12.2026",
        detail:
          "Nordwerk · 950,00\u00a0€ offen, danach darf der Kunde die Zahlung verweigern; eine Mahnung allein hält das nicht auf, nach einer Teilzahlung kann die Frist neu begonnen haben (§ 212 BGB)",
        href: "/rechnungen/a",
        frist: "2026-12-31",
      },
    ]);
  });

  it("fasst mehrere zusammen und führt zu den offenen Rechnungen", () => {
    expect(verjaehrungsAufgaben({ jahr: 2026, count: 3, open: 200_000, erste, bis: "2023-04-10" })).toMatchObject([
      {
        title: "3 Rechnungen verjähren voraussichtlich am 31.12.2026",
        detail: expect.stringContaining("(§ 212 BGB)"),
        href: "/rechnungen?status=offen&bis=2023-04-10",
      },
    ]);
  });
});
