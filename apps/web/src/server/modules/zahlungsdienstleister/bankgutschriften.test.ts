import { addDays } from "@haben/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, testDatabaseUrl } from "../../test-db.ts";
import { lieferungSpeichern } from "./lieferung-speichern.ts";
import { bankreferenzUmgebung, gutschrift, JETZT, KENNUNGEN, lastschrift, type Umgebung, type Zeile, zahlung } from "./test-bankreferenz.ts";

/*
 * PayPal-Bankgutschriften eines Zeitraums nachholen (#2504): Das Konto bekam seine Umsätze bis März aus dem Aktivitätenexport
 * (CSV), ohne die Bankgutschrift vom 15.03., und seit November aus dem Abruf. Die nachgebaute API liefert immer alle Zeilen, auch
 * die anderen Ereigniscodes: Haben muss selbst aussortieren.
 */

const [FEB, MRZ, NOV] = KENNUNGEN as [string, string, string];
const am = (tag: string, zeile: Zeile): Zeile => ({ ...zeile, tag });
const ZEILEN: Zeile[] = [
  am("2026-02-12", zahlung(FEB)),
  am("2026-02-12", gutschrift(FEB)),
  am("2026-03-15", zahlung(MRZ)),
  am("2026-03-15", gutschrift(MRZ)),
  { id: "ABBUCHUNG04", code: "T0400", betrag: "-50.00", tag: "2026-04-20" },
  { id: "SOFORT05", code: "T0403", betrag: "-20.00", tag: "2026-05-20" },
  am("2026-11-10", zahlung(NOV)),
  am("2026-11-10", gutschrift(NOV)),
];

/** Aktivitätenexport auf Deutsch; die Gutschrift aus dem März fehlt */
const CSV = [
  `"Datum","Uhrzeit","Zeitzone","Name","Typ","Status","Währung","Brutto","Gebühr","Netto","Transaktionscode","Zugehöriger Transaktionscode","Guthaben","Auswirkung auf Guthaben"`,
  `"12.02.2026","09:14:02","MEZ","Beispiel GmbH","PayPal Express-Zahlung","Abgeschlossen","EUR","-6,99","0,00","-6,99","ZAHL${FEB}","","-6,99","Soll"`,
  `"12.02.2026","09:14:02","MEZ","","Bankgutschrift auf PayPal-Konto","Ausstehend","EUR","6,99","0,00","6,99","GUT${FEB}","ZAHL${FEB}","0,00","Haben"`,
  `"15.03.2026","09:14:02","MEZ","Beispiel GmbH","PayPal Express-Zahlung","Abgeschlossen","EUR","-6,99","0,00","-6,99","ZAHL${MRZ}","","-6,99","Soll"`,
].join("\n");

describe.skipIf(!testDatabaseUrl)("PayPal-Bankgutschriften nachholen (Postgres)", () => {
  let u: Umgebung;
  const spaeter = new Date(JETZT.getTime() + 60 * 60 * 1000);
  const importieren = (kontoId: string) => u.bank.importStatement(u.actor, { bytes: new TextEncoder().encode(CSV), filename: "paypal.csv" }, kontoId);
  const verbindungId = async () => (await u.sql<{ id: string }[]>`select id from psp_connections`)[0]!.id;
  const nachholen = async (von = "2026-01-01", bis = "2026-11-19", now = spaeter) =>
    u.psp.bankgutschriftenNachholen(u.actor, { id: await verbindungId(), von, bis }, now);
  const umsaetze = async () =>
    (
      await u.sql<{ ref: string; format: string }[]>`select t.bank_reference as ref, i.format from bank_transactions t
        join bank_accounts k on k.id = t.bank_account_id join bank_imports i on i.id = t.import_id
        where k.provider = 'paypal' order by t.booking_date, t.amount`
    ).map((r) => `${r.ref} ${r.format}`);
  const VORHER = [`ZAHL${FEB} paypal-csv`, `GUT${FEB} paypal-csv`, `ZAHL${MRZ} paypal-csv`, `ZAHL${NOV} paypal-api`, `GUT${NOV} paypal-api`];
  const NACHHER = [...VORHER.slice(0, 3), `GUT${MRZ} paypal-api`, ...VORHER.slice(3)];
  const zahlVon = async (tabelle: string) => (await u.sql<{ n: number }[]>`select count(*)::int as n from ${u.sql(tabelle)}`)[0]!.n;

  beforeAll(async () => {
    u = await bankreferenzUmgebung();
  }, 60_000);

  beforeEach(async () => {
    u.lieferung.anfragen.length = 0;
  });

  afterAll(async () => {
    await u?.sql.end();
  });

  /** Alles, woran Haben abliest, wie weit das Konto abgerufen ist */
  async function abrufstaende() {
    const { standVorAbruf } = await import("./abrufstand.ts");
    const { kontoAbdeckung } = await import("../vollstaendigkeit/index.ts");
    const { row } = (await u.psp.ladeVerbindung(await verbindungId()))!;
    const quelle = await u.sql`select cutover_date::text, created_at from import_sources`;
    const checkpoint = await u.sql`select max(checkpoint)::text as bis from import_batches`;
    return {
      verbindung: row,
      quelle: [...quelle],
      checkpoint: [...checkpoint],
      abdeckung: await kontoAbdeckung(),
      // Ohne gespeicherten Stand, etwa nach Entfernen und neu Verbinden, zählen die Lieferungen
      ausLieferungen: await standVorAbruf({ ...row, coveredTo: null, coveredFrom: null }),
    };
  }

  it("übernimmt vor dem Stichtag nur die fehlende Bankgutschrift und lässt jeden Abrufstand, wie er war", async () => {
    await u.stand(ZEILEN, [lastschrift(MRZ, { tag: "17.03.26" })], undefined, importieren);
    expect(await umsaetze()).toEqual(VORHER);
    const lastschriftId = await u.lastschriftId(MRZ);
    expect((await u.liste()).get(lastschriftId)?.bestaetigung ?? null).toBeNull();
    const vorher = await abrufstaende();
    expect(vorher.quelle).toMatchObject([{ cutover_date: "2026-03-16" }]);

    u.lieferung.anfragen.length = 0;
    expect(await nachholen()).toEqual({ uebernommen: 1, vorhanden: 2, meldungen: [] });
    expect(new Set(u.lieferung.anfragen.map((p) => p.get("transaction_type")))).toEqual(new Set(["T0300"]));

    expect(await umsaetze()).toEqual(NACHHER);
    expect(await zahlVon("bank_duplicate_reviews")).toBe(0);
    expect(await abrufstaende()).toEqual(vorher);
    const [lieferung] = await u.sql`select coverage_from::text, coverage_to::text, checkpoint, complete, blocking from import_batches
      order by created_at desc limit 1`;
    expect(lieferung).toEqual({ coverage_from: "2026-01-01", coverage_to: "2026-11-19", checkpoint: null, complete: false, blocking: 0 });
    // Dafür das Ganze: Die Lastschrift auf dem Girokonto findet jetzt ihre Gegenseite
    expect((await u.liste()).get(lastschriftId)).toMatchObject({ bestaetigung: { text: "Geldtransit mit PayPal" } });
  });

  it("legt bei der Wiederholung nichts an und lässt den nächsten Abruf dort beginnen, wo er ohne das Nachholen begonnen hätte", async () => {
    await u.stand(ZEILEN, [], undefined, importieren);
    await nachholen();
    const [importe, lieferungen] = [await zahlVon("bank_imports"), await zahlVon("import_batches")];
    expect(await nachholen(undefined, undefined, new Date(spaeter.getTime() + 1000))).toEqual({ uebernommen: 0, vorhanden: 3, meldungen: [] });
    expect([await zahlVon("bank_imports"), await zahlVon("import_batches")]).toEqual([importe, lieferungen]);
    expect((await u.abrufen(ZEILEN)).added).toBe(0);
    expect(await umsaetze()).toEqual(NACHHER);
    expect(await u.sql`select fetch_from::text, covered_to::text from psp_connections`).toEqual([{ fetch_from: "2026-11-10", covered_to: "2026-11-19" }]);
  });

  it("legt die Gutschrift nur einmal an, wenn das Nachholen zweimal gleichzeitig läuft", async () => {
    await u.stand(ZEILEN, [], undefined, importieren);
    const ergebnisse = await Promise.all([nachholen(), nachholen("2026-02-01"), nachholen("2026-03-01")]);
    expect(ergebnisse.reduce((summe, e) => summe + e.uebernommen, 0)).toBe(1);
    // Neben der Lieferung des Abrufs nur eine: Die beiden anderen warten und sehen die Gutschrift dann schon
    expect(await zahlVon("import_batches")).toBe(2);
    expect(await umsaetze()).toEqual(NACHHER);
  });

  it("schreibt das Nachholen mit Zeitraum und Zahl ins Abrufprotokoll", async () => {
    await u.stand(ZEILEN, [], undefined, importieren);
    await nachholen();
    const [lauf] = await u.sql`select anbieter, ausloeser, ergebnis, neue_umsaetze, meldung from abruf_laeufe order by gestartet_am desc limit 1`;
    expect(lauf).toEqual({
      anbieter: "paypal",
      ausloeser: "hand",
      ergebnis: "ok",
      neue_umsaetze: 1,
      meldung: "Bankgutschriften vom 01.01.2026 bis 19.11.2026 nachgeholt.",
    });
  });

  it("lässt Tage bis zum letzten Eintrag von Hand aus: Dort steht die Gutschrift schon ohne Kennung von PayPal", async () => {
    const eintrag = { id: crypto.randomUUID(), bookingDate: "2026-03-15", amount: 699, counterpartyName: "PayPal", purpose: "Gutschrift vom Girokonto" };
    await u.stand([...ZEILEN, am("2026-04-02", gutschrift("1234567890124"))], [], undefined, (bankAccountId) =>
      u.bank.umsatzEintragen(u.actor, { ...eintrag, bankAccountId }),
    );
    const ergebnis = await nachholen();
    expect(ergebnis).toMatchObject({ uebernommen: 1, vorhanden: 1 });
    expect(ergebnis.meldungen).toEqual([
      "2 Bankgutschriften bis 15.03.2026 ausgelassen: Bis zu diesem Tag hast du Umsätze von Hand eingetragen, und die gelten.",
    ]);
    expect((await umsaetze()).filter((zeile) => zeile.startsWith("GUT"))).toEqual(["GUT1234567890124 paypal-api", `GUT${NOV} paypal-api`]);
  });

  it("meldet eine Bankgutschrift in fremder Währung, ohne den Zeitraum offen zu nennen", async () => {
    await u.stand([...ZEILEN, am("2026-06-01", { ...gutschrift("1234567890125"), waehrung: "USD" })], [], undefined, importieren);
    const ergebnis = await nachholen();
    expect(ergebnis).toMatchObject({ uebernommen: 1, vorhanden: 2 });
    expect(ergebnis.meldungen).toEqual([expect.stringContaining("Währung USD, Haben übernimmt nur Euro. (GUT1234567890125)")]);
    expect(ergebnis.meldungen.join()).not.toContain("vollständig");
  });

  it("meldet eine Bankgutschrift mit unbekanntem Status und hält damit keinen Abrufstand an", async () => {
    await u.stand(ZEILEN, [], undefined, importieren);
    const vorher = await abrufstaende();
    u.lieferung.zeilen = [am("2026-03-15", gutschrift(MRZ)), am("2026-11-11", gutschrift("1234567890126", { status: "R" }))];
    const ergebnis = await nachholen();
    expect(ergebnis).toMatchObject({ uebernommen: 1, meldungen: [expect.stringContaining("Status R nicht bekannt")] });
    expect(ergebnis.meldungen.join()).not.toContain("vollständig");
    expect(await abrufstaende()).toEqual(vorher);
  });

  it("nimmt den Stand weiter von einer älteren Lieferung, die etwas offen ließ und keinen eigenen hat", async () => {
    await u.stand(ZEILEN, [], undefined, importieren);
    await u.sql`insert into import_batches (source_id, idempotency_key, fetch_id, part_index, part_last, coverage_from, coverage_to, blocking, open_from,
        fingerprint, bank_import_id, complete)
      select source_id, 'alt', 'alt', 0, true, '2026-10-20', '2026-11-21', 1, '2026-10-20', 'alt', bank_import_id, false from import_batches limit 1`;
    expect((await abrufstaende()).ausLieferungen).toEqual({ von: "2026-10-20", bis: "2026-10-19" });
  });

  it("lässt vor dem Stichtag auch dann nur Bankgutschriften durch, wenn die Lieferung mehr enthält", async () => {
    await u.stand(ZEILEN.slice(-2), []);
    u.lieferung.zeilen = ZEILEN;
    const { row, adapter, zugang, config } = (await u.psp.ladeVerbindung(await verbindungId()))!;
    const alles = await adapter.holen(zugang, config, { dateFrom: "2026-01-01", dateTo: "2026-11-19", accountId: row.accountId, now: spaeter });
    await lieferungSpeichern(u.actor, row, row.bankAccountId!, alles, { now: spaeter, art: "bankgutschriften" }, u.bank.bankgutschriftenSpeichern);
    expect(await umsaetze()).toEqual([`GUT${FEB} paypal-api`, `GUT${MRZ} paypal-api`, ...VORHER.slice(-2)]);
  });

  it("deckt für das Jahresarchiv keinen Tag ab: Umsätze der bisherigen Buchhaltung bleiben darin", async () => {
    const { legacyBankFile } = await import("../archiv/export-legacy-bank.ts");
    await leeren(u.sql)`truncate legacy_bank_transactions, lexoffice_imports cascade`;
    await u.stand([...ZEILEN, am("2026-10-15", gutschrift("1234567890127"))].slice(1), []);
    const [abruf] = await u.sql`insert into lexoffice_imports (source, status, progress) values ('sevdesk', 'fertig', '{}') returning id`;
    // 12.02. und 05.05. liegen zwischen den nachgeholten Gutschriften, der 10.11. im Abruf
    for (const tag of ["2026-02-12", "2026-05-05", "2026-11-10"])
      await u.sql`insert into legacy_bank_transactions (import_id, source, external_id, account_id, account_name, account_kind, currency, date, amount, status, purpose, raw)
        values (${abruf!.id}, 'sevdesk', ${tag}, '77', 'PayPal alt', 'paypal', 'EUR', ${tag}, -699, '100', 'Einkauf', '{}')`;
    const archiviert = async () => {
      const zeilen = new TextDecoder().decode((await legacyBankFile(2026))?.content as Uint8Array).split("\n");
      return zeilen.filter((zeile) => zeile.includes("Einkauf")).map((zeile) => zeile.split(";")[0]);
    };
    const vorher = await archiviert();
    expect(vorher).toHaveLength(2);
    expect(await nachholen()).toMatchObject({ uebernommen: 3 });
    expect(await archiviert()).toEqual(vorher);
  });

  it("ordnet danach wie jeder Abruf von selbst zu", async () => {
    const { testkunde, testrechnung } = await import("../auswertungen/test-automatik.ts");
    const eingang: Zeile = { id: "EINGANG0000000001", code: "T0006", betrag: "595.00", betreff: "Bestellung 4000123456" };
    await u.stand([eingang, am("2026-11-10", gutschrift(NOV))], []);
    await u.sql`update bank_accounts set auto_allocation_enabled = true where provider = 'paypal'`;
    await u.sql`update company set iban = 'DE89370400440532013000', telefon = '+49 941 1'`;
    await testrechnung(await testkunde(), { bestellnummer: "4000123456" });
    u.lieferung.zeilen = [am("2026-03-15", gutschrift(MRZ))];
    expect(await u.zuordnungen()).toBe(0);
    expect(await nachholen()).toMatchObject({ uebernommen: 1 });
    expect(await u.zuordnungen()).toBe(1);
  });

  it("lehnt einen Zeitraum ab, der sich nicht nachholen lässt, ohne PayPal zu fragen", async () => {
    await u.stand(ZEILEN, [], undefined, importieren);
    u.lieferung.anfragen.length = 0;
    await expect(nachholen("2026-03-02", "2026-03-01")).rejects.toThrow("„Bis“ liegt vor „Von“.");
    await expect(nachholen("2026-01-01", "2026-11-20")).rejects.toThrow("19.11.2026");
    await expect(nachholen(addDays("2026-11-20", -1091), "2026-11-01")).rejects.toThrow("letzten drei Jahre");
    expect(u.lieferung.anfragen).toEqual([]);
    expect(await umsaetze()).toEqual(VORHER);
  });

  it("braucht einen gelungenen Abruf mit Umsätzen und bietet das Nachholen sonst nicht an", async () => {
    const nachholbar = async () => (await u.psp.verbindungenUebersicht()).verbindungen[0]!.nachholbar;
    await u.stand(ZEILEN, [], undefined, importieren);
    expect(await nachholbar()).toEqual({ von: addDays((await import("../../today.ts")).today(), -1090), bis: "2026-11-19" });

    // Nach einem Fehler ist offen, wie weit das Konto abgerufen ist
    await u.sql`update psp_connections set last_error = 'Abruf fehlgeschlagen: Testfehler'`;
    expect(await nachholbar()).toBeNull();
    await expect(nachholen()).rejects.toThrow("erst nach einem gelungenen Abruf");

    // Ohne Umsatz aus dem Abruf gibt es keinen Stichtag; das Nachholen darf ihn nicht setzen
    await u.stand([], [], undefined, importieren);
    expect(await zahlVon("import_sources")).toBe(0);
    expect(await nachholbar()).toBeNull();
    u.lieferung.zeilen = ZEILEN;
    await expect(nachholen()).rejects.toThrow("erst nach einem gelungenen Abruf");
    const { row, adapter, zugang, config } = (await u.psp.ladeVerbindung(await verbindungId()))!;
    const fenster = { dateFrom: "2026-01-01", dateTo: "2026-11-19", accountId: row.accountId, now: spaeter };
    const lieferung = await adapter.bankgutschriften!.holen(zugang, config, fenster);
    const direkt = lieferungSpeichern(u.actor, row, row.bankAccountId!, lieferung, { now: spaeter, art: "bankgutschriften" }, u.bank.bankgutschriftenSpeichern);
    await expect(direkt).rejects.toThrow("erst nach einem gelungenen Abruf");
    expect(await zahlVon("import_sources")).toBe(0);

    // Stillgelegt: kein Abruf, auch nicht rückwirkend
    await u.stand(ZEILEN, [], undefined, importieren);
    await u.sql`update bank_accounts set closed_on = '2026-11-19' where provider = 'paypal'`;
    expect(await nachholbar()).toBeNull();
    await expect(nachholen()).rejects.toThrow("stillgelegt");
  });

  it("hält an, wenn PayPal eine schon übernommene Gutschrift mit anderem Betrag liefert, und zeigt den Konflikt wie ein Abruf", async () => {
    await u.stand(ZEILEN, [], undefined, importieren);
    u.lieferung.zeilen = [am("2026-03-15", gutschrift(MRZ)), am("2026-11-10", gutschrift(NOV, { betrag: "7.99" }))];
    await expect(nachholen()).rejects.toThrow("Konflikt mit schon übernommenen Umsätzen");
    expect(await umsaetze()).toEqual(VORHER);
    expect((await u.psp.verbindungenUebersicht()).verbindungen[0]!.konflikte).toHaveLength(1);
  });

  it("nennt den Fehler von PayPal und übernimmt dann nichts", async () => {
    await u.stand(ZEILEN, [], undefined, importieren);
    const vorher = await abrufstaende();
    u.lieferung.zeilen = [am("2026-03-15", gutschrift(MRZ, { betrag: "6.999" }))];
    await expect(nachholen()).rejects.toThrow("Abruf fehlgeschlagen: Unerwarteter Betrag bei PayPal");
    expect(await umsaetze()).toEqual(VORHER);
    expect(await abrufstaende()).toEqual(vorher);
  });
});
