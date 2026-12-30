import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { DocumentInput } from "./beleg-schema.ts";

/*
 * Review zu #3466 (Anlage im Bau): Randfälle neben anlage-im-bau.test.ts. Rechnungen kommen in der Praxis nicht immer in der
 * Reihenfolge ihres Datums an; die erste gebuchte Rechnung ist dann nicht die mit den ersten Kosten.
 */

type Angaben = NonNullable<DocumentInput["asset"]>;
type Position = NonNullable<DocumentInput["positions"]>[number];

const ANHAENGER: Angaben = { name: "Spezialanhänger", kind: "transport", method: "linear", usefulLifeMonths: 72, underConstruction: true };
const IM_BAU = "bs.ass.fixAss.tan.inConstrAdvPaym.equipmUnderConstr";

describe.skipIf(!testDatabaseUrl)("Anlage im Bau, Review (Postgres, #3466)", () => {
  let sql: postgres.Sql;
  let documents: typeof import("./documents.ts");
  let buchhaltung: typeof import("../buchhaltung/index.ts");
  let ebilanz: typeof import("../jahreserklaerung/ebilanz.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let iab: typeof import("../buchhaltung/iab.ts");
  const actor = "anlage-im-bau-review";
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./documents.ts");
    buchhaltung = await import("../buchhaltung/index.ts");
    ebilanz = await import("../jahreserklaerung/ebilanz.ts");
    stammdaten = await import("../stammdaten/index.ts");
    iab = await import("../buchhaltung/iab.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  async function reset(kontenrahmen: "SKR03" | "SKR04" = "SKR03", { art = "ist", rechtsform = "einzelunternehmen" } = {}) {
    await leeren(
      sql,
    )`truncate audit_log, audit_chain, kleinunternehmer_changes, document_cancellations, vat_returns, write_offs, allocations, bank_transactions, bank_imports, bank_accounts,
      cash_entries, iab_zuordnungen, iab_abzuege, asset_additions, asset_depreciations, assets, journal_lines, journal_entries, document_splits,
      document_amounts, documents, cost_centers, betriebe, year_closings, company cascade`;
    await sql`insert into company(id,name,strasse,plz,ort,email,steuernummer,bundesland,versteuerung,kontenrahmen,kleinunternehmer,rechtsform)
      values(1,'Testfirma','Testweg 1','93047','Regensburg','test@example.com','198/113/10010','BY',${art},${kontenrahmen},false,${rechtsform})`;
  }

  const position = (net: number): Position => ({
    category: "anlage",
    taxRate: 1900 as Position["taxRate"],
    net: net as Position["net"],
    description: "",
    assetNumber: null,
  });

  async function gebucht(datum: string, net: number, asset: Angaben) {
    const { id } = await documents.uploadDocument(actor, {
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ++seq % 256, seq >> 8, 67]),
      filename: `bau-review-${seq}.jpg`,
    });
    await documents.updateDocument(actor, id, {
      ...{ supplierName: "Fahrzeugbau GmbH", supplierUstId: "", invoiceNumber: `R-${seq}`, documentDate: datum, dueDate: null, payment: "bank", note: "" },
      ...{ asset, amounts: [], positions: [position(net)] },
    });
    await documents.bookDocument(actor, id);
    return id;
  }

  const zu = (assetId: string): Angaben => ({ name: "egal", kind: "edv", method: "digital", usefulLifeMonths: null, assetId });

  const saldo = async (konto: string, bis: string) =>
    (
      await sql<{ s: number }[]>`select coalesce(sum(l.debit - l.credit), 0)::int as s from journal_lines l join journal_entries e on e.id = l.entry_id
        where l.account = ${konto} and e.date <= ${bis}`
    )[0]!.s;

  /** Bucht zuerst die Januar-Rechnung mit dem Häkchen, dann die ältere vom Dezember des Vorjahres; null, wenn Haben die ältere ablehnt */
  async function aeltereRechnungDanach(): Promise<string | null> {
    const erste = await gebucht("2026-01-15", 1_000_000, ANHAENGER);
    const [row] = await sql<{ id: string }[]>`select id from assets where document_id = ${erste}`;
    const angenommen = await gebucht("2025-12-10", 500_000, zu(row!.id)).then(
      () => true,
      () => false,
    );
    return angenommen ? row!.id : null;
  }

  it("Verzeichnis: Kosten auf dem Konto im Bau aus einem Jahr vor der ersten gebuchten Rechnung stehen im Verzeichnis dieses Jahres", async () => {
    await reset();
    const id = await aeltereRechnungDanach();
    // Lehnt Haben die ältere Rechnung ab, gibt es nichts abzugleichen
    if (id === null) return;
    // Das Konto im Bau trägt 2025 die Dezember-Rechnung
    expect(await saldo("0498", "2025-12-31")).toBe(500_000);
    // Das Anlagenverzeichnis 2025 muss die Anlage im Bau mit diesen Kosten zeigen, sonst passen Verzeichnis und Konto nicht zusammen
    const zeile2025 = (await buchhaltung.listAssets(2025)).find((a) => a.id === id)!;
    expect(zeile2025.construction).toEqual({ opening: 0, addition: 500_000, closing: 500_000 });
    // Und 2026 beginnt mit diesem Bestand
    const zeile2026 = (await buchhaltung.listAssets(2026)).find((a) => a.id === id)!;
    expect(zeile2026.construction).toEqual({ opening: 500_000, addition: 1_000_000, closing: 1_500_000 });
  });

  it("GmbH: Der Anlagenspiegel der E-Bilanz zeigt Kosten im Bau aus einem Jahr vor der ersten gebuchten Rechnung", async () => {
    await reset("SKR04", { art: "soll", rechtsform: "gmbh" });
    const id = await aeltereRechnungDanach();
    if (id === null) return;
    expect(await saldo("0785", "2025-12-31")).toBe(500_000);
    const spiegel = async (jahr: number) => (await ebilanz.ebilanzDaten(jahr, await stammdaten.loadCompany())).daten.anlagen;
    const leer = { abgaenge: 0, afaAnfang: 0, afaJahr: 0, afaAbgaenge: 0 };
    // Bilanz 2025: 0785 steht mit 5.000 € unter „Anlagen im Bau“; der Anlagenspiegel muss dazu passen
    expect(await spiegel(2025)).toEqual([{ position: IM_BAU, akAnfang: 0, zugaenge: 500_000, ...leer }]);
    expect(await spiegel(2026)).toEqual([{ position: IM_BAU, akAnfang: 500_000, zugaenge: 1_000_000, ...leer }]);
  });

  it("IAB: Ist die Anlage am Ende der Frist noch im Bau, bleibt der IAB als offener Rest zu prüfen (§ 7g Abs. 3 EStG)", async () => {
    await reset();
    // Abzug 2020: Hinzurechnung bis Ende 2023 nötig, sonst ist der Abzug rückgängig zu machen
    const abzug = await iab.iabErfassen(actor, { jahr: 2020, betrag: 400_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    const erste = await gebucht("2023-03-05", 1_000_000, ANHAENGER);
    const [row] = await sql<{ id: string }[]>`select id from assets where document_id = ${erste}`;
    await iab.iabZuordnen(actor, row!.id, { iabId: abzug.id, hinzurechnung: 400_000, herabsetzung: 400_000, nutzungBestaetigt: true });
    // Die Anlage ist bis heute nicht fertiggestellt, eine Hinzurechnung gab es also in keinem Jahr bis 2023
    expect((await iab.iabEuerWerte(2023)).figures).toEqual({});
    // Dann muss Haben den Abzug 2020 als offenen Rest melden, wie bei einem IAB ohne Zuordnung
    expect((await iab.iabEuerWerte(2020)).offeneIabReste).toBe(1);
  });

  it("IAB: Den offenen Rest einer Anlage, die am Ende der Frist noch im Bau ist, nimmt „Rest zurücknehmen“ zurück (docs/anlagen-iab.md)", async () => {
    await reset();
    const abzug = await iab.iabErfassen(actor, { jahr: 2020, betrag: 400_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    const erste = await gebucht("2023-03-05", 1_000_000, ANHAENGER);
    const [row] = await sql<{ id: string }[]>`select id from assets where document_id = ${erste}`;
    await iab.iabZuordnen(actor, row!.id, { iabId: abzug.id, hinzurechnung: 400_000, herabsetzung: 400_000, nutzungBestaetigt: true });
    // Die Anlage EÜR 2020 meldet den Rest als offen und verlangt die Korrektur im Abzugsjahr …
    expect((await iab.iabEuerWerte(2020)).offeneIabReste).toBe(1);
    // … die Liste der IABs zeigt ihn mit seinem Betrag, und „Rest zurücknehmen“ nimmt ihn zurück (§ 7g Abs. 3 EStG)
    expect((await iab.iabBestand()).find((r) => r.id === abzug.id)!.offen).toBe(400_000);
    await expect(iab.iabRestZuruecknehmen(actor, abzug.id)).resolves.toBe(400_000);
    expect((await iab.iabEuerWerte(2020)).offeneIabReste).toBe(0);
  });

  it("IAB-Formular: Im Jahr vor der Fertigstellung bietet es die fertige Anlage nur für IABs an, die iabZuordnen annimmt", async () => {
    await reset();
    const { passtZurZuordnung } = await import("../../../routes/_app/anlagen/-iab-zuordnen.tsx");
    const erste = await gebucht("2026-03-05", 1_000_000, ANHAENGER);
    const [row] = await sql<{ id: string }[]>`select id from assets where document_id = ${erste}`;
    await buchhaltung.completeAsset(actor, row!.id, { date: "2027-02-15", kind: "transport", method: "linear", usefulLifeMonths: 72 }, "2027-03-01");
    // Frist des Abzugs 2020 endet 2023; Investitionsjahr ist 2027 (§ 7g Abs. 3 Satz 1 EStG)
    const abzug = await iab.iabErfassen(actor, { jahr: 2020, betrag: 400_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    await expect(
      iab.iabZuordnen(actor, row!.id, { iabId: abzug.id, hinzurechnung: 400_000, herabsetzung: 0, nutzungBestaetigt: true }),
    ).rejects.toThrow();
    // Die Seite Anlagen für 2026 (etwa beim Jahresabschluss im Frühjahr 2027) zeigt die Anlage dort noch im Bau
    const zeile2026 = (await buchhaltung.listAssets(2026)).find((a) => a.id === row!.id)!;
    expect(zeile2026.construction).not.toBeNull();
    expect(passtZurZuordnung(zeile2026 as never, 2020, false, 1)).toBe(false);
  });

  it("Eine zweite Rechnung vom Tag der ersten Kosten nimmt die Anlage im Bau an, eine vom Vortag nicht", async () => {
    await reset();
    const erste = await gebucht("2026-03-05", 1_000_000, ANHAENGER);
    const [row] = await sql<{ id: string }[]>`select id from assets where document_id = ${erste}`;
    await expect(gebucht("2026-03-04", 200_000, zu(row!.id))).rejects.toThrow(/vor den ersten Kosten/);
    // docs/anlagen-beleg.md: abgelehnt, wenn „der Buchungstag vor ihren ersten Kosten liegt“
    await gebucht("2026-03-05", 300_000, zu(row!.id));
    expect((await buchhaltung.listAssets(2026)).find((a) => a.id === row!.id)!.construction).toEqual({ opening: 0, addition: 1_300_000, closing: 1_300_000 });
  });

  it("IAB nach der Fertigstellung: Die Kosten aller Rechnungen bis zur Fertigstellung sind Herstellungskosten, keine nachträglichen", async () => {
    await reset();
    const erste = await gebucht("2026-03-05", 1_000_000, ANHAENGER);
    const [row] = await sql<{ id: string }[]>`select id from assets where document_id = ${erste}`;
    const id = row!.id;
    await gebucht("2026-06-10", 500_000, zu(id));
    await gebucht("2026-09-20", 300_000, zu(id));
    await buchhaltung.completeAsset(actor, id, { date: "2027-02-15", kind: "transport", method: "linear", usefulLifeMonths: 72 }, "2034-01-15");
    const abzug = await iab.iabErfassen(actor, { jahr: 2026, betrag: 900_000, art: "altbestand", bestandVollstaendig: true, geprueft: true } as never);
    // 9.000 € sind genau 50 % der Herstellungskosten von 18.000 € (§ 7g Abs. 2 Satz 1 EStG), aber 90 % der ersten Rechnung
    await iab.iabZuordnen(actor, id, { iabId: abzug.id, hinzurechnung: 900_000, herabsetzung: 900_000, nutzungBestaetigt: true });
    expect((await buchhaltung.listAssets(2027)).find((a) => a.id === id)!.steuerlicheAnschaffungskosten).toBe(900_000);
  });

  it("Wechsel des Kontenrahmens im Bau: weitere Kosten und Fertigstellung gehen nicht mehr auf das Konto des früheren", async () => {
    await reset("SKR03");
    const erste = await gebucht("2025-03-05", 1_000_000, ANHAENGER);
    const [row] = await sql<{ id: string }[]>`select id from assets where document_id = ${erste}`;
    // Wechsel zum Jahreswechsel (docs/anlagen.md, Anlage im Bau: Grenzen)
    await sql`update company set kontenrahmen = 'SKR04'`;
    await expect(gebucht("2026-01-20", 200_000, zu(row!.id))).rejects.toThrow(/Konto 0498 eines früheren Kontenrahmens/);
    await expect(
      buchhaltung.completeAsset(actor, row!.id, { date: "2026-02-15", kind: "transport", method: "linear", usefulLifeMonths: 72 }, "2034-01-15"),
    ).rejects.toThrow(/Konto 0498 eines früheren Kontenrahmens/);
  });
});
