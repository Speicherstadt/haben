import { JOURNAL_KENNZAHLEN, leereJournalKennzahlen } from "@haben/core";
import { euerUstZeilen } from "@haben/elster";
import { describe, expect, it } from "vitest";
import { belegteZeilen, ZEILEN, zahlungsSpalten } from "./-auswertungen-betriebe-ust-zeilen.ts";

describe("Kennzahlen je Betrieb (#484)", () => {
  it("zeigt jede Kennzahl des Journals in einer Zeile, auch Kz 87", () => {
    const gezeigt = new Set(ZEILEN.flatMap((z) => [z.bemessung, z.steuer]));
    expect(JOURNAL_KENNZAHLEN.filter((f) => !gezeigt.has(f))).toEqual([]);
  });

  it("nennt Kz 87 nur, wenn die Gruppe Umsätze zu 0 % nach § 12 Abs. 3 UStG hat", () => {
    expect(belegteZeilen(leereJournalKennzahlen())).toEqual([]);
    expect(belegteZeilen({ ...leereJournalKennzahlen(), kz87: 10_000 }).map((z) => z.kz)).toEqual(["87"]);
  });
});

describe("Zahlungen ans Finanzamt je Betrieb, Jahresansicht (#484)", () => {
  it("nennt die Zeilen der Anlage EÜR des Vordrucks: Zeile 58 im Jahr 2025, Zeile 59 ab 2026", () => {
    expect(zahlungsSpalten(euerUstZeilen(2025))).toEqual({ gezahlt: "An das Finanzamt gezahlt (Zeile 58)", erstattet: "Erstattet (Zeile 18)" });
    expect(zahlungsSpalten(euerUstZeilen(2026))).toEqual({ gezahlt: "An das Finanzamt gezahlt (Zeile 59)", erstattet: "Erstattet (Zeile 18)" });
  });
});
