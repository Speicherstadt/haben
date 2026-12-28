import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { wechseltageSetzen } from "../../db/test-protokoll.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { today as heute } from "../../today.ts";
import type { DocumentInput } from "./beleg-schema.ts";
import { type KontierteEingabe, mitKontierung } from "./test-kontierung.ts";

/*
 * Belege, die erst nach einem Wechsel zwischen Regelbesteuerung und Kleinunternehmer gebucht werden: Den Vorsteuerabzug
 * entscheidet der Stand an dem Tag, an dem die Leistung ausgeführt wurde, nicht der Eingang der Rechnung und nicht der Tag
 * der Buchung (UStAE 15.1 Abs. 5 Satz 1, 2 und 6, Abs. 6 Satz 1). Erwartet von Hand: 100,00 € netto, 19,00 € Steuer.
 */
const JANUAR = { year: 2026, month: 1 };
const DEZEMBER = { year: 2025, month: 12 };

describe.skipIf(!testDatabaseUrl)("Vorsteuer nach einem Wechsel zum oder vom Kleinunternehmer (Postgres)", { timeout: 60_000 }, () => {
  let sql: postgres.Sql;
  let documents: typeof import("./documents.ts");
  let cancellation: typeof import("./cancellation.ts");
  let vorschau: typeof import("./buchungsvorschau.ts");
  let vat: typeof import("../umsatzsteuer/vat-figures.ts");
  let reports: typeof import("../auswertungen/reports.ts");
  let abgleich: typeof import("../auswertungen/abgleich.ts");
  let erklaerung: typeof import("../jahreserklaerung/ust-erklaerung.ts");
  let mcp: typeof import("../mcp/belege.ts");
  let api: typeof import("../api/documents.ts");
  let duplizieren: typeof import("./duplizieren.ts");
  let kostenstellen: typeof import("../kostenstellen/index.ts");
  const actor = "wechsel-test";
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./documents.ts");
    cancellation = await import("./cancellation.ts");
    vorschau = await import("./buchungsvorschau.ts");
    vat = await import("../umsatzsteuer/vat-figures.ts");
    reports = await import("../auswertungen/reports.ts");
    abgleich = await import("../auswertungen/abgleich.ts");
    erklaerung = await import("../jahreserklaerung/ust-erklaerung.ts");
    mcp = await import("../mcp/belege.ts");
    api = await import("../api/documents.ts");
    duplizieren = await import("./duplizieren.ts");
    kostenstellen = await import("../kostenstellen/index.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    await leeren(sql)`truncate document_cancellations, document_settlements, vat_returns, write_offs, allocations, bank_transactions, bank_imports,
      bank_accounts, cash_entries, asset_depreciations, assets, journal_lines, journal_entries, document_splits, document_amounts, documents,
      cost_centers, betriebe, year_closings, vat_frequencies, company, seals, audit_log, audit_chain cascade`;
  });

  async function firma(kontenrahmen: string, versteuerung: string, kleinunternehmer: boolean) {
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, versteuerung, kontenrahmen, kleinunternehmer,
        firmendaten_gespeichert_at)
      values (1, 'Testfirma', 'Testweg 1', '93047', 'Regensburg', 'test@example.com', '198/113/10010', 'DE123456789', 'BY', ${versteuerung},
        ${kontenrahmen}, ${kleinunternehmer}, now())`;
  }
  /** Bis 2025 regelbesteuert; der Haken für 2026 ist erst am 10. Januar gesetzt und gilt ab dem 1. (§ 19 Abs. 1 Satz 1 UStG) */
  async function kleinunternehmerSeit2026(kontenrahmen = "SKR03", versteuerung = "ist") {
    await firma(kontenrahmen, versteuerung, false);
    await kleinunternehmerAb2026();
  }
  async function kleinunternehmerAb2026() {
    await sql`update company set kleinunternehmer = true`;
    const [wechsel] = await sql<{ id: number }[]>`select id::int from kleinunternehmer_changes where kleinunternehmer order by id desc limit 1`;
    await wechseltageSetzen(sql, { [wechsel!.id]: "2026-01-10" });
  }
  /** Bis 2025 Kleinunternehmer, „Regelbesteuerung ab 01.01.2026“ */
  async function regelbesteuertSeit2026(kontenrahmen = "SKR03", versteuerung = "ist") {
    await firma(kontenrahmen, versteuerung, true);
    await sql`update company set kleinunternehmer = false, regelbesteuerung_ab = '2026-01-01'`;
  }

  const eingabe = (values: Partial<KontierteEingabe>): DocumentInput =>
    mitKontierung({
      supplierName: "Lieferant GmbH",
      supplierUstId: values.reverseCharge === "ig_erwerb" ? "ATU12345675" : "",
      invoiceNumber: `W-${++seq}`,
      documentDate: "2025-12-10",
      dueDate: null,
      category: "software",
      payment: "bank",
      note: "",
      vorsteuerAnteil: null,
      reverseCharge: null,
      amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }],
      asset: null,
      ...values,
    });

  /** Entwurf anlegen; die Vorschau „So wird gebucht“ nennt dieselben Konten und Beträge wie danach das Journal */
  async function entwurf(values: Partial<KontierteEingabe>) {
    const input = eingabe(values);
    const { id } = await documents.uploadDocument(actor, {
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, seq % 256, 7]),
      filename: `wechsel-${seq}.jpg`,
    });
    await documents.updateDocument(actor, id, input);
    return { id, input };
  }
  async function gebucht(values: Partial<KontierteEingabe>) {
    const { id, input } = await entwurf(values);
    const vorher = await vorschau.buchungsvorschau(id, input);
    if ("problem" in vorher) throw new Error(vorher.problem);
    await documents.bookDocument(actor, id);
    const zeilen = await sql`select l.account || ' ' || l.debit || ' ' || l.credit as zeile from journal_lines l join journal_entries e on e.id = l.entry_id
      where e.source_type = 'document' and e.source_id = ${id}`;
    const vorhergesagt = vorher.buchungen[0]!.zeilen.map((z) => `${z.account} ${z.debit} ${z.credit}`);
    expect(vorhergesagt.sort()).toEqual(zeilen.map((z) => z.zeile).sort());
    return id;
  }
  const anteil = async (id: string) => (await documents.getDocument(id))!.document.vorsteuerAnteil;

  /** Gezahlte Vorsteuer und Aufwand der EÜR; Journal und Belege stimmen in Voranmeldung und EÜR überein */
  async function ausgaben(year: number) {
    const euer = await reports.euerForYear(year);
    expect(abgleich.abweichungen((await abgleich.euerAbgleich(year)).zeilen)).toEqual([]);
    expect(abgleich.abweichungen((await abgleich.abgleichJahr(year, heute())).zeilen)).toEqual([]);
    const zeile = (key: string) => euer.ausgaben.find((l) => l.key === key)?.amount ?? 0;
    return { software: zeile("ausgabe:software"), vorsteuer: zeile("vorsteuer") };
  }

  describe.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const)("%s, %s", (kontenrahmen, versteuerung) => {
    it("Leistung vor dem Wechsel zum Kleinunternehmer: Vorsteuer in Voranmeldung, Erklärung und EÜR des Vorjahres", async () => {
      await kleinunternehmerSeit2026(kontenrahmen, versteuerung);
      const id = await gebucht({ payment: "privat" });
      expect(await anteil(id)).toBe(10_000);
      expect((await vat.computeVatFigures(DEZEMBER)).kz66).toBe(1_900);
      expect((await erklaerung.ustYear(2025)).figures.vorsteuer).toBe(1_900);
      expect(await ausgaben(2025)).toEqual({ software: 10_000, vorsteuer: 1_900 });
    });

    // Leistung und Rechnung liegen erst im Januar beide vor (UStAE 15.2 Abs. 2 Satz 6)
    it("Rechnung nach dem Wechsel zum Kleinunternehmer, Leistung davor: Vorsteuer im Monat der Rechnung", async () => {
      await kleinunternehmerSeit2026(kontenrahmen, versteuerung);
      await gebucht({ documentDate: "2026-01-15", serviceFrom: "2025-12-01", serviceTo: "2025-12-31", payment: "privat" });
      expect((await vat.computeVatFigures(DEZEMBER)).kz66).toBe(0);
      expect((await vat.computeVatFigures(JANUAR)).kz66).toBe(1_900);
      expect(await ausgaben(2026)).toEqual({ software: 10_000, vorsteuer: 1_900 });
    });

    it("§ 13b vor dem Wechsel zum Kleinunternehmer: geschuldete Steuer und Vorsteuer heben sich auf", async () => {
      await kleinunternehmerSeit2026(kontenrahmen, versteuerung);
      await gebucht({ reverseCharge: "eu" });
      const { kz46, kz47, kz67 } = await vat.computeVatFigures(DEZEMBER);
      expect({ kz46, kz47, kz67 }).toEqual({ kz46: 10_000, kz47: 1_900, kz67: 1_900 });
      expect((await erklaerung.ustYear(2025)).figures).toMatchObject({ kz46: 10_000, kz47: 1_900, kz67: 1_900 });
    });

    it("Innergemeinschaftlicher Erwerb vor dem Wechsel zum Kleinunternehmer: Erwerbsteuer und Vorsteuer", async () => {
      await kleinunternehmerSeit2026(kontenrahmen, versteuerung);
      await gebucht({ reverseCharge: "ig_erwerb" });
      const { kz89, kz61 } = await vat.computeVatFigures(DEZEMBER);
      expect({ kz89, kz61 }).toEqual({ kz89: 10_000, kz61: 1_900 });
    });

    it("Leistung nach dem Wechsel zum Kleinunternehmer: brutto, auch vor dem Tag des Speicherns", async () => {
      await kleinunternehmerSeit2026(kontenrahmen, versteuerung);
      const id = await gebucht({ documentDate: "2026-01-05", payment: "privat" });
      expect(await anteil(id)).toBe(0);
      expect((await vat.computeVatFigures(JANUAR)).kz66).toBe(0);
      expect(await ausgaben(2026)).toEqual({ software: 11_900, vorsteuer: 0 });
    });

    it("Leistung vor dem Wechsel zur Regelbesteuerung: brutto, auch mit Rechnung danach", async () => {
      await regelbesteuertSeit2026(kontenrahmen, versteuerung);
      const davor = await gebucht({ payment: "privat" });
      const danach = await gebucht({ documentDate: "2026-01-15", serviceFrom: "2025-12-20", payment: "privat" });
      expect([await anteil(davor), await anteil(danach)]).toEqual([0, 0]);
      expect([(await vat.computeVatFigures(DEZEMBER)).kz66, (await vat.computeVatFigures(JANUAR)).kz66]).toEqual([0, 0]);
      expect([await ausgaben(2025), await ausgaben(2026)]).toEqual([
        { software: 11_900, vorsteuer: 0 },
        { software: 11_900, vorsteuer: 0 },
      ]);
    });

    it("§ 13b vor dem Wechsel zur Regelbesteuerung: geschuldete Steuer ohne Vorsteuer", async () => {
      await regelbesteuertSeit2026(kontenrahmen, versteuerung);
      await gebucht({ reverseCharge: "eu" });
      const { kz47, kz67 } = await vat.computeVatFigures(DEZEMBER);
      expect({ kz47, kz67 }).toEqual({ kz47: 1_900, kz67: 0 });
    });
  });

  // Eine sonstige Leistung über einen Zeitraum ist mit seinem Ende ausgeführt (UStAE 13.1 Abs. 3), wie beim Umzug (#3124)
  it("Leistungszeitraum über den Wechsel: es zählt sein Ende", async () => {
    const zeitraum = { documentDate: "2026-01-20", serviceFrom: "2025-12-15", serviceTo: "2026-01-14", payment: "privat" } as const;
    await kleinunternehmerSeit2026();
    expect(await anteil(await gebucht(zeitraum))).toBe(0);
  });
  it("Leistungszeitraum über den Wechsel zur Regelbesteuerung: es zählt sein Ende", async () => {
    await regelbesteuertSeit2026();
    expect(await anteil(await gebucht({ documentDate: "2026-01-20", serviceFrom: "2025-12-15", serviceTo: "2026-01-14", payment: "privat" }))).toBe(10_000);
  });

  // Je Teilleistung zählt ihr Monat (UStAE 15.2 Abs. 2 Satz 11), der Beleg hat nur einen Anteil
  it("Teilleistungen je Monat über den Wechsel: zwei Belege", async () => {
    await kleinunternehmerSeit2026();
    const teilleistungen = { reverseCharge: "eu", teilleistungen13b: true, documentDate: "2025-11-10", serviceFrom: "2025-11-01" } as const;
    const { id, input } = await entwurf({ ...teilleistungen, serviceTo: "2026-01-31" });
    await expect(documents.bookDocument(actor, id)).rejects.toThrow("als zwei Belege erfassen");
    expect(await vorschau.buchungsvorschau(id, input)).toMatchObject({ problem: expect.stringContaining("als zwei Belege erfassen") });
    await documents.updateDocument(actor, id, { ...input, serviceTo: "2025-12-31" });
    await documents.bookDocument(actor, id);
    expect(await anteil(id)).toBe(10_000);
  });

  it("Einfuhrumsatzsteuer vor dem Wechsel zum Kleinunternehmer: abziehbar", async () => {
    await kleinunternehmerSeit2026();
    await gebucht({ category: "einfuhrumsatzsteuer", amounts: [{ taxRate: 0, net: 1_900, tax: 0 }] });
    expect((await vat.computeVatFigures(DEZEMBER)).kz62).toBe(1_900);
  });

  it("die Angabe am Beleg und die Vorgabe ohne Vorsteuerabzug gelten weiter", async () => {
    await kleinunternehmerSeit2026();
    expect(await anteil(await gebucht({ vorsteuerAnteil: 5_000 }))).toBe(5_000);
    await sql`update company set ohne_vorsteuerabzug = true`;
    expect(await anteil(await gebucht({}))).toBe(0);
  });

  // Erwerbsteuer schuldet auch der Kleinunternehmer, ohne Abzug (§ 19 Abs. 1 UStG, #4171)
  it("Erwerb als Kleinunternehmer, gebucht nach dem Wechsel zur Regelbesteuerung: Erwerbsteuer ohne Vorsteuer", async () => {
    await regelbesteuertSeit2026();
    expect(await anteil(await gebucht({ reverseCharge: "ig_erwerb" }))).toBe(0);
    const { kz89, kz61 } = await vat.computeVatFigures(DEZEMBER);
    expect({ kz89, kz61 }).toEqual({ kz89: 10_000, kz61: 0 });
  });

  // Die Minderung gehört in den Monat der Gutschrift (§ 17 Abs. 1 Satz 7 UStG), der Abzug folgt der Leistung
  it("Gutschrift des Lieferanten nach dem Wechsel zum Kleinunternehmer für eine Leistung davor: mindert die Vorsteuer", async () => {
    await kleinunternehmerSeit2026();
    const gutschrift = { documentDate: "2026-01-20", amounts: [{ taxRate: 1900 as const, net: -10_000, tax: -1_900 }] };
    await gebucht({ ...gutschrift, serviceFrom: "2025-12-10", serviceTo: "2025-12-10" });
    expect((await vat.computeVatFigures(JANUAR)).kz66).toBe(-1_900);
  });

  // Belege, die Haben früher ohne Vorsteuer gebucht hat, halten 0 % am Beleg und je Steuersatz fest
  it("ohne Vorsteuer gebuchten Beleg berichtigen: stornieren, neu erfassen und den Anteil am Beleg leeren", async () => {
    await kleinunternehmerSeit2026();
    const { id, input } = await entwurf({ vorsteuerAnteil: 0 });
    await documents.bookDocument(actor, id);
    await cancellation.cancelDocument(actor, id, { reason: "Vorsteuer fehlt" }, "2025-12-31");
    const neu = await cancellation.reenterDocument(actor, id);
    const { document, amounts } = (await documents.getDocument(neu))!;
    expect([document.vorsteuerAnteil, amounts.map((a) => a.vorsteuerAnteil)]).toEqual([0, [null]]);
    await documents.updateDocument(actor, neu, {
      ...input,
      vorsteuerAnteil: null,
      amounts: input.amounts.map((a, i) => ({ ...a, vorsteuerAnteil: amounts[i]!.vorsteuerAnteil })),
    });
    await documents.bookDocument(actor, neu);
    expect(await anteil(neu)).toBe(10_000);
  });

  it("offener Beleg im MCP und neu erfasster Beleg: Anteil nach dem Tag der Leistung", async () => {
    await kleinunternehmerSeit2026();
    const { id } = await entwurf({ reverseCharge: "ig_erwerb" });
    const offen = await mcp.beleg({ id }, (pfad) => pfad, heute());
    expect(offen).toMatchObject({ vorsteueranteil: 100, offenePunkte: [] });
    await documents.bookDocument(actor, id);
    await cancellation.cancelDocument(actor, id, { reason: "Korrektur" }, "2025-12-31");
    const neu = await cancellation.reenterDocument(actor, id);
    await documents.bookDocument(actor, neu);
    expect(await anteil(neu)).toBe(10_000);
  });

  it("Beleg aus der Zeit als Kleinunternehmer duplizieren: das Duplikat hat wieder Vorsteuer nach der Firmenvorgabe", async () => {
    await regelbesteuertSeit2026();
    const original = await gebucht({});
    const bild = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, ++seq % 256, 8]), filename: "duplikat.jpg" };
    const { id } = await duplizieren.duplicateDocument(actor, original, bild);
    expect(await anteil(id)).toBeNull();
    await documents.bookDocument(actor, id);
    expect(await anteil(id)).toBe(10_000);
  });

  // 15.03.–14.05.: Teilleistungen bis 14.04. und bis 14.05.; der Wechsel mitten im Monat kommt vom Überschreiten der 100.000 €
  it.each([
    ["2026-04-20", true],
    ["2026-05-20", false],
  ])("Teilleistungen über Monatsabschnitte, Regelbesteuerung ab %s: zwei Belege nötig %s", async (ab, getrennt) => {
    await firma("SKR03", "ist", true);
    await sql`update company set kleinunternehmer = false, regelbesteuerung_ab = ${ab}`;
    const { id } = await entwurf({
      reverseCharge: "eu",
      teilleistungen13b: true,
      documentDate: "2026-03-20",
      serviceFrom: "2026-03-15",
      serviceTo: "2026-05-14",
    });
    const buchen = documents.bookDocument(actor, id);
    if (getrennt) await expect(buchen).rejects.toThrow("als zwei Belege erfassen");
    else await buchen;
    expect(await anteil(id)).toBe(getrennt ? null : 0);
  });

  it("nicht abziehbares Geschenk neben anderer Position im selben Satz, Leistung vor dem Wechsel zum Kleinunternehmer: eigener Beleg nötig", async () => {
    await kleinunternehmerSeit2026();
    const { id, input } = await entwurf({
      category: undefined,
      positions: [
        { category: "geschenkeNichtAbziehbar", taxRate: 1900, net: 5_000 },
        { category: "software", taxRate: 1900, net: 5_000 },
      ],
    });
    expect(await vorschau.buchungsvorschau(id, input)).toMatchObject({ problem: expect.stringContaining("braucht einen eigenen Beleg") });
    await expect(documents.bookDocument(actor, id)).rejects.toThrow("braucht einen eigenen Beleg");
  });

  // Die Bestätigung nach § 24 UStG braucht nur, wer Vorsteuer abzieht (#696)
  it("7,8 % aus der Zeit als Kleinunternehmer: REST-API und MCP verlangen keine Bestätigung", async () => {
    await regelbesteuertSeit2026();
    const { id } = await entwurf({ category: "wareneinkauf", amounts: [{ taxRate: 780, net: 10_000, tax: 780 }] });
    const rest = await api.getDocumentHandler({ params: { id }, query: new URLSearchParams(), baseUrl: "http://localhost", today: heute() } as never);
    expect(rest).toMatchObject({ body: { issues: [] } });
    expect(await mcp.beleg({ id }, (pfad) => pfad, heute())).toMatchObject({ vorsteueranteil: 0, offenePunkte: [] });
    await documents.bookDocument(actor, id);
  });

  it("Altbeleg mit mehreren Betrieben von vor dem Wechsel zum Kleinunternehmer: Neu erfassen behält den abweichenden Anteil", async () => {
    await firma("SKR03", "ist", false);
    await kostenstellen.setBetriebe(actor, true);
    const [pv] = await kostenstellen.listBetriebe();
    const lehre = await kostenstellen.createBetrieb(actor, { name: "Lehrtätigkeit", einkunftsart: "selbstaendig", ohneVorsteuerabzug: true });
    const kost = (code: string, betriebId: string) => kostenstellen.createCostCenter(actor, { dimension: "kost1", code, name: code, betriebId });
    const positions = [await kost("PV", pv!.id), await kost("LEHRE", lehre)].map((kost1Id) => ({
      category: "software" as const,
      kost1Id,
      taxRate: 1900 as const,
      net: 5_000,
    }));
    const { id } = await entwurf({ category: undefined, positions });
    await documents.bookDocument(actor, id);
    // Gebucht vor den Anteilen je Position (#484)
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update document_splits set vorsteuer_anteil = null where document_id = ${id}`;
      await tx`update document_amounts set vorsteuer_anteil = 5000 where document_id = ${id}`;
    });
    await cancellation.cancelDocument(actor, id, { reason: "Korrektur" }, "2025-12-31");
    await kleinunternehmerAb2026();
    const neu = await cancellation.reenterDocument(actor, id);
    expect((await documents.getDocument(neu))!.amounts.map((a) => a.vorsteuerAnteil)).toEqual([5_000]);
  });
});
