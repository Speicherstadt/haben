import type { OpenItem } from "@haben/core";
import { beforeEach, expect, it, vi } from "vitest";
import { offeneMitBetrag } from "./transaction-list.ts";
import { vorschlagsverteilung } from "./vorschlaege-verteilen.ts";

/*
 * Der Filter „Mit Vorschlag“ fragt Seite für Seite nach Vorschlägen (#3739). Umsätze über einen Betrag lädt eine Anfrage
 * dabei nur einmal, sonst dauerte der Filter bei vielen offenen Umsätzen ein Vielfaches. Daten erfunden.
 */
vi.mock("./transaction-list.ts", () => ({ offeneMitBetrag: vi.fn() }));

const [BUS, HOTEL] = ["DE02100100100006820101", "DE44500105175407324931"];
const beleg = (id: string, open: number, iban: string): OpenItem => ({
  type: "document",
  id,
  number: id,
  date: "2026-12-01",
  dueDate: null,
  open,
  partyName: "Lieferant",
  partyIbans: [iban],
});
const umsatz = (id: string, bookingDate: string, open: number, counterpartyIban: string) => ({
  id,
  bookingDate,
  bankAccountId: "konto",
  open,
  amount: open,
  counterpartyName: "Kartenzahlung",
  counterpartyIban,
  purpose: "Zahlung",
});
const items = [beleg("Bus", -1350, BUS), beleg("Hotel", -5000, HOTEL)];
const [bus, anzahlung, hotel] = [
  umsatz("bus", "2026-12-02", -1350, BUS),
  umsatz("anzahlung", "2026-12-04", -1350, HOTEL),
  umsatz("hotel", "2026-12-03", -5000, HOTEL),
];
const geladen = () => vi.mocked(offeneMitBetrag).mock.calls.map(([betraege]) => betraege);

beforeEach(() => {
  vi.mocked(offeneMitBetrag)
    .mockReset()
    .mockImplementation(async (betraege) => [bus, anzahlung, hotel].filter(({ open }) => betraege.includes(open)) as never);
});

it("lädt die Umsätze über einen Betrag je Anfrage nur einmal", async () => {
  const verteilung = vorschlagsverteilung(items, []);
  const erste = await verteilung([bus]);
  expect(await verteilung([bus])).toEqual(erste);
  expect(geladen()).toEqual([[-1350], []]);
});

it("lädt für eine spätere Seite nach, was über deren Posten noch fehlt", async () => {
  const verteilung = vorschlagsverteilung(items, []);
  await verteilung([bus]);
  // Die Anzahlung ist über ihren Betrag schon geladen; ihr zweiter Posten gehört genau zum Umsatz „hotel“
  expect((await verteilung([anzahlung])).get("anzahlung")).toEqual([]);
  expect(geladen()).toEqual([[-1350], [-5000]]);
});
