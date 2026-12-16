import { gruppiereGebuehren } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("Zahlung und Gebühr eines Zahlungsdienstleisters in Liste und Zählern (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate write_offs, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', 'ist', 'SKR03')`;
  });

  /** `anzahl` Umsätze ohne Referenz neben der Auszahlung, wie viele Umsätze eines Monats */
  const masse = (betrag: number, anzahl: number, kennung = "masse") =>
    sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, purpose, dedup_hash)
      select bank_account_id, import_id, booking_date, 100, 'Masse', 'Verkauf', ${kennung} || '-' || g
      from bank_transactions, generate_series(1, ${anzahl}::int) g where amount = ${betrag}`;
  const sortierung = { feld: "datum", richtung: "ab" } as const;

  it("zählt Zahlung und Gebühr einer Bewegung einmal, wie die Liste sie in einer Zeile zeigt", async () => {
    const stripe = await bank.createProviderAccount(actor, { name: "Stripe", provider: "stripe" });
    const csv = [
      "balance_transaction_id,created_utc,available_on_utc,currency,gross,fee,net,reporting_category,description",
      "txn_1,2026-10-01 10:00:00,2026-10-08 00:00:00,eur,59.50,1.50,58.00,charge,Rechnung",
      "txn_2,2026-10-02 10:00:00,2026-10-09 00:00:00,eur,10.00,0.50,9.50,charge,Spende",
      "txn_3,2026-10-08 06:00:00,2026-10-08 00:00:00,eur,-67.50,0.00,-67.50,payout,STRIPE PAYOUT",
    ].join("\n");
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "stripe.csv" }, stripe.id);
    const zaehler = async () => (await bank.listAccounts()).find((a) => a.id === stripe.id)?.openCount;

    // Fünf Umsätze, drei Zeilen: zwei Zahlungen mit ihrer Gebühr und die Auszahlung
    expect(await zaehler()).toBe(3);
    // Der Zähler der Filterleiste zählt alle Zeilen der Liste ebenso
    expect((await bank.listAccounts()).find((a) => a.id === stripe.id)).toMatchObject({ transactionCount: 3, hasTransactions: true });
  }, 30_000);

  it("zählt die Treffer jenseits der Grenze der Liste nur, wenn die Liste voll ist, und nicht beim Filter „Vorschlag“", async () => {
    const stripe = await bank.createProviderAccount(actor, { name: "Stripe", provider: "stripe" });
    const csv = [
      "balance_transaction_id,created_utc,available_on_utc,currency,gross,fee,net,reporting_category,description",
      "txn_1,2026-10-01 10:00:00,2026-10-08 00:00:00,eur,59.50,1.50,58.00,charge,Rechnung",
      "txn_3,2026-10-08 06:00:00,2026-10-08 00:00:00,eur,-58.00,0.00,-58.00,payout,STRIPE PAYOUT",
    ].join("\n");
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "stripe.csv" }, stripe.id);
    const voll = bank.UMSATZ_LISTENLIMIT;

    expect(await bank.listenGrenze([stripe.id], "alle", "", 3)).toBeNull();
    // Erst mit mehr Treffern als die Liste fasst: 504 Umsätze, Zahlung und Gebühr zählen wie die geladenen je für sich
    await masse(-5800, 501);
    expect(await bank.listenGrenze([stripe.id], "alle", "", voll)).toEqual({ treffer: 504, partner: false });
    expect(await bank.listenGrenze([stripe.id], "offen", "Masse", voll)).toEqual({ treffer: 501, partner: false });
    expect(await bank.listenGrenze([stripe.id], "zugeordnet", "", voll)).toBeNull();
    expect(await bank.listenGrenze([stripe.id], "vorschlag", "", voll)).toEqual({ treffer: null, partner: false });
  }, 30_000);

  it("zählt an der Grenze Umsätze, nicht Zeilen: Zahlung und Gebühr einer Bewegung zählen zweimal, wie die geladenen (#1974)", async () => {
    const stripe = await bank.createProviderAccount(actor, { name: "Stripe", provider: "stripe" });
    const csv = [
      "balance_transaction_id,created_utc,available_on_utc,currency,gross,fee,net,reporting_category,description",
      "txn_1,2026-10-01 10:00:00,2026-10-08 00:00:00,eur,59.50,1.50,58.00,charge,Rechnung",
      "txn_2,2026-10-02 10:00:00,2026-10-09 00:00:00,eur,10.00,0.50,9.50,charge,Spende",
      "txn_3,2026-10-08 06:00:00,2026-10-08 00:00:00,eur,-67.50,0.00,-67.50,payout,STRIPE PAYOUT",
    ].join("\n");
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "stripe.csv" }, stripe.id);
    // 503 Umsätze in 501 Zeilen: zwei Zahlungen mit ihrer Gebühr, die Auszahlung und 498 weitere
    await masse(-6750, 498);
    const liste = await bank.umsatzauswahl([{ id: stripe.id, purpose: "zahlungsdienstleister" }], "alle", "", sortierung);
    // Die Grenze trifft das Paar vom 2. Oktober, sein zweiter Umsatz kommt dazu (#2248)
    expect(liste).toHaveLength(bank.UMSATZ_LISTENLIMIT + 1);
    // Unter der Grenze zählt die Filterleiste Zeilen, an der Grenze Umsätze wie der Satz unter der Liste
    expect((await bank.listAccounts()).find((a) => a.id === stripe.id)).toMatchObject({ transactionCount: 501, transactionTotal: 503 });
    expect(await bank.listenGrenze([stripe.id], "alle", "", liste.length)).toEqual({ treffer: 503, partner: true });
  }, 30_000);

  it("nennt bei genau 500 Treffern keine Grenze, ab 501 alle Treffer (#1974)", async () => {
    const stripe = await bank.createProviderAccount(actor, { name: "Stripe", provider: "stripe" });
    const csv = [
      "balance_transaction_id,created_utc,available_on_utc,currency,gross,fee,net,reporting_category,description",
      "txn_3,2026-10-08 06:00:00,2026-10-08 00:00:00,eur,-67.50,0.00,-67.50,payout,STRIPE PAYOUT",
    ].join("\n");
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "stripe.csv" }, stripe.id);
    const konto = [{ id: stripe.id, purpose: "zahlungsdienstleister" as const }];
    await masse(-6750, 499);
    const genau = await bank.umsatzauswahl(konto, "offen", "", sortierung);
    expect(genau).toHaveLength(500);
    expect(await bank.listenGrenze([stripe.id], "offen", "", genau.length)).toBeNull();

    await masse(-6750, 1, "noch-einer");
    const mehr = await bank.umsatzauswahl(konto, "offen", "", sortierung);
    expect(mehr).toHaveLength(500);
    expect(await bank.listenGrenze([stripe.id], "offen", "", mehr.length)).toEqual({ treffer: 501, partner: false });
  }, 30_000);

  it("fasst an der Grenze auf einem Bankkonto nichts zusammen, auch wenn eine Referenz wie die einer Gebühr endet (#1974)", async () => {
    const konto = await bank.createAccount(actor, { name: "Geschäftskonto", iban: "DE02120300000000202051" });
    const [einfuhr] = await sql<{ id: string }[]>`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${konto.id}, 'konto.csv', 'konto', 'csv', 502, 0) returning id`;
    await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, purpose, bank_reference, dedup_hash)
      values (${konto.id}, ${einfuhr!.id}, '2026-10-01', 5950, 'Kunde', 'Rechnung', 'r-1', 'r-1'),
             (${konto.id}, ${einfuhr!.id}, '2026-10-01', -150, 'Bank', 'Entgelt', 'r-1-gebuehr', 'r-1-gebuehr')`;
    await masse(5950, 500);

    // Wie die Liste (gruppiereGebuehren nur für Zahlungsdienstleister) bleiben beide eigene Zeilen
    expect(await bank.listenGrenze([konto.id], "alle", "", bank.UMSATZ_LISTENLIMIT)).toEqual({ treffer: 502, partner: false });
    // Der Zähler an der Grenze zählt alle Umsätze des Kontos
    expect((await bank.listAccounts()).find((a) => a.id === konto.id)).toMatchObject({ transactionCount: 502, transactionTotal: 502 });
  }, 30_000);

  /**
   * `anzahl` Zahlungen mit Gebühr an aufeinanderfolgenden Tagen ab 2025 und eine Auszahlung; die Namen der Kunden in
   * anderer Reihenfolge als Datum und Betrag
   */
  const stripeMitPaaren = async (anzahl: number, kunde = (i: number) => `Kunde ${String((i * 37) % 1024).padStart(4, "0")}`) => {
    const stripe = await bank.createProviderAccount(actor, { name: "Stripe", provider: "stripe" });
    const tag = (i: number) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
    const zahlungen = Array.from(
      { length: anzahl },
      (_, i) => `txn_${i},${tag(i)} 10:00:00,${tag(i)} 12:00:00,eur,${100 + i}.00,1.50,${98 + i}.50,charge,${kunde(i)}`,
    );
    const csv = [
      "balance_transaction_id,created_utc,available_on_utc,currency,gross,fee,net,reporting_category,description",
      ...zahlungen,
      "payout_1,2027-12-30 06:00:00,2027-12-30 08:00:00,eur,-9999.00,0.00,-9999.00,payout,STRIPE PAYOUT",
    ].join("\n");
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "stripe.csv" }, stripe.id);
    return stripe;
  };

  /** Zeilen der Liste wie auf der Bankseite: Zahlung und Gebühr ganz offen in einer Zeile, sonst je eine */
  const zeilen = <T extends { id: string; bankAccountId: string; bankReference: string | null; amount: number; open: number }>(liste: T[], kontoId: string) =>
    gruppiereGebuehren(liste, new Set([kontoId]));

  it("zeigt an der Grenze jede Zahlung mit ihrer Gebühr, in jeder Sortierung, nie eine leere Liste (#2248)", async () => {
    const stripe = await stripeMitPaaren(510);
    const konto = [{ id: stripe.id, purpose: "zahlungsdienstleister" as const }];
    for (const filter of ["alle", "offen"] as const)
      for (const feld of bank.UMSATZ_SORTIERFELDER)
        for (const richtung of bank.SORTIERRICHTUNGEN) {
          const fall = `${filter} ${feld} ${richtung}`;
          const liste = await bank.umsatzauswahl(konto, filter, "", { feld, richtung });
          const gezeigt = zeilen(liste, stripe.id);
          // Außer der Auszahlung steht jede Zeile mit ihrem Partner: keine Gebühr ohne Zahlung, keine Zahlung ohne Gebühr
          expect(
            gezeigt.filter((z) => z.gebuehr === null).map((z) => z.umsatz.bankReference),
            fall,
          ).toEqual(gezeigt.some((z) => z.umsatz.bankReference === "payout_1") ? ["payout_1"] : []);
          expect(gezeigt.length, fall).toBeGreaterThanOrEqual(bank.UMSATZ_LISTENLIMIT / 2);
          // Satz und Zähler zählen die gezeigten Umsätze von allen 1.021
          expect(await bank.listenGrenze([stripe.id], filter, "", liste.length), fall).toEqual({
            treffer: 1021,
            partner: liste.length > bank.UMSATZ_LISTENLIMIT,
          });
        }
    expect((await bank.listAccounts()).find((a) => a.id === stripe.id)).toMatchObject({ transactionCount: 511, transactionTotal: 1021 });
  }, 300_000);

  /** Rang des Status in der Sortierung (DRINGLICHKEIT in umsatzliste.ts), für die Hinweise dieser Tests */
  const rang: Record<string, number> = { belegFehlt: 5, vorschlag: 4, offen: 3, teilweise: 2, zugeordnet: 1, verrechnet: 0 };
  /** Sortierschlüssel eines Umsatzes; eine Zeile aus Zahlung und Gebühr sortiert nach der Zahlung */
  const schluessel = (
    feld: (typeof bank.UMSATZ_SORTIERFELDER)[number],
    u: { amount: number; bookingDate: string; counterpartyName: string | null; hint: string },
  ): number | string =>
    feld === "betrag"
      ? u.amount
      : feld === "datum"
        ? u.bookingDate
        : feld === "gegenpartei"
          ? (u.counterpartyName ?? "").trim().toLowerCase()
          : (rang[u.hint] ?? Number.NaN);

  it("ordnet die Zeilen an der Grenze in jeder Sortierung nach ihrer Zahlung, wie unter der Grenze (#2248)", async () => {
    const stripe = await stripeMitPaaren(510);
    const konto = [{ id: stripe.id, purpose: "zahlungsdienstleister" as const }];
    for (const filter of ["alle", "offen"] as const)
      for (const feld of bank.UMSATZ_SORTIERFELDER)
        for (const richtung of bank.SORTIERRICHTUNGEN) {
          const liste = await bank.umsatzauswahl(konto, filter, "", { feld, richtung });
          const werte = zeilen(liste, stripe.id).map((z) => schluessel(feld, z.umsatz));
          const falsch = werte.findIndex((w, i) => i > 0 && (richtung === "auf" ? werte[i - 1]! > w : werte[i - 1]! < w));
          expect.soft(falsch, `${filter} ${feld} ${richtung}: ${werte.slice(Math.max(falsch - 1, 0), falsch + 1).join(" vor ")}`).toBe(-1);
        }
  }, 300_000);

  it("hängt nachgeladene Zahlungen in der Sortierung hinter die geladenen Umsätze (#2248)", async () => {
    const stripe = await stripeMitPaaren(510);
    const konto = [{ id: stripe.id, purpose: "zahlungsdienstleister" as const }];
    // Betrag aufsteigend: Die 500 kleinsten Umsätze sind die Auszahlung und 499 Gebühren, ihre Zahlungen liegen hinter der Grenze
    const sortierung = { feld: "betrag", richtung: "auf" } as const;
    const geladen = (await bank.listTransactions(stripe.id, "alle", "", sortierung)).map((t) => t.id);
    const liste = await bank.umsatzauswahl(konto, "alle", "", sortierung);
    expect(liste).toHaveLength(999);
    expect(liste.slice(0, bank.UMSATZ_LISTENLIMIT).map((t) => t.id)).toEqual(geladen);
    // Dahinter die Zahlungen der geladenen Gebühren, aufsteigend; die 11 kleinsten Zahlungen haben ihre Gebühr hinter der Grenze
    const nachgeladen = liste.slice(bank.UMSATZ_LISTENLIMIT);
    expect(nachgeladen.map((t) => t.amount)).toEqual(Array.from({ length: 499 }, (_, i) => (111 + i) * 100));
    expect(zeilen(liste, stripe.id).map((z) => z.umsatz.amount)).toEqual([-999900, ...nachgeladen.map((t) => t.amount)]);
    expect(await bank.listenGrenze([stripe.id], "alle", "", liste.length)).toEqual({ treffer: 1021, partner: true });
  }, 120_000);

  it("holt in „Alle Konten“ nur Partner auf Konten von Zahlungsdienstleistern und nur, wenn sie zur Suche passen (#2248)", async () => {
    const stripe = await stripeMitPaaren(510);
    const konto = await bank.createAccount(actor, { name: "Geschäftskonto", iban: "DE02120300000000202051" });
    const [einfuhr] = await sql<{ id: string }[]>`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${konto.id}, 'konto.csv', 'konto', 'csv', 2, 0) returning id`;
    // Auf dem Bankkonto endet eine Referenz wie die einer Gebühr: Die „Zahlung“ dazu liegt hinter der Grenze und bleibt dort
    await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, purpose, bank_reference, dedup_hash)
      values (${konto.id}, ${einfuhr!.id}, '2026-10-01', 5000000, 'Kunde Bank', 'Rechnung', 'r-1', 'r-1'),
             (${konto.id}, ${einfuhr!.id}, '2026-10-01', -100, 'Kunde Bank', 'Entgelt', 'r-1-gebuehr', 'r-1-gebuehr')`;
    const konten = [
      { id: stripe.id, purpose: "zahlungsdienstleister" as const },
      { id: konto.id, purpose: "geschaeft" as const },
    ];
    // „Kunde“ trifft die Zahlungen, nicht die Gebühren („Stripe“, „Gebühr · txn_…“)
    const liste = await bank.umsatzauswahl(konten, "alle", "Kunde", { feld: "betrag", richtung: "auf" });
    expect(liste).toHaveLength(bank.UMSATZ_LISTENLIMIT);
    expect(liste[0]?.bankReference).toBe("r-1-gebuehr");
    expect(liste.some((t) => t.bankReference === "r-1")).toBe(false);
    expect(liste.filter((t) => t.amount < 0)).toHaveLength(1);
    expect(await bank.listenGrenze([stripe.id, konto.id], "alle", "Kunde", liste.length)).toEqual({ treffer: 512, partner: false });
  }, 120_000);

  it("ergänzt im Filter „Vorschlag“ an der Grenze den Partner, wenn auch er einen Vorschlag hat (#2248)", async () => {
    // Alle Zahlungen vom selben Kunden, damit sie aus den gebuchten einen Vorschlag lernen
    const stripe = await stripeMitPaaren(512, () => "Kunde");
    const konto = [{ id: stripe.id, purpose: "zahlungsdienstleister" as const }];
    // Je zwei Zahlungen und Gebühren gebucht: Die übrigen bekommen daraus einen Vorschlag (gelernt von der Gegenpartei)
    const gebucht = await sql<{ id: string; amount: number }[]>`select id, amount from bank_transactions
      where bank_reference in ('txn_510', 'txn_511', 'txn_510-gebuehr', 'txn_511-gebuehr')`;
    for (const t of gebucht) await bank.allocate(actor, { kind: t.amount > 0 ? "privat" : "gebuehren", transactionId: t.id, amount: t.amount });
    for (const richtung of bank.SORTIERRICHTUNGEN) {
      const liste = await bank.umsatzauswahl(konto, "vorschlag", "", { feld: "betrag", richtung });
      expect(liste.every((t) => t.hint === "vorschlag")).toBe(true);
      expect(
        zeilen(liste, stripe.id)
          .filter((z) => z.gebuehr === null)
          .map((z) => z.umsatz.bankReference),
        richtung,
      ).toEqual(liste.some((t) => t.bankReference === "payout_1") ? ["payout_1"] : []);
    }
  }, 120_000);

  it("lässt im Filter „Vorschlag“ an der Grenze den Partner ohne eigenen Vorschlag weg (#2248)", async () => {
    // Die Kunden heißen verschieden, ihre Zahlungen bleiben ohne Vorschlag; die Gebühren („Stripe“) lernen aus zwei gebuchten
    const stripe = await stripeMitPaaren(512);
    const konto = [{ id: stripe.id, purpose: "zahlungsdienstleister" as const }];
    const gebucht = await sql<{ id: string; amount: number }[]>`select id, amount from bank_transactions
      where bank_reference in ('txn_510-gebuehr', 'txn_511-gebuehr')`;
    for (const t of gebucht) await bank.allocate(actor, { kind: "gebuehren", transactionId: t.id, amount: t.amount });
    for (const richtung of bank.SORTIERRICHTUNGEN) {
      const liste = await bank.umsatzauswahl(konto, "vorschlag", "", { feld: "betrag", richtung });
      // 510 Gebühren und die Auszahlung haben einen Vorschlag, die Zahlungen nicht: Sie kommen auch an der Grenze nicht dazu
      expect(
        liste.filter((t) => t.hint !== "vorschlag").map((t) => t.bankReference),
        richtung,
      ).toEqual([]);
      expect(liste, richtung).toHaveLength(bank.UMSATZ_LISTENLIMIT);
      expect(await bank.listenGrenze([stripe.id], "vorschlag", "", liste.length), richtung).toEqual({ treffer: null, partner: false });
    }
  }, 120_000);

  it("meldet im Filter „Vorschlag“ nachgeladene Partner an die Grenze, damit der Satz nicht „die ersten“ sagt (#2248)", async () => {
    const stripe = await stripeMitPaaren(512, () => "Kunde");
    const konto = [{ id: stripe.id, purpose: "zahlungsdienstleister" as const }];
    const gebucht = await sql<{ id: string; amount: number }[]>`select id, amount from bank_transactions
      where bank_reference in ('txn_510', 'txn_511', 'txn_510-gebuehr', 'txn_511-gebuehr')`;
    for (const t of gebucht) await bank.allocate(actor, { kind: t.amount > 0 ? "privat" : "gebuehren", transactionId: t.id, amount: t.amount });
    // Nach Betrag aufsteigend stehen die Gebühren vorn, ihre Zahlungen mit Vorschlag kommen an der Grenze dazu
    const liste = await bank.umsatzauswahl(konto, "vorschlag", "", { feld: "betrag", richtung: "auf" });
    expect(liste.length).toBeGreaterThan(bank.UMSATZ_LISTENLIMIT);
    expect(await bank.listenGrenze([stripe.id], "vorschlag", "", liste.length)).toEqual({ treffer: null, partner: true });
  }, 120_000);
});
