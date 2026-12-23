import { describe, expect, it } from "vitest";
import { suggestMatches, verteileVorschlaege, type MatchTransaction, type OpenItem } from "./matching.ts";

/*
 * Gleich hohe offene Posten (#3739): Bei Gleichstand gewinnt der Beleg mit dem näheren Datum, und ein Posten, den ein
 * Umsatz genau trifft, steht bei keinem zweiten Umsatz als Vorschlag. Namen und Beträge erfunden.
 */
const beleg = (id: string, date: string, over: Partial<OpenItem> = {}): OpenItem => ({
  type: "document",
  id,
  number: id,
  date,
  dueDate: null,
  open: -1350,
  partyName: "Flughafenbus Musterstadt GmbH",
  partyIbans: [],
  ...over,
});
const rechnung = (id: string, date: string, over: Partial<OpenItem> = {}): OpenItem => beleg(id, date, { type: "invoice", open: 11_900, ...over });
const umsatz = (id: string, bookingDate: string, over: Partial<MatchTransaction> = {}) => ({
  id,
  bookingDate,
  amount: -1350,
  counterpartyName: "Kartenzahlung Flughafenbus Musterstadt",
  purpose: "Kartenzahlung",
  ...over,
});
const eingang = (id: string, bookingDate: string, purpose = "Danke") => umsatz(id, bookingDate, { amount: 11_900, purpose });

const beste = (bookingDate: string, items: OpenItem[], over: Partial<MatchTransaction> = {}) =>
  suggestMatches(umsatz("u", bookingDate, over), items).map((v) => v.item.id);
const verteile = (umsaetze: ReturnType<typeof umsatz>[], items: OpenItem[]) =>
  verteileVorschlaege(umsaetze.map((tx) => ({ tx, vorschlaege: suggestMatches(tx, items, items.length) })));
const verteilt = (umsaetze: ReturnType<typeof umsatz>[], items: OpenItem[]) =>
  Object.fromEntries([...verteile(umsaetze, items)].map(([id, vorschlaege]) => [id, vorschlaege[0]?.item.id ?? null]));

describe("Gleichstand bei Belegen (#3739)", () => {
  it("der nähere Beleg gewinnt, auch wenn er der jüngere ist", () => {
    expect(beste("2026-12-04", [beleg("F-1001", "2026-12-01"), beleg("F-1002", "2026-12-03")])).toEqual(["F-1002", "F-1001"]);
  });

  it("bei gleichem Abstand gewinnt der Beleg, der nicht nach der Zahlung datiert", () => {
    expect(beste("2026-12-02", [beleg("danach", "2026-12-03"), beleg("davor", "2026-12-01")])).toEqual(["davor", "danach"]);
  });

  it("die Fälligkeit zählt wie das Belegdatum", () => {
    const faellig = beleg("faellig", "2026-11-18", { dueDate: "2026-12-02" });
    expect(beste("2026-12-02", [beleg("frisch", "2026-12-01"), faellig])).toEqual(["faellig", "frisch"]);
  });

  it("danach gewinnt der ältere", () => {
    const [a, b] = [beleg("alt", "2026-11-18", { dueDate: "2026-12-02" }), beleg("neu", "2026-12-02")];
    expect(beste("2026-12-02", [b, a])).toEqual(["alt", "neu"]);
  });

  it("mehr Punkte schlagen das nähere Datum", () => {
    const items = [beleg("fern", "2026-11-30", { number: "FB-77123" }), beleg("nah", "2026-12-02")];
    expect(beste("2026-12-02", items, { purpose: "FB-77123" })).toEqual(["fern", "nah"]);
  });

  it("bei Ausgangsrechnungen gewinnt weiter die ältere", () => {
    expect(suggestMatches(eingang("u", "2026-12-04"), [rechnung("R-2", "2026-12-03"), rechnung("R-1", "2026-11-20")]).map((v) => v.item.id)).toEqual([
      "R-1",
      "R-2",
    ]);
  });
});

describe("jeder Posten nur einmal (#3739)", () => {
  const zwei = [beleg("F-1001", "2026-12-01"), beleg("F-1002", "2026-12-03")];

  it("zwei gleich hohe Umsätze bekommen jeder den Beleg mit dem näheren Datum, in jeder Reihenfolge", () => {
    const [a, b] = [umsatz("a", "2026-12-02"), umsatz("b", "2026-12-04")];
    for (const umsaetze of [
      [a, b],
      [b, a],
    ])
      expect(verteilt(umsaetze, zwei)).toEqual({ a: "F-1001", b: "F-1002" });
  });

  it("gibt es nur einen Beleg, bekommt ihn nur der nähere Umsatz", () => {
    expect(verteilt([umsatz("a", "2026-12-02"), umsatz("b", "2026-12-05")], [zwei[0]!])).toEqual({ a: "F-1001", b: null });
  });

  it("bei gleichem Abstand bekommt ihn der ältere Umsatz", () => {
    expect(verteilt([umsatz("b", "2026-12-03"), umsatz("a", "2026-12-03")], [zwei[1]!])).toEqual({ a: "F-1002", b: null });
  });

  it("der bessere Treffer geht vor dem näheren Datum", () => {
    const fremd = umsatz("fremd", "2026-12-01", { counterpartyName: "Kiosk am Markt" });
    expect(verteilt([fremd, umsatz("b", "2026-12-04")], [zwei[0]!])).toEqual({ fremd: null, b: "F-1001" });
  });

  it("wer die Nummer nennt, behält seinen Vorschlag und geht vor", () => {
    const items = [beleg("F-1001", "2026-12-01", { number: "FB-77123" }), beleg("F-1002", "2026-12-03")];
    const nennt = umsatz("nennt", "2026-12-20", { purpose: "FB-77123", counterpartyName: "Unbekannt" });
    expect(verteilt([umsatz("a", "2026-12-01"), nennt], items)).toEqual({ a: "F-1002", nennt: "F-1001" });
  });

  it("zwei Umsätze, die dieselbe Nummer nennen, behalten beide ihren Vorschlag", () => {
    const items = [rechnung("R-1", "2026-11-20", { number: "2026-031" })];
    expect(verteilt([eingang("a", "2026-12-01", "RE 2026-031"), eingang("b", "2026-12-02", "RE 2026-031")], items)).toEqual({ a: "R-1", b: "R-1" });
  });

  it("zwei gleich hohe Eingänge bekommen die Rechnungen nach Alter", () => {
    const items = [rechnung("R-2", "2026-12-01"), rechnung("R-1", "2026-11-20")];
    expect(verteilt([eingang("b", "2026-12-04"), eingang("a", "2026-12-02")], items)).toEqual({ a: "R-1", b: "R-2" });
  });

  it("Teilzahlungen belegen den Posten nicht und behalten ihn", () => {
    const iban = "DE02100100100006820101";
    const items = [beleg("gross", "2026-12-01", { open: -10_000, partyIbans: [iban] })];
    const teil = (id: string, tag: string) => umsatz(id, tag, { amount: -4000, counterpartyIban: iban });
    expect(verteilt([teil("a", "2026-12-02"), teil("b", "2026-12-03")], items)).toEqual({ a: "gross", b: "gross" });
  });

  it("die übrigen Treffer bleiben, nur vergebene Posten fehlen", () => {
    const drei = [...zwei, beleg("F-1003", "2026-12-20")];
    const vorschlaege = verteile([umsatz("a", "2026-12-02"), umsatz("b", "2026-12-04")], drei);
    expect(vorschlaege.get("a")!.map((v) => v.item.id)).toEqual(["F-1001", "F-1003"]);
  });

  it("Beleg und Rechnung mit derselben Kennung sind zwei Posten", () => {
    const items = [beleg("x", "2026-12-01"), rechnung("x", "2026-12-01", { open: -1350 })];
    const ids = [...verteile([umsatz("a", "2026-12-02"), umsatz("b", "2026-12-04")], items).values()].map((v) => v[0]?.item.type);
    expect(new Set(ids)).toEqual(new Set(["document", "invoice"]));
  });
});
