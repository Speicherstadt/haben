import { describe, expect, it } from "vitest";
import { form43, form43Anteile } from "./bwa.ts";
import { documentSplitPosting } from "./document-split.ts";
import { documentPosting } from "./document-posting.ts";
import { computeEuer, type EuerPayment } from "./euer.ts";
import type { InvoiceTotals } from "./invoice.ts";
import { euerAusZeilen } from "./journal-euer.ts";
import { ACCOUNTS, EXPENSE_CATEGORIES, type Kontenrahmen } from "./posting.ts";
import { saetzeOhneVorsteuerabzug, vorsteuerabzugProblem } from "./vorsteuerabzug.ts";

/*
 * Geschenke über der Freigrenze von 50 € je Empfänger und Jahr (#2474): Betriebsausgabe, die den Gewinn nicht mindert
 * (§ 4 Abs. 5 Satz 1 Nr. 1 EStG), ohne Vorsteuer (§ 15 Abs. 1a UStG), brutto in Zeile 62 „nicht abziehbar“ der Anlage EÜR
 * (Anleitung zur Anlage EÜR 2025, Zeile 57: „mit dem Bruttobetrag in den jeweiligen Betriebsausgabenpositionen“).
 */

const KATEGORIE = "geschenkeNichtAbziehbar" as const;
const DATUM = "2026-05-04";

function totals(...rows: { rate: number; base: number; vorsteuerAnteil?: number }[]): InvoiceTotals {
  const taxes = rows.map((r) => ({ ...r, tax: Math.round((r.base * r.rate) / 10_000) }));
  const net = taxes.reduce((s, r) => s + r.base, 0);
  const tax = taxes.reduce((s, r) => s + r.tax, 0);
  return { net, tax, gross: net + tax, taxes };
}

describe("Kategorie ohne Vorsteuerabzug", () => {
  it("nennt die Sätze, deren Positionen nicht abziehbare Geschenke sind", () => {
    const positionen = [
      { category: KATEGORIE, taxRate: 1900 },
      { category: "buero", taxRate: 700 },
      { category: null, taxRate: 0 },
    ];
    expect([...saetzeOhneVorsteuerabzug(positionen)]).toEqual([1900]);
    expect(saetzeOhneVorsteuerabzug([{ category: "geschenke", taxRate: 1900 }]).size).toBe(0);
    // Zu 0 % gibt es keine Vorsteuer, die eine andere Position verlieren könnte (Review #2837)
    expect(saetzeOhneVorsteuerabzug([{ category: KATEGORIE, taxRate: 0 }]).size).toBe(0);
    expect(
      vorsteuerabzugProblem(
        [
          { category: KATEGORIE, taxRate: 0 },
          { category: "porto", taxRate: 0 },
        ],
        null,
      ),
    ).toBeNull();
  });

  it("lässt neben einem Geschenk denselben Satz nur für Entnahmen zu, andere Sätze frei", () => {
    expect(vorsteuerabzugProblem([{ category: KATEGORIE, taxRate: 1900 }], null)).toBeNull();
    expect(
      vorsteuerabzugProblem(
        [
          { category: KATEGORIE, taxRate: 1900 },
          { category: "privatentnahme", taxRate: 1900 },
          { category: "buero", taxRate: 700 },
        ],
        null,
      ),
    ).toBeNull();
    expect(
      vorsteuerabzugProblem(
        [
          { category: KATEGORIE, taxRate: 1900 },
          { category: "buero", taxRate: 1900 },
        ],
        null,
      ),
    ).toMatch(/eigenen Beleg/);
    expect(vorsteuerabzugProblem([{ category: "buero", taxRate: 1900 }], "eu")).toBeNull();
  });

  it.each(["eu", "drittland", "ig_erwerb"])("lehnt selbst geschuldete Steuer ab (%s)", (rc) => {
    expect(vorsteuerabzugProblem([{ category: KATEGORIE, taxRate: 1900 }], rc)).toMatch(/§ 13b/);
  });
});

describe.each(["SKR03", "SKR04"] as const)("Nicht abziehbare Geschenke (%s)", (kr: Kontenrahmen) => {
  const konto = kr === "SKR03" ? "4635" : "6620";
  // Beim Buchen ist der Anteil des Satzes 0 (wirksameVorsteuer), auch wenn die Firma voll abzieht
  const t = totals({ rate: 1900, base: 10_000, vorsteuerAnteil: 0 });

  it("bucht brutto auf das Konto der Kategorie, ohne Vorsteuer", () => {
    expect(EXPENSE_CATEGORIES[KATEGORIE][kr]).toBe(konto);
    const lines = documentPosting(t, KATEGORIE, kr, "einzelunternehmen", "bank");
    expect(lines.filter((l) => l.debit !== 0)).toEqual([expect.objectContaining({ account: konto, debit: 11_900, taxCode: "keineVSt" })]);
    expect(lines.some((l) => Object.values(ACCOUNTS[kr].vorsteuer).includes(l.account as never))).toBe(false);
  });

  it.each(["einzelunternehmen", "gmbh"] as const)("EÜR (%s): nur nachrichtlich, keine Ausgabe, keine Vorsteuer, keine Entnahme", (rechtsform) => {
    const zahlung: EuerPayment = { kind: "document", date: DATUM, paid: t.gross, totals: t, category: KATEGORIE };
    const euer = computeEuer(2026, [zahlung]);
    expect(euer.geschenkeNichtAbziehbar).toBe(11_900);
    expect(euer.totalAusgaben).toBe(0);
    expect(euer.gewinn).toBe(0);
    expect(euer.ausgaben.find((l) => l.key === `ausgabe:${KATEGORIE}`)).toBeUndefined();
    // Aus dem Journal dasselbe, ohne Entnahme
    const journal = euerAusZeilen(kr, documentPosting(t, KATEGORIE, kr, rechtsform, "bank"));
    expect(journal).toEqual({ zeilen: {}, bewirtungNichtAbziehbar: 0, geschenkeNichtAbziehbar: 11_900, gewerbesteuerNichtAbziehbar: 0 });
    expect(journal.zeilen).not.toHaveProperty("entnahmen");
  });

  it("Gewinn wie bisher mit Privatanteil 100 %", () => {
    const bisher = totals({ rate: 1900, base: 10_000 });
    const privat = computeEuer(2026, [{ kind: "document", date: DATUM, paid: bisher.gross, totals: bisher, category: "geschenke", privateShare: 100 }]);
    const neu = computeEuer(2026, [{ kind: "document", date: DATUM, paid: t.gross, totals: t, category: KATEGORIE }]);
    expect(neu.gewinn).toBe(privat.gewinn);
  });

  it("Teilzahlung: anteilig brutto, die Summe der Teile ist der ganze Betrag", () => {
    const zahlungen: EuerPayment[] = [
      { kind: "document", date: "2026-05-04", paid: 5_000, totals: t, category: KATEGORIE },
      { kind: "document", date: "2026-06-04", paid: 6_900, totals: t, category: KATEGORIE, paidBefore: 5_000 },
    ];
    expect(computeEuer(2026, zahlungen.slice(0, 1)).geschenkeNichtAbziehbar).toBe(5_000);
    expect(computeEuer(2026, zahlungen).geschenkeNichtAbziehbar).toBe(11_900);
  });

  it("Position neben einer abziehbaren mit anderem Satz: das Geschenk brutto, die andere mit Vorsteuer", () => {
    const gemischt = totals({ rate: 1900, base: 10_000, vorsteuerAnteil: 0 }, { rate: 700, base: 2_000 });
    const splits = [
      { category: KATEGORIE, taxRate: 1900, net: 10_000, tax: 1_900 },
      { category: "literatur" as const, taxRate: 700, net: 2_000, tax: 140 },
    ];
    const lines = documentSplitPosting(gemischt, splits, kr, "einzelunternehmen", "bank");
    expect(lines.filter((l) => l.account === konto)).toEqual([expect.objectContaining({ debit: 11_900, taxCode: "keineVSt" })]);
    const journal = euerAusZeilen(kr, lines);
    expect(journal.geschenkeNichtAbziehbar).toBe(11_900);
    expect(journal.zeilen).toEqual({ "ausgabe:literatur": 2_000, vorsteuer: 140 });
    const euer = computeEuer(2026, [{ kind: "document", date: DATUM, paid: gemischt.gross, totals: gemischt, category: "sonstiges", splits }]);
    expect(euer.geschenkeNichtAbziehbar).toBe(11_900);
    expect(euer.totalAusgaben).toBe(2_140);
  });

  it("BWA: bei Werbe- und Reisekosten und gleich hoch in der Überleitung, Ergebnis wie die EÜR", () => {
    const quelle = { buchungId: "b", sourceType: "document", sourceId: "d", rechnungId: null, belegId: "d", konto: null, buchungsdatum: DATUM };
    const journal = euerAusZeilen(kr, documentPosting(t, KATEGORIE, kr, "einzelunternehmen", "bank"));
    const w = form43(form43Anteile({ datum: DATUM, kontenrahmen: kr, quelle, ...journal }), { von: "2026-01-01", bis: "2026-12-31" });
    expect(w.werbeReise).toBe(11_900);
    expect(w.nichtAbziehbar).toBe(11_900);
    expect(w.gewinnEuer).toBe(0);
  });
});
