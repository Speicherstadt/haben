import { datevTestdatei } from "@haben/import/datev-testdatei";
import { beforeEach, describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { alsDatei, type BhbZeile, bhbExport, bhbStapel, kleinesJahr, KONTEN, type StapelZeile } from "./datev-teststapel.ts";
import { actor, datevUmgebung } from "./datev-testumgebung.ts";

const k = KONTEN.SKR03;
const [UMSATZ, PAPIERHAUS] = kleinesJahr(2025) as [StapelZeile, StapelZeile];
const GUID = "0f0e0d0c-0b0a-4988-8776-655443322110";

describe.skipIf(!testDatabaseUrl)("DATEV-Buchungen und Belege im Archiv (Postgres)", () => {
  const u = datevUmgebung();
  // let: der Lauf, zu dem die Belege gehören, je Test neu
  let lauf = "";
  beforeEach(async () => {
    lauf = (await u.sql`insert into lexoffice_imports (source, status, progress) values ('lexoffice', 'fertig', '{}') returning id`)[0]!.id as string;
  });
  /** Archivbeleg vom 10.02.2025, `anzahl` mal */
  const beleg = async ({ direction = "ausgabe", number = "4711", source = "lexoffice", gross = 11_900, guid = "", anzahl = 1 }) =>
    (
      await u.sql`insert into lexoffice_vouchers (source, lexoffice_id, import_id, type, direction, number, date, due_date, status, contact_name, currency, net, tax, gross, taxes, categories, raw)
        select ${source}, gen_random_uuid()::text, ${lauf}, ${direction === "einnahme" ? "invoice" : "purchaseinvoice"}, ${direction}, ${number}, '2025-02-10', '2025-03-10', 'open', 'Musterkunde GmbH', 'EUR',
          ${gross}, 0, ${gross}, '[]', '[]', jsonb_build_object('guid', ${guid}::text) from generate_series(1, ${anzahl}) returning id`
    )[0]!.id as string;
  const buchen = async (zeilen: StapelZeile[]) => {
    await u.ablegen(["2025.csv", datevTestdatei(zeilen)]);
    await u.jahreBuchen([2025]);
  };
  const verlinkt = async () => (await u.buchhaltung.loadJournal(2025, 2)).filter((b) => b.voucherId).map((b) => b.description);

  it("ein gebuchter Stapel sperrt die Übernahme offener Posten desselben Jahres, aber nur für seine Seite", async () => {
    const kunde = await beleg({ direction: "einnahme" });
    const lieferant = await beleg({ number: "L-1" });
    await buchen([{ ...UMSATZ, konto: k.debitor }]);
    const posten = await u.archiv.openLegacyItems("2025-12-31");
    const sperre = (id: string) => posten.find((p) => p.id === id)?.blocker ?? "";
    expect(sperre(kunde)).toMatch(/aus dem DATEV-Stapel gebucht/);
    expect(sperre(lieferant)).not.toMatch(/aus dem DATEV-Stapel gebucht/);
    await expect(u.archiv.takeOverLegacyItem(actor, kunde, "2025-12-31")).rejects.toThrow(/aus dem DATEV-Stapel gebucht/);
  });

  it("ein übernommener Posten sperrt das Buchen des Jahres, in dem der Stapel ihn enthält", async () => {
    const lieferant = await beleg({ number: "L-1" });
    await u.sql`insert into documents (sha256, filename, mime_type, size, net, tax, gross, document_date, lexoffice_voucher_id)
      values ('l1', 'l1.pdf', 'application/pdf', 1, 10000, 1900, 11900, '2025-02-10', ${lieferant})`;
    await expect(buchen([{ ...PAPIERHAUS, konto: k.kreditor }])).rejects.toThrow(/schon einzeln übernommen: L-1/);
  });

  it("verlinkt über die GUID im Beleglink", async () => {
    const id = await beleg({ number: "X", source: "accountable", gross: 1, guid: GUID.toUpperCase() });
    await buchen([{ ...PAPIERHAUS, beleglink: GUID }]);
    expect(await u.buchhaltung.buchungenZumArchivbeleg(id)).toHaveLength(1);
  });

  it("verlinkt über die Nummer nur, wenn sie einmalig ist und Betrag oder Datum passen", async () => {
    const treffer = await beleg({});
    await beleg({ number: "INV-9", gross: 99_900 });
    await buchen([PAPIERHAUS, { ...PAPIERHAUS, belegfeld1: "INV-9", text: "Anderer Betrag und Tag" }]);
    expect(await verlinkt()).toEqual(["Papierhaus"]);
    expect(await u.buchhaltung.buchungenZumArchivbeleg(treffer)).toHaveLength(1);
    await beleg({ number: " 04711" });
    expect(await verlinkt()).toEqual([]);
    expect(await u.buchhaltung.buchungenZumArchivbeleg(treffer)).toEqual([]);
  });

  it("verlinkt bei abweichendem Wirtschaftsjahr nicht den Beleg einer anderen Buchung mit derselben Kennung", async () => {
    await u.sql`update company set wirtschaftsjahr_beginn = 7`;
    // Beide Zeiträume beginnen 2024, beide Buchungen heißen deshalb 2024/5
    const [maerz, september] = ["2024-03-15", "2024-09-15"].map((datum): BhbZeile => ({ nr: 5, datum, bu: "9" }));
    await u.importieren(alsDatei(bhbStapel([maerz!], { wjBeginn: "20230701", von: "20240101", bis: "20240630" })));
    await u.archiv.startBuchhaltungsbutlerImport(actor, bhbExport([september!], { wjBeginn: "20240701", bis: "20250630" }));
    expect((await u.buchhaltung.loadJournal(2024, 3)).map((b) => b.voucherId)).toEqual([null]);
  });

  // Im JSON-Eingang ist der Herkunftsnachweis frei
  it("ein fremder Herkunftsnachweis legt weder das Journal noch das Buchen lahm", async () => {
    await beleg({});
    const lines = [
      { account: k.buero, debit: 100, credit: 0 },
      { account: k.bank, debit: 0, credit: 100 },
    ];
    const fremd = (externalId: string, belegfeld1: unknown) => ({
      kind: "journal" as const,
      externalId,
      date: PAPIERHAUS.datum,
      description: "Fremde Buchung",
      lines,
      evidence: { datev: { belegfeld1 }, archiv: { betrag: "abc" } },
    });
    const paket = { version: 2 as const, source: "Fremd", kontenrahmen: "SKR03" as const, entries: [fremd("A-1", "4711"), fremd("A-2", 4711)] };
    await u.eingang.runExternalImport(actor, paket, () => Promise.reject(new Error("kein Original")));
    expect(await u.buchhaltung.loadJournal(2025, 2)).toHaveLength(2);
    await buchen(kleinesJahr(2025));
  });

  it.each([
    ["GUID im Beleglink", { beleglink: GUID }, { source: "sevdesk-export" }],
    ["gleicher Nummer", {}, {}],
  ])(
    "bleibt bei vielen Buchungen und Belegen mit %s schnell",
    async (_, zeile, art) => {
      await buchen(Array.from({ length: 500 }, (_, i) => ({ ...PAPIERHAUS, text: `Einkauf ${i}`, ...zeile })));
      await beleg({ ...art, guid: GUID, anzahl: 10_000 });
      const start = performance.now();
      expect(await verlinkt()).toEqual([]);
      expect(performance.now() - start).toBeLessThan(3_000);
    },
    30_000,
  );
});
