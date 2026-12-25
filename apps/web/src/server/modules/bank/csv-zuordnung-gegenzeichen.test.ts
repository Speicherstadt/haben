import { describe, expect, it } from "vitest";
import { type BankCsvMapping, initialMapping, readBankCsv, withDedupHashes } from "@haben/import";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, firma, umgebung } from "../auswertungen/test-korrektur-ausbuchung.ts";

/*
 * Wer Richtung oder Vorzeichen erst nach einem Import richtig einstellt, hätte jeden betroffenen Umsatz zweimal im Konto,
 * einmal als Eingang und einmal als Ausgang (#521). Haben lehnt das ab, bis die Person es bestätigt. Der Ausweg aus
 * docs/bank-spaltenzuordnung.md (Konto ausschließen, neu anlegen, noch einmal importieren) wird hier nachgestellt.
 */

const datei = (zeilen: string[], filename = "karte.csv") => ({ bytes: new TextEncoder().encode(`Datum;Betrag;S/H;Zweck\n${zeilen.join("\n")}\n`), filename });
/** Drei gleiche Ausgaben, dazwischen ein gleicher Eingang, und ein Eingang für sich */
const KARTE = datei([
  "01.10.2026;5,00;S;Kaffee",
  "01.10.2026;5,00;S;Kaffee",
  "02.10.2026;6,00;H;Erstattung",
  "01.10.2026;5,00;S;Kaffee",
  "01.10.2026;5,00;H;Kaffee",
]);
const IBAN = "DE02120300000000202051";

function vorschlag(d = KARTE): BankCsvMapping {
  const csv = readBankCsv(d.bytes);
  if ("error" in csv) throw new Error(csv.error);
  return initialMapping(csv.records, null).mapping;
}
const RICHTIG = vorschlag();
const FALSCH: BankCsvMapping = { ...RICHTIG, columns: { ...RICHTIG.columns, direction: null } };

describe.skipIf(!testDatabaseUrl)("Umsätze mit umgekehrtem Vorzeichen noch einmal importieren (Postgres, #521)", () => {
  const u = umgebung();
  const modul = () => import("./csv-zuordnung.ts");
  const importieren = async (konto: string, mapping: BankCsvMapping, d = KARTE, umgekehrteErlaubt?: boolean) =>
    (await modul()).importCsvZuordnung(actor, d, { accountId: konto, headerRow: 0, mapping, umgekehrteErlaubt });
  const betraege = async (konto: string) =>
    (await u.sql`select amount from bank_transactions where bank_account_id = ${konto} order by amount`).map((t) => Number(t.amount));
  const karte = (extra: Record<string, unknown> = {}) => u.bank.createAccount(actor, { name: "Firmenkarte", purpose: "kreditkarte", ...extra });

  it("lehnt ab, nennt die Zahl genau und speichert weder Umsätze noch Zuordnung", async () => {
    const k = await karte();
    await importieren(k.id, FALSCH);
    const fehler = await importieren(k.id, RICHTIG).catch((e: unknown) => e);
    expect(fehler).toBeInstanceOf(u.bank.UmgekehrteUmsaetzeError);
    expect(fehler).toMatchObject({
      anzahl: 3,
      message: expect.stringMatching(/^karte\.csv: Nichts importiert\. 3 Umsätze stehen am selben Tag mit umgekehrtem Vorzeichen schon im Konto/),
    });
    expect(await betraege(k.id)).toEqual([500, 500, 500, 500, 600]);
    expect((await u.sql`select csv_mapping from bank_accounts where id = ${k.id}`)[0]!.csv_mapping.columns.direction).toBeNull();
    expect(await u.sql`select 1 from bank_imports where bank_account_id = ${k.id}`).toHaveLength(1);
  });

  it("importiert nach der Bestätigung und fragt bei derselben Datei nicht noch einmal", async () => {
    const k = await karte();
    await importieren(k.id, FALSCH);
    expect(await importieren(k.id, RICHTIG, KARTE, true)).toMatchObject({ added: 3, skipped: 2, zuordnungGespeichert: true });
    expect(await betraege(k.id)).toEqual([-500, -500, -500, 500, 500, 500, 500, 600]);
    expect(await importieren(k.id, RICHTIG)).toMatchObject({ added: 0, skipped: 5 });
    expect(await (await modul()).importStatementFile(actor, KARTE, k.id)).toMatchObject({ added: 0, skipped: 5 });
  });

  it("gilt auch für „Vorzeichen umkehren“", async () => {
    const k = await karte();
    await importieren(k.id, FALSCH);
    await expect(importieren(k.id, { ...FALSCH, invertSign: true })).rejects.toMatchObject({ anzahl: 5 });
  });

  it("greift auch ohne Dialog, wenn die geänderte Zuordnung schon am Konto steht und eine alte Datei noch einmal kommt", async () => {
    const k = await karte();
    await importieren(k.id, FALSCH);
    const november = datei(["03.11.2026;9,00;S;Papier"], "november.csv");
    expect(await importieren(k.id, RICHTIG, november)).toMatchObject({ added: 1, zuordnungGespeichert: true });
    const { importStatementFile } = await modul();
    // Als UnbekannteCsvError bietet die Meldung die Spaltenzuordnung an; dort lässt sich der Import bestätigen
    await expect(importStatementFile(actor, KARTE, k.id)).rejects.toBeInstanceOf(u.bank.UnbekannteCsvError);
    await expect(importStatementFile(actor, KARTE, k.id)).rejects.toMatchObject({ anzahl: 3 });
    expect(await betraege(k.id)).toHaveLength(6);
  });

  it("hält Kauf und Erstattung am selben Tag nicht für dasselbe, solange die Datei beide enthält", async () => {
    const k = await karte();
    const vormittag = datei(["01.10.2026;5,00;S;Kaffee"]);
    const abend = datei(["01.10.2026;5,00;S;Kaffee", "01.10.2026;5,00;H;Kaffee"]);
    await importieren(k.id, RICHTIG, vormittag);
    expect(await importieren(k.id, RICHTIG, abend)).toMatchObject({ added: 1, skipped: 1 });
    // Fehlt der Kauf in der zweiten Datei, sieht Haben den Unterschied nicht und fragt
    const nurErstattung = datei(["02.10.2026;7,00;S;Tasse"]);
    await importieren(k.id, RICHTIG, nurErstattung);
    await expect(importieren(k.id, RICHTIG, datei(["02.10.2026;7,00;H;Tasse"]))).rejects.toMatchObject({ anzahl: 1 });
  });

  it("anderer Tag, Text oder Betrag oder ein anderes Konto stören nicht", async () => {
    const k = await karte();
    await importieren(k.id, RICHTIG, datei(["01.10.2026;5,00;H;Kaffee"]));
    expect(await importieren(k.id, RICHTIG, datei(["02.10.2026;5,00;S;Kaffee", "01.10.2026;5,01;S;Kaffee", "01.10.2026;5,00;S;Tee"]))).toMatchObject({
      added: 3,
    });
    const zweite = await karte({ name: "Zweite" });
    expect(await importieren(zweite.id, RICHTIG, datei(["01.10.2026;5,00;S;Kaffee"]))).toMatchObject({ added: 1 });
  });

  it("zählt nur, was wirklich ins Konto käme: Nach dem Abrufstichtag ausgelassene Zeilen lösen nichts aus", async () => {
    await u.bank.addExternalSource(actor, { accountId: u.kontoId, provider: "test-provider", externalAccountId: "bank", cutoverDate: "2026-10-01" });
    // Nach dem Stichtag liefert die Quelle: denselben Umsatz als Eingang
    const eingang = withDedupHashes([{ index: 0, bookingDate: "2026-10-04", amount: 500, currency: "EUR", counterpartyName: "", purpose: "Kaffee" }])[0]!;
    const [importiert] = await u.sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${u.kontoId}, 'quelle', ${"e".repeat(64)}, 'api', 1, 0) returning id`;
    await u.sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, purpose, dedup_hash)
      values (${u.kontoId}, ${importiert!.id}, '2026-10-04', 500, '', 'Kaffee', ${eingang.dedupHash})`;
    const d = datei(["30.09.2026;1,00;S;Tee", "04.10.2026;5,00;S;Kaffee"]);
    expect(await importieren(u.kontoId, RICHTIG, d)).toMatchObject({ added: 1, abrufAusgelassen: { anzahl: 1 } });
  });

  describe("Ausweg: Konto ausschließen, neu anlegen, noch einmal importieren", () => {
    const buchen = async (kontoId: string, amount: number) => {
      const [t] = await u.sql`select id from bank_transactions where bank_account_id = ${kontoId} and amount = ${amount} limit 1`;
      await u.bank.allocate(actor, { kind: "privat", transactionId: t!.id, amount });
    };
    const aufheben = async (kontoId: string) => {
      const [z] = await u.sql`select a.id from allocations a join bank_transactions t on t.id = a.transaction_id where t.bank_account_id = ${kontoId}`;
      await u.bank.reverseAllocation(actor, z!.id);
    };
    const saldo = async (konto: string) =>
      Number((await u.sql`select coalesce(sum(debit - credit), 0)::int as saldo from journal_lines where account = ${konto}`)[0]!.saldo);

    it.each([
      ["SKR03", "soll", "1361", "1362"],
      ["SKR04", "ist", "1461", "1462"],
    ] as const)("%s, %s: Zuordnungen aufheben, ausschließen; die neue Karte bekommt das nächste Verrechnungskonto", async (kr, versteuerung, alt, neu) => {
      await firma(u, { kontenrahmen: kr, versteuerung });
      const a = await karte();
      await importieren(a.id, FALSCH);
      await buchen(a.id, 500);
      await expect(u.bank.excludeAccount(actor, a.id)).rejects.toThrow("noch zugeordnet");
      await aufheben(a.id);
      await u.bank.excludeAccount(actor, a.id);

      const b = await karte();
      expect(await importieren(b.id, RICHTIG)).toMatchObject({ added: 5, skipped: 0 });
      expect(await betraege(b.id)).toEqual([-500, -500, -500, 500, 600]);
      await buchen(b.id, -500);
      expect([await saldo(alt), await saldo(neu)]).toEqual([0, -500]);
      expect((await u.bank.listAccounts()).filter((k) => k.name === "Firmenkarte").map((k) => k.id)).toEqual([b.id]);
    });

    it.each([
      ["SKR03", "ist", "1730"],
      ["SKR04", "soll", "3610"],
    ] as const)(
      "%s, %s: Die Kreditkartenabrechnung %s gibt man vor dem Ausschließen frei; nach einer Buchung geht das nicht mehr",
      async (kr, versteuerung, konto) => {
        await firma(u, { kontenrahmen: kr, versteuerung });
        const a = await karte({ cardClearingAccount: true });
        await importieren(a.id, FALSCH);
        await u.bank.excludeAccount(actor, a.id);
        await expect(karte({ cardClearingAccount: true })).rejects.toThrow(`Auf die Kreditkartenabrechnung ${konto} bucht schon das Konto „Firmenkarte“.`);

        await u.bank.includeAccount(actor, a.id);
        await u.bank.updateAccount(actor, { id: a.id, name: "Firmenkarte", purpose: "kreditkarte", cardClearingAccount: false });
        await u.bank.excludeAccount(actor, a.id);
        const b = await karte({ cardClearingAccount: true });
        expect(await importieren(b.id, RICHTIG)).toMatchObject({ added: 5 });
        await buchen(b.id, -500);
        expect(await saldo(konto)).toBe(-500);

        // Auch eine aufgehobene Zuordnung hält das Konto fest: Die dritte Karte bekommt ein Verrechnungskonto
        await aufheben(b.id);
        await expect(u.bank.updateAccount(actor, { id: b.id, name: "Firmenkarte", purpose: "kreditkarte", cardClearingAccount: false })).rejects.toThrow(
          /nur, solange kein Umsatz zugeordnet ist/,
        );
        await u.bank.excludeAccount(actor, b.id);
        await expect(karte({ cardClearingAccount: true })).rejects.toThrow("bucht schon das Konto");
        expect((await karte()).ledgerIndex).toBe(2);
      },
    );

    it("eine Karte mit IBAN legt man ohne IBAN neu an; ein Bankkonto braucht seine IBAN und lässt sich so nicht ersetzen", async () => {
      const alt = await karte({ iban: IBAN });
      await importieren(alt.id, FALSCH);
      await u.bank.excludeAccount(actor, alt.id);
      await expect(karte({ iban: IBAN })).rejects.toThrow("mit dieser IBAN ist ausgeschlossen");
      const neu = await karte();
      expect(await importieren(neu.id, RICHTIG)).toMatchObject({ added: 5 });
      await expect(u.bank.updateAccount(actor, { id: neu.id, name: "Firmenkarte", iban: IBAN })).rejects.toThrow(/IBAN/);
      await expect(u.bank.createAccount(actor, { name: "Bank", iban: IBAN })).rejects.toThrow("mit dieser IBAN ist ausgeschlossen");
    });
  });
});
