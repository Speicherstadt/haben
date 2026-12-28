import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { protokollEintragen } from "../../db/test-protokoll.ts";
import { leeren, ohneTrigger, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/*
 * Kleinunternehmer, die selbst Umsatzsteuer schulden (§ 18 Abs. 4a UStG): Voranmeldung und Umsatzsteuererklärung sind fällig,
 * aber nur für Zeiträume mit solcher Steuer. Fristen, /umsatzsteuer, Übersicht, Monatscheck, Liquiditätsvorschau,
 * Steuer-Rücklage und KI-Werkzeuge nehmen dieselbe Regel. Bestand: Leistung aus Irland im Mai (§ 13b, 114 €) und Ware aus
 * den Niederlanden im August 2026 (190 €), vierteljährlich.
 */

type Kontenrahmen = "SKR03" | "SKR04";
type Versteuerung = "ist" | "soll";

const HEUTE = "2026-11-20";
const Q2 = { year: 2026, month: 42 };
const Q3 = { year: 2026, month: 43 };
const HINWEIS =
  "auch als Kleinunternehmer nötig, weil du in diesem Zeitraum selbst Umsatzsteuer schuldest, etwa für Leistungen aus dem Ausland oder Ware aus der EU (§ 18 Abs. 4a UStG)";

describe.skipIf(!testDatabaseUrl)("Fristen für Kleinunternehmer mit selbst geschuldeter Steuer (Postgres)", () => {
  let sql: postgres.Sql;
  let documents: typeof import("../belege/documents.ts");
  let cancellation: typeof import("../belege/cancellation.ts");
  let fristen: typeof import("./fristen.ts");
  let umsatzsteuer: typeof import("../umsatzsteuer/index.ts");
  let dauerfrist: typeof import("../umsatzsteuer/dauerfrist.ts");
  let vorpruefung: typeof import("../auswertungen/vorpruefung.ts");
  let vorschau: typeof import("../liquiditaet/vorschau.ts");
  let ruecklage: typeof import("../liquiditaet/steuer-ruecklage.ts");
  let stand: typeof import("../mcp/stand.ts");
  let werkzeuge: typeof import("../mcp/tools.ts");
  const actor = "test-user";
  let nummer = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("../belege/documents.ts");
    cancellation = await import("../belege/cancellation.ts");
    fristen = await import("./fristen.ts");
    umsatzsteuer = await import("../umsatzsteuer/index.ts");
    dauerfrist = await import("../umsatzsteuer/dauerfrist.ts");
    vorpruefung = await import("../auswertungen/vorpruefung.ts");
    vorschau = await import("../liquiditaet/vorschau.ts");
    ruecklage = await import("../liquiditaet/steuer-ruecklage.ts");
    stand = await import("../mcp/stand.ts");
    werkzeuge = await import("../mcp/tools.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: Kontenrahmen = "SKR03", versteuerung: Versteuerung = "ist", frequency = "vierteljaehrlich") {
    await leeren(sql)`truncate document_cancellations, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries,
      document_amounts, documents, vat_returns, vat_frequencies, vat_extensions, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', ${versteuerung}, ${kontenrahmen}, true)`;
    await sql`insert into vat_frequencies (year, from_month, frequency) values (2026, 1, ${frequency})`;
    // Ohne gespeicherten Wechsel gilt der Stand der Firmendaten für alle Tage
    await ohneTrigger(sql, (tx) => tx`delete from kleinunternehmer_changes`);
  }
  beforeEach(() => firma());

  /** Beleg über `net` zu 19 %, für den der Empfänger die Steuer schuldet; ohne Art eine Rechnung aus dem Inland */
  async function beleg(art: "eu" | "ig_erwerb" | null, date: string, net: number) {
    nummer++;
    const { id } = await documents.uploadDocument(actor, {
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, nummer]),
      filename: `beleg-${nummer}.jpg`,
    });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: art === "eu" ? "Cloud Hosting Ltd." : "Hollandse Hardware B.V.",
        supplierUstId: art === "eu" ? "IE6388047V" : art ? "NL123456789B01" : "",
        invoiceNumber: `R-${nummer}`,
        documentDate: date,
        dueDate: null,
        category: "buero",
        payment: "bank",
        note: "",
        reverseCharge: art,
        asset: null,
        amounts: [{ taxRate: 1900, net, tax: Math.round(net * 0.19) }],
      }),
    );
    await documents.bookDocument(actor, id);
    return id;
  }

  const maiUndAugust = async () => {
    await beleg("eu", "2026-05-12", 60_000);
    return beleg("ig_erwerb", "2026-08-20", 100_000);
  };

  const status = (at: string, kleinunternehmer: boolean) => ({
    at: `${at}T12:00:00Z`,
    tableName: "company",
    rowId: "1",
    action: "UPDATE" as const,
    newValue: { kleinunternehmer },
  });

  const ustFristen = async (heute = HEUTE) =>
    (await fristen.listFristen(heute)).filter((f) => f.art === "ustva" || f.id.startsWith("ust-")).map((f) => `${f.id} ${f.datum} ${f.status}`);

  const vorschauPosten = async (heute = HEUTE) =>
    (await vorschau.liquiditaetsvorschau(heute, "6m", { ueberfaellige: true })).vorschau.zeitraeume
      .flatMap((z) => z.posten)
      .filter((p) => p.quelle.art === "umsatzsteuer")
      .map((p) => [p.quelle.id, p.richtung, p.betrag]);

  for (const kontenrahmen of ["SKR03", "SKR04"] as const)
    for (const versteuerung of ["ist", "soll"] as const)
      it(`${kontenrahmen}, ${versteuerung}: überall dieselben zwei Quartale, dazu die Umsatzsteuererklärung`, async () => {
        await firma(kontenrahmen, versteuerung);
        await maiUndAugust();
        expect(await ustFristen()).toEqual(["ustva-2026-Q2 2026-07-10 offen", "ustva-2026-Q3 2026-10-12 offen", "ust-2026 2027-08-02 offen"]);
        expect(await umsatzsteuer.aeltesterOffenerZeitraum(HEUTE)).toEqual(Q2);
        expect(await umsatzsteuer.ladeZahllast(HEUTE)).toMatchObject({
          period: Q3,
          schuldetSelbst: true,
          computedKz83: 19_000,
          ohneAbgabe: [Q2, Q3],
          fruehere: [{ ...Q2, berechnet: 11_400, faellig: "2026-07-10" }],
        });
        expect(await umsatzsteuer.offeneUmsatzsteuer(HEUTE)).toMatchObject({ betrag: 30_400, ohneVoranmeldung: [Q2, Q3], laufendAb: null });
        expect(await vorschauPosten()).toEqual([
          ["2026-Q2", "aus", 11_400],
          ["2026-Q3", "aus", 19_000],
        ]);
        expect((await ruecklage.steuerRuecklageBericht(HEUTE))?.umsatzsteuer.betrag).toBe(30_400);
        expect((await stand.ladeStand(HEUTE)).voranmeldung).toMatchObject({ faellig: "2026-10-12", status: "nicht angelegt", zahllast: 19_000 });
      }, 60_000);

  it("die Frist sagt, warum: Voranmeldung und Erklärung nennen die selbst geschuldete Steuer", async () => {
    await maiUndAugust();
    const liste = await fristen.listFristen(HEUTE);
    expect(liste.find((f) => f.id === "ustva-2026-Q3")).toMatchObject({
      detail: `Abgabe und Zahlung der Zahllast; ${HINWEIS}`,
      grund: HINWEIS,
      link: "/umsatzsteuer/2026-Q3",
    });
    expect(liste.find((f) => f.id === "ust-2026")).toMatchObject({
      detail: "Abgabefrist ohne Steuerberater; auch als Kleinunternehmer nötig, weil du in diesem Jahr selbst Umsatzsteuer schuldest (§ 18 Abs. 4a UStG)",
      link: "/jahreserklaerung/2026",
    });
  }, 30_000);

  it("ohne selbst geschuldete Steuer keine Frist, auch nicht mit Belegen aus dem Inland", async () => {
    await beleg(null, "2026-05-12", 60_000);
    expect(await ustFristen()).toEqual([]);
    expect(await umsatzsteuer.aeltesterOffenerZeitraum(HEUTE)).toBeNull();
    expect(await umsatzsteuer.ladeZahllast(HEUTE)).toMatchObject({ schuldetSelbst: false, ohneAbgabe: [], laufendAb: null });
    expect(await vorschauPosten()).toEqual([]);
    expect((await stand.ladeStand(HEUTE)).voranmeldung).toBeNull();
  }, 30_000);

  it.each([
    ["monatlich", ["ustva-2026-05 2026-06-10 offen", "ustva-2026-08 2026-09-10 offen"]],
    ["keine", ["ustva-2026-Q2 2026-07-10 offen", "ustva-2026-Q3 2026-10-12 offen"]],
  ])(
    "Zeitraum „%s“: der Monat bzw. bei „befreit“ das Quartal (Abschn. 18.2 Abs. 2 Satz 3 UStAE)",
    async (frequency, erwartet) => {
      await firma("SKR03", "ist", frequency);
      await maiUndAugust();
      expect(await ustFristen()).toEqual([...erwartet, "ust-2026 2027-08-02 offen"]);
      const { voranmeldung } = await vorpruefung.monatsVorpruefung({ year: 2026, month: 8 }, HEUTE);
      expect(voranmeldung).toMatchObject({ key: frequency === "keine" ? "2026-Q3" : "2026-08", stand: "ueberfaellig" });
      expect((await vorpruefung.monatsVorpruefung({ year: 2026, month: 3 }, HEUTE)).voranmeldung).toBeNull();
    },
    30_000,
  );

  it("Gutschrift im selben Quartal hebt die Steuer auf, eine spätere ist selbst zu melden", async () => {
    await beleg("ig_erwerb", "2026-05-12", 100_000);
    await beleg("ig_erwerb", "2026-06-10", -100_000);
    expect(await ustFristen()).toEqual([]);
    await beleg("ig_erwerb", "2026-08-20", 100_000);
    await beleg("ig_erwerb", "2026-10-05", -100_000);
    // Über das Jahr bleibt nichts zu erklären (§ 18 Abs. 4a Satz 1 UStG)
    expect(await ustFristen()).toEqual(["ustva-2026-Q3 2026-10-12 offen", "ustva-2026-Q4 2027-01-11 offen"]);
  }, 30_000);

  it("KI-Werkzeuge: Voranmeldung und Ausfüllliste sagen nur ohne selbst geschuldete Steuer, dass keine nötig ist", async () => {
    await maiUndAugust();
    for (const name of ["umsatzsteuer_voranmeldung", "ustva_ausfuellliste"]) {
      const hinweis = async (zeitraum: string) => {
        const werkzeug = werkzeuge.MCP_TOOLS.find((t) => t.name === name)!;
        return ((await werkzeug.run({ zeitraum }, werkzeuge.todayContext(new Date(`${HEUTE}T10:00:00Z`)))) as { hinweis?: string }).hinweis;
      };
      expect(await hinweis("2026-Q3"), name).toBeUndefined();
      expect(await hinweis("2026-Q1"), name).toContain("keine selbst geschuldete Steuer gebucht");
    }
  }, 30_000);

  it("nach dem Storno des Belegs fällt die Frist weg", async () => {
    const id = await beleg("ig_erwerb", "2026-08-20", 100_000);
    expect(await ustFristen()).toHaveLength(2);
    await cancellation.cancelDocument(actor, id, { reason: "Falsch erfasst", allocationIds: [] }, "2026-08-31");
    expect(await ustFristen()).toEqual([]);
  }, 30_000);

  it("abgegeben ist die Frist erledigt, die Vorschau rechnet sie nicht mehr", async () => {
    await maiUndAugust();
    for (const period of [Q2, Q3]) {
      const draft = await umsatzsteuer.saveDraft(actor, period, { mode: "berechnet" });
      await sql`update vat_returns set status = 'sent', sent_at = now(), locked_at = now() where id = ${draft.id}`;
    }
    // Die Frist für Q2 liegt mehr als 60 Tage zurück
    expect(await ustFristen()).toEqual(["ustva-2026-Q3 2026-10-12 erledigt", "ust-2026 2027-08-02 offen"]);
    expect(await umsatzsteuer.aeltesterOffenerZeitraum(HEUTE)).toBeNull();
    expect(await vorschauPosten()).toEqual([]);
  }, 30_000);

  it("im laufenden Quartal: Frist und Vorschau zeigen sie, die Rücklage nennt den Zeitraum als noch nicht eingerechnet", async () => {
    await beleg("ig_erwerb", "2026-11-05", 40_000);
    expect(await ustFristen()).toEqual(["ustva-2026-Q4 2027-01-11 offen", "ust-2026 2027-08-02 offen"]);
    expect(await vorschauPosten()).toEqual([["2026-Q4", "aus", 7_600]]);
    expect(await umsatzsteuer.offeneUmsatzsteuer(HEUTE)).toMatchObject({ betrag: 0, ohneVoranmeldung: [], laufendAb: { year: 2026, month: 10 } });
  }, 30_000);

  it("Wechsel zur Regelbesteuerung im Juli: davor nur Quartale mit eigener Steuer, danach jedes", async () => {
    await protokollEintragen(sql, [status("2025-01-10", true), status("2026-07-01", false)]);
    await sql`update company set kleinunternehmer = false`;
    await beleg("eu", "2026-05-12", 60_000);
    await beleg(null, "2026-02-10", 10_000);
    expect(await ustFristen()).toEqual([
      "ustva-2026-Q2 2026-07-10 offen",
      "ustva-2026-Q3 2026-10-12 offen",
      "ustva-2026-Q4 2027-01-11 offen",
      "ustva-2027-Q1 2027-04-12 offen",
      "ustva-2027-Q2 2027-07-12 offen",
      "ust-2026 2027-08-02 offen",
      "ustva-2027-Q3 2027-10-11 offen",
    ]);
  }, 30_000);

  it("Sondervorauszahlung im Jahr nach dem Wechsel: Als Kleinunternehmer fällige Voranmeldungen fehlen in der Summe", async () => {
    await protokollEintragen(sql, [status("2025-01-10", true), status("2027-01-01", false)]);
    await maiUndAugust();
    const vorschlag = await dauerfrist.sondervorauszahlungVorschlag(2027, await umsatzsteuer.loadFrequencies(), null);
    expect(vorschlag?.fehlend).toEqual([Q2, Q3]);
  }, 30_000);
});
