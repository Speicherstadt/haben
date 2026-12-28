import { ACCOUNTS, csvDecimal } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dkbCsv } from "../bank/test-kontoauszug.ts";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { actor, betriebDerKennung, cent, firma, jahresarchiv, kontakt, kostenstellenAbschnitt, zeilen, type Archiv } from "./test-export-betriebe.ts";
import type { DraftInput } from "../rechnungen/draft-schema.ts";

/*
 * Journalzeilen, die nicht der KOST1 folgen (#3924): Anlagen, Steuern, Zahlungen, Entnahmen und Einlagen. Der Test ordnet sie nur mit den Dateien
 * des Archivs und der Regel aus dem Liesmich zu und vergleicht mit der EÜR je Betrieb (euer-betriebe.ts in @haben/core).
 */

const YEAR = 2025;

describe.skipIf(!testDatabaseUrl)("Betriebe im Jahresarchiv: Zeilen, die nicht der KOST1 folgen (Postgres, #3924)", () => {
  let sql: postgres.Sql;
  let files: Archiv;
  let photovoltaik: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    const betrieb = await firma(sql, "SKR03", "ist");
    photovoltaik = betrieb.photovoltaik;
    const { kost1Id } = betrieb;
    const { bookDepreciation, createAsset } = await import("../buchhaltung/index.ts");
    const uebernommen = { method: "linear", openingDate: "2025-01-01", note: "", kost1Id } as const;
    await createAsset(actor, {
      ...uebernommen,
      name: "Elektroauto",
      kind: "kfz",
      acquisitionDate: "2024-01-10",
      cost: 3_600_000,
      usefulLifeMonths: 72,
      openingBookValue: 3_000_000,
      disposalDate: null,
      privateUse: { listPrice: 5_890_000, drive: "elektro", rate: 25, vat: true },
    });
    // Voll abgeschrieben und Jahre später entnommen: Der Plan hat für das Jahr keine Zeile mehr, das Journal aber Buchungen
    await createAsset(actor, {
      ...uebernommen,
      name: "Kamera",
      kind: "sonstiges",
      acquisitionDate: "2018-01-10",
      openingDate: "2022-01-01",
      cost: 240_000,
      usefulLifeMonths: 48,
      openingBookValue: 0,
      disposalDate: "2025-06-30",
      disposalWithdrawal: { value: 50_000, inputVat: true },
    });
    await bookDepreciation(actor, YEAR, "2026-10-02");

    const bank = await import("../bank/index.ts");
    const umsatz = async (tag: string, betrag: number, zweck: string, iban?: string) => {
      await bank.importStatement(actor, dkbCsv([[tag, "Partner", zweck, csvDecimal(betrag)]], iban), null);
      return (await sql<{ id: string }[]>`select id from bank_transactions where purpose = ${zweck}`)[0]!.id;
    };
    const steuer = async (tag: string, betrag: number, art: "gewst" | "ust", posten: "steuer" | "saeumnis", iban?: string) => {
      const transactionId = await umsatz(tag, betrag, `${art} ${posten} ${betrag}`, iban);
      await bank.allocate(actor, { kind: "steuer", transactionId, amount: betrag, steuer: { art, jahr: 2024, posten } });
    };
    await steuer("10.11.25", -30_000, "gewst", "steuer");
    await steuer("20.12.25", -19_000, "ust", "steuer");
    await steuer("21.12.25", -1_000, "ust", "saeumnis");
    // Gewerbesteuer vom privaten Konto: eine Einlage, deren einzige übrige Zeile keine KOST1 trägt
    await sql`insert into bank_accounts (name, iban, purpose) values ('Privatkonto', 'DE44500105175407324931', 'privat')`;
    await steuer("12.11.25", -50_000, "gewst", "steuer", "DE44500105175407324931");

    const kunde = await kontakt();
    const { createDraft, finalizeInvoice } = await import("../rechnungen/index.ts");
    const entwurf = await createDraft(actor, {
      contactId: kunde.id,
      issueDate: "2025-12-05",
      serviceFrom: "2025-12-05",
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Leistung", quantity: 1000, unit: "Psch.", unitPrice: 100_000, taxRate: 1900, kost1Id }],
    } as DraftInput);
    const rechnung = await finalizeInvoice(actor, entwurf.id, kleinunternehmerStand);
    const bezahlt = async (betrag: number, zweck: string, iban?: string) =>
      bank.allocate(actor, { kind: "invoice", transactionId: await umsatz("19.12.25", betrag, zweck, iban), invoiceId: rechnung.id, amount: betrag });
    await bezahlt(100_000, "Rechnung bezahlt");
    // Der Rest geht auf das private Konto: eine Entnahme in der Buchung einer Zahlung
    await bezahlt(19_000, "Rechnung privat bezahlt", "DE44500105175407324931");

    files = await jahresarchiv(YEAR);
  }, 180_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("Anlagen: die Quell-ID führt zur KOST1 im Anlagenverzeichnis, auch nach voller Abschreibung", () => {
    const verzeichnis = new Map(zeilen(files["anlagen/anlagenverzeichnis.csv"]).map((z) => [z.ID!, z]));
    expect([...verzeichnis.values()].map((z) => [z.Bezeichnung, z.KOST1])).toEqual([
      ["Kamera", "PV"],
      ["Elektroauto", "PV"],
    ]);
    // Hinten, damit ein Einlesen nach Spaltenposition weiter stimmt
    expect(Object.keys([...verzeichnis.values()][0]!).slice(-3)).toEqual(["ID", "KOST1", "Beleg-IDs nachträglicher Anschaffungskosten"]);
    const buchungen = zeilen(files["buchungen/journal.csv"]).filter((z) => z.Quelle === "Anlage");
    expect(new Set(buchungen.map((z) => verzeichnis.get(z["Quell-ID"]!)?.Bezeichnung))).toEqual(new Set(["Kamera", "Elektroauto"]));
    // Die Privatnutzung trägt keine KOST1; ohne das Verzeichnis stünde sie beim Betrieb für Buchungen ohne KOST1
    expect(buchungen.some((z) => z.KOST1 === "")).toBe(true);
    for (const z of buchungen) expect(betriebDerKennung(files, verzeichnis.get(z["Quell-ID"]!)!.KOST1!)).toBe("Photovoltaik");
  });

  it("Gewerbesteuer: firma.json nennt alle Betriebe mit Einkunftsart, also den einzigen Gewerbebetrieb", async () => {
    const { betriebe } = JSON.parse(new TextDecoder().decode(files["stammdaten/firma.json"])) as { betriebe: unknown };
    expect(betriebe).toEqual([
      { name: "Beratung", einkunftsart: "selbstaendig" },
      { name: "Photovoltaik", einkunftsart: "gewerbe" },
      { name: "Lehre", einkunftsart: "selbstaendig" },
    ]);
    const gewerbesteuer = zeilen(files["buchungen/journal.csv"]).filter((z) => z.Kontoname!.startsWith("Gewerbesteuer"));
    expect(gewerbesteuer.map((z) => [cent(z.Soll!), z.KOST1])).toEqual([
      [30_000, ""],
      [50_000, ""],
    ]);
    const { euerJeBetrieb } = await import("../auswertungen/index.ts");
    expect((await euerJeBetrieb(YEAR))!.je.get(photovoltaik)!.euer.gewerbesteuerNichtAbziehbar).toBe(80_000);
  });

  it("Zahlung einer Rechnung: über die Zuordnungs-ID zur Rechnung und deren KOST1, wie in der EÜR", async () => {
    const journal = zeilen(files["buchungen/journal.csv"]);
    const [zuordnung] = zeilen(files["bank/zuordnungen.csv"]).filter((z) => z["Rechnungs-ID"]);
    const zahlung = journal.filter((z) => z.Quelle === "Zahlung" && z["Quell-ID"] === zuordnung!["Zuordnungs-ID"]);
    // Bank und Forderung tragen keine KOST1
    expect(zahlung.filter((z) => z.KOST1 === "").length).toBeGreaterThanOrEqual(2);
    const erloese = journal.filter((z) => z.Quelle === "Rechnung" && z["Quell-ID"] === zuordnung!["Rechnungs-ID"] && z.Konto === ACCOUNTS.SKR03.erloese[1900]);
    expect(erloese.map((z) => betriebDerKennung(files, z.KOST1!))).toEqual(["Photovoltaik"]);
    const { euerJeBetrieb } = await import("../auswertungen/index.ts");
    const { einnahmen } = (await euerJeBetrieb(YEAR))!.je.get(photovoltaik)!.euer;
    expect(einnahmen.find((e) => e.key === "einnahmenSteuerpflichtig")?.amount).toBe(100_000);
  });

  it("Entnahmen und Einlagen: nach der Regel im Liesmich dieselben Summen je Betrieb wie in Haben", async () => {
    const { privatentnahmen, privateinlagen } = ACCOUNTS.SKR03;
    const journal = zeilen(files["buchungen/journal.csv"]);
    const anlagen = new Map(zeilen(files["anlagen/anlagenverzeichnis.csv"]).map((z) => [z.ID!, z.KOST1!]));
    const jeBetrieb: Record<string, { entnahmen: number; einlagen: number }> = {};
    for (const z of journal.filter((z) => z.Konto === privatentnahmen || z.Konto === privateinlagen)) {
      const uebrige = new Set(
        journal
          .filter((a) => a["Buchungs-ID"] === z["Buchungs-ID"] && a !== z && !/^(Umsatzsteuer|Forderungen)/.test(a.Kontoname!))
          .map((a) => betriebDerKennung(files, a.KOST1!)),
      );
      const betrieb =
        z.Quelle === "Anlage" ? betriebDerKennung(files, anlagen.get(z["Quell-ID"]!)!) : uebrige.size === 1 ? [...uebrige][0]! : betriebDerKennung(files, "");
      const summe = jeBetrieb[betrieb!] ?? { entnahmen: 0, einlagen: 0 };
      if (z.Konto === privatentnahmen) summe.entnahmen += cent(z.Soll!) - cent(z.Haben!);
      else summe.einlagen += cent(z.Haben!) - cent(z.Soll!);
      jeBetrieb[betrieb!] = summe;
    }
    const { betriebeZuordnung } = await import("../auswertungen/index.ts");
    const { privateMovementsJeBetrieb } = await import("../jahreserklaerung/entnahmen-einlagen.ts");
    const zuordnung = (await betriebeZuordnung())!;
    const namen = new Map(zuordnung.betriebe.map((b) => [b.id, b.name]));
    const haben = Object.fromEntries([...(await privateMovementsJeBetrieb(YEAR, zuordnung))].map(([id, summen]) => [namen.get(id), summen]));
    expect(jeBetrieb).toEqual(haben);
    expect(jeBetrieb.Beratung).toEqual({ entnahmen: 19_000, einlagen: 50_000 });
    expect(jeBetrieb.Photovoltaik!.entnahmen).toBeGreaterThan(0);
  });

  it("das Liesmich nennt jede Regel, die von der KOST1 abweicht", () => {
    const abschnitt = kostenstellenAbschnitt(files);
    for (const regel of [
      "Quelle „Anlage“",
      "KOST1 in anlagen/anlagenverzeichnis.csv",
      "Zahlungen auf Rechnungen und Belege",
      "Zuordnungs-ID in bank/zuordnungen.csv",
      "Für Entnahmen und Einlagen darin gilt der nächste Punkt",
      "Entnahmen und Einlagen ohne KOST1, außer bei Quelle „Anlage“: dem Betrieb, auf den die KOST1 der übrigen Zeilen ihrer Buchung zeigt",
      "Gewerbesteuer",
      "stammdaten/firma.json",
      "Gezahlte und erstattete Umsatzsteuer: nicht einem Betrieb; Haben teilt sie nach der Zahllast der Betriebe auf",
      "nach den Anteilen an der gezahlten Umsatzsteuer",
    ])
      expect(abschnitt).toContain(regel);
  });
});
