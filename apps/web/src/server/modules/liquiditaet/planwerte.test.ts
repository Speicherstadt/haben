import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { PlanEingabe } from "../auswertungen/index.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import type { DauerbelegInput } from "../belege/dauerbelege.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";
import { ACTOR, dkbCsv, firma, kunde, type Firma } from "./test-liquiditaet.ts";

const HEUTE = "2026-11-20";
vi.mock("../../today.ts", () => ({ today: () => "2026-11-20" }));

/*
 * Rest des Plans in der Liquiditätsvorschau (#3933) gegen Postgres: Was offene Rechnungen, Belege, Dauerbelege und Zahlungen des
 * laufenden Monats schon bringen, geht vom Plan ab; Umsatz- und Vorsteuer folgen aus den Sätzen; gebucht wird nichts. Alle Daten
 * sind erfunden.
 */
describe.skipIf(!testDatabaseUrl)("Liquiditätsvorschau: Planwerte (Postgres, #3933)", () => {
  let sql: postgres.Sql;
  let auswertungen: typeof import("../auswertungen/index.ts");
  let bank: typeof import("../bank/index.ts");
  let dauer: typeof import("../belege/dauerbelege.ts");
  let documents: typeof import("../belege/documents.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let ust: typeof import("../umsatzsteuer/index.ts");
  let vorschau: typeof import("./vorschau.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    auswertungen = await import("../auswertungen/index.ts");
    bank = await import("../bank/index.ts");
    dauer = await import("../belege/dauerbelege.ts");
    documents = await import("../belege/documents.ts");
    invoices = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    ust = await import("../umsatzsteuer/index.ts");
    vorschau = await import("./vorschau.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate business_plan_values, business_plans`;
  });

  const anlegen = async (f: Firma) => {
    await firma(sql, f);
    await sql`insert into vat_frequencies (year, from_month, frequency) values (2026, 1, 'monatlich'), (2027, 1, 'monatlich')`;
  };

  async function rechnung(contactId: string, net: number, issueDate: string) {
    const draft = await invoices.createDraft(ACTOR, {
      ...{ contactId, issueDate, serviceFrom: null, serviceTo: null, paymentTermDays: 14, format: "zugferd", note: "" },
      lines: [{ description: "Beratung", quantity: 1000, unit: "Std." as const, unitPrice: net, taxRate: 1900 as const }],
    });
    return invoices.finalizeInvoice(ACTOR, draft.id, kleinunternehmerStand);
  }

  const pdf = (name: string) => ({ bytes: new TextEncoder().encode(`%PDF-1.4\n% ${name}\n%%EOF\n`), filename: `${name}.pdf` });

  /** Beleg über Werbung, zu überweisen am 30.11. */
  async function werbung(net: number) {
    const { id } = await documents.uploadDocument(ACTOR, pdf(`Anzeige ${net}`));
    await documents.updateDocument(
      ACTOR,
      id,
      mitKontierung({
        ...{ supplierName: "Anzeigenblatt", supplierUstId: "", supplierContactId: null, invoiceNumber: "A-1", documentDate: "2026-11-16" },
        ...{ dueDate: "2026-11-30", category: "werbung", payment: "bank", note: "", privateShare: 0, reverseCharge: null },
        amounts: [{ taxRate: 1900, net, tax: Math.round(net * 0.19) }],
      }),
    );
    await documents.bookDocument(ACTOR, id);
  }

  const miete = () =>
    dauer.createDauerbeleg(
      ACTOR,
      {
        ...{ name: "Büromiete", supplierName: "Hafen Immobilien", payment: "bank", taxShown: true, recurrence: "P1M", nextDate: "2026-12-03", endDate: null },
        amounts: [{ taxRate: 1900, net: 80_000, tax: 15_200, category: "miete" }],
      } as DauerbelegInput,
      pdf("Mietvertrag"),
    );

  /** 1.000 € netto am 10.11. bezahlt, 2.000 € netto fällig am 30.11.; Werbung 100 € netto offen; Miete 800 € netto ab Dezember */
  async function bestand() {
    const contactId = await kunde(contacts);
    const bezahlt = await rechnung(contactId, 100_000, "2026-11-02");
    await rechnung(contactId, 200_000, "2026-11-16");
    await bank.importStatement(ACTOR, dkbCsv([["10.11.26", "Nordwerk", "Rechnung", "1.190,00"]]), null);
    const [tx] = await sql<{ id: string }[]>`select id from bank_transactions`;
    await bank.allocate(ACTOR, { kind: "invoice", transactionId: tx!.id, invoiceId: bezahlt.id, amount: 119_000 });
    await werbung(10_000);
    await miete();
  }

  type Zeile = PlanEingabe["zeilen"][number];
  const zeile = (kostenart: Zeile["kostenart"], betrag: number, over: Partial<Zeile> = {}): Zeile => ({
    ...{ kostenart, herkunft: "vorjahr", herkunftId: null, bezeichnung: "", basis: Array<number>(12).fill(betrag) },
    ...{ betraege: Array<number>(12).fill(betrag), ausgenommen: null },
    ...over,
  });
  const plan = (zeilen: Zeile[], jahr = 2026) =>
    auswertungen.planAnlegen(ACTOR, jahr, {
      ...{ basis: { von: "2025-01-01", bis: "2025-12-31" }, verteilung: "gleichmaessig", regler: 0, reglerJeKostenart: {}, zeilen },
    });
  const PLAN = [
    zeile("erloese", 500_000),
    zeile("werbeReise", 40_000),
    zeile("raum", 10_000),
    zeile("raum", 80_000, { herkunft: "dauerbeleg", herkunftId: "39330000-0000-4000-8000-000000000001", basis: null }),
  ];

  type Optionen = Parameters<typeof vorschau.liquiditaetsvorschau>[2];
  const alle = async (optionen?: Optionen) => (await vorschau.liquiditaetsvorschau(HEUTE, "13w", optionen)).vorschau.zeitraeume.flatMap((z) => z.posten);
  const istPlan = (art: string) => art === "planeinnahme" || art === "planausgabe";
  const rest = async (optionen?: Optionen) =>
    (await alle(optionen)).filter((p) => istPlan(p.quelle.art)).map((p) => [p.datum, p.quelle.id, p.richtung, p.betrag, p.sicherheit]);

  const firmen: Firma[] = [
    { kontenrahmen: "SKR03", versteuerung: "ist" },
    { kontenrahmen: "SKR04", versteuerung: "soll" },
    { kontenrahmen: "SKR04", versteuerung: "ist" },
    { kontenrahmen: "SKR03", versteuerung: "soll", rechtsform: "gmbh" },
  ];
  it.each(firmen)(
    "$kontenrahmen, $versteuerung, $rechtsform: nur der Rest, mit Umsatz- und Vorsteuer, ohne Buchung",
    async (f) => {
      await anlegen(f);
      await bestand();
      const journal = () => sql`select e.id, l.account, l.debit, l.credit from journal_entries e join journal_lines l on l.entry_id = e.id order by l.id`;
      const voranmeldung = () => ust.computedValues({ year: 2026, month: 11 });
      const vorher = { posten: await alle(), journal: [...(await journal())], voranmeldung: await voranmeldung() };

      await plan(PLAN);
      expect(await rest()).toEqual([
        // 5.000 € geplant, 1.000 € bezahlt, 2.000 € offen; Werbung 400 € geplant, 100 € offen
        ["2026-11-30", "2026-erloese", "ein", 238_000, "geschaetzt"],
        ["2026-11-30", "2026-raum", "aus", 10_000, "geschaetzt"],
        ["2026-11-30", "2026-werbeReise", "aus", 35_700, "geschaetzt"],
        ["2026-12-31", "2026-erloese", "ein", 595_000, "geschaetzt"],
        // Die Miete von 800 € bringt der Dauerbeleg selbst
        ["2026-12-31", "2026-raum", "aus", 10_000, "geschaetzt"],
        ["2026-12-31", "2026-werbeReise", "aus", 47_600, "geschaetzt"],
      ]);

      const nachher = await alle();
      const steuer = (posten: typeof nachher) =>
        posten.filter((p) => p.quelle.art === "umsatzsteuer").map((p) => [p.quelle.id, p.richtung === "aus" ? p.betrag : -p.betrag]);
      const mehr = new Map(steuer(nachher) as [string, number][]);
      const bisher = new Map(steuer(vorher.posten) as [string, number][]);
      expect(["2026-11", "2026-12"].map((z) => (mehr.get(z) ?? 0) - (bisher.get(z) ?? 0))).toEqual([38_000 - 5_700, 95_000 - 7_600]);

      // Alles andere bleibt, wie es war
      const ohneSteuerUndPlan = (posten: typeof nachher) => posten.filter((p) => !istPlan(p.quelle.art) && p.quelle.art !== "umsatzsteuer");
      expect(ohneSteuerUndPlan(nachher)).toEqual(ohneSteuerUndPlan(vorher.posten));
      expect([...(await journal())]).toEqual(vorher.journal);
      expect(await voranmeldung()).toEqual(vorher.voranmeldung);
    },
    60_000,
  );

  it("rechnet mit dem gewählten Satz, bei Kleinunternehmern ohne Steuer", async () => {
    await anlegen({ kontenrahmen: "SKR03", versteuerung: "ist" });
    await plan([zeile("erloese", 100_000, { steuersatz: 700 }), zeile("raum", 10_000, { steuersatz: 1900 })]);
    const november = async () => (await rest()).filter(([datum]) => datum === "2026-11-30").map(([, id, , betrag]) => [id, betrag]);
    expect(await november()).toEqual([
      ["2026-erloese", 107_000],
      ["2026-raum", 11_900],
    ]);
    await sql`update company set kleinunternehmer = true`;
    // Ohne Verlauf gilt der Stand der Firmendaten für jeden Tag, nicht erst ab dem echten heute
    await leeren(sql)`truncate kleinunternehmer_changes`;
    expect(await november()).toEqual([
      ["2026-erloese", 100_000],
      ["2026-raum", 10_000],
    ]);
  }, 30_000);

  it("die Schalter der Seite ändern am Rest nichts: Weggelassenes füllt der Plan nicht auf", async () => {
    await anlegen({ kontenrahmen: "SKR03", versteuerung: "ist" });
    const contactId = await kunde(contacts);
    // Seit dem 16.11. überfällig
    await rechnung(contactId, 200_000, "2026-11-02");
    await plan([zeile("erloese", 500_000)]);
    const erwartet = [
      ["2026-11-30", "2026-erloese", "ein", 357_000, "geschaetzt"],
      ["2026-12-31", "2026-erloese", "ein", 595_000, "geschaetzt"],
    ];
    expect(await rest()).toEqual(erwartet);
    expect(await rest({ ueberfaellige: false })).toEqual(erwartet);
    expect(await rest({ skonto: true })).toEqual(erwartet);
  }, 30_000);

  it("reicht über den Jahreswechsel und lässt einen Plan mit alten Monaten mit einem Hinweis weg", async () => {
    await anlegen({ kontenrahmen: "SKR03", versteuerung: "ist" });
    await plan([zeile("versicherungen", 10_000)]);
    await plan([zeile("versicherungen", 20_000)], 2027);
    // Der Horizont endet am 18.02.2027, vor dem letzten Werktag im Februar
    expect((await rest()).map(([datum, id, , betrag]) => [datum, id, betrag])).toEqual([
      ["2026-11-30", "2026-versicherungen", 10_000],
      ["2026-12-31", "2026-versicherungen", 10_000],
      ["2027-01-29", "2027-versicherungen", 20_000],
    ]);
    await sql`update company set wirtschaftsjahr_beginn = 7`;
    const bericht = await vorschau.liquiditaetsvorschau(HEUTE, "13w");
    expect(bericht.vorschau.zeitraeume.flatMap((z) => z.posten)).toEqual([]);
    expect(bericht.hinweise.filter((h) => h.startsWith("Der Plan"))).toHaveLength(2);
  }, 30_000);
});
