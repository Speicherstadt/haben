import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { testfirma, testkunde, testrechnung } from "../auswertungen/test-automatik.ts";
import { dkbCsv, paypalCsv } from "./test-auszuege.ts";

/*
 * Was für die Zuordnung ohne Klick am Bankkonto und beim Zahlungsdienstleister gleich gilt: Eine schon zurückgeholte
 * Zahlung bezahlt keine Rechnung, und von zwei Zahlungen zählt die erste.
 */

/** Umsatz mit 595,00 €, dem Bruttobetrag von `testrechnung`; negativ als Rückbuchung */
interface Bewegung {
  tag: string;
  text: string;
  name?: string;
  betrag?: string;
  /** Nur am Bankkonto, ein Zahlungsdienstleister nennt keine; ohne Angabe die des Kunden */
  iban?: string;
}

const deutsch = (tag: string) => tag.slice(2).split("-").toReversed().join(".");

const KONTEN = {
  Bankkonto: (zeilen: Bewegung[]) =>
    dkbCsv(zeilen.map(({ tag, text, name = "Erika Beispiel", betrag = "595.00", iban }) => [deutsch(tag), name, text, betrag.replace(".", ","), iban])),
  Zahlungsdienstleister: (zeilen: Bewegung[]) =>
    paypalCsv(
      zeilen.map(({ tag, text, name, betrag = "595.00" }, i) => ({
        tag,
        betreff: text,
        brutto: betrag,
        kennung: `9XY12345AB67890${i}${tag.slice(8)}`,
        ...(name ? { name } : {}),
        ...(betrag.startsWith("-") ? { art: "Payment reversal" } : {}),
      })),
    ),
};

describe.skipIf(!testDatabaseUrl)("Zuordnung ohne Klick, an beiden Kontoarten gleich (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let auto: typeof import("./auto-zuordnung.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    auto = await import("./auto-zuordnung.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(...art: [kontenrahmen?: "SKR03" | "SKR04", versteuerung?: "ist" | "soll"]) {
    await leeren(sql)`truncate import_movements, import_batches, import_sources, bank_transactions, bank_imports, bank_accounts cascade`;
    await testfirma(sql, ...art);
    return testkunde();
  }

  async function konto(art: keyof typeof KONTEN) {
    if (art === "Bankkonto") {
      const [row] = await sql<{ id: string }[]>`
        insert into bank_accounts (name, iban, auto_allocation_enabled) values ('Geschäftskonto', 'DE12120300001234567890', true) returning id`;
      return row!.id;
    }
    const { id, name } = await bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal" });
    await bank.updateAccount(actor, { id, name, autoAllocationEnabled: true });
    return id;
  }

  /** Die Zuordnungen mit dem Buchungstag ihres Umsatzes */
  const gebucht = async () =>
    (
      await sql<{ tag: string; invoice_id: string }[]>`
        select t.booking_date::text as tag, a.invoice_id from allocations a join bank_transactions t on t.id = a.transaction_id order by a.created_at`
    ).map((z) => [z.tag, z.invoice_id]);

  describe.each(["Bankkonto", "Zahlungsdienstleister"] as const)("%s", (art) => {
    it.each<[string, Omit<Bewegung, "tag">]>([
      ["mit der Rechnungsnummer", { text: "Rücklastschrift Rechnung NUMMER", name: "Musterbank", iban: "" }],
      ["mit dem Namen des Zahlers", { text: "Rückgabe mangels Deckung", name: "erika beispiel", iban: "" }],
    ])("eine Zahlung, die das Konto schon zurückgebucht hat, bezahlt die Rechnung nicht: %s", async (_fall, abgang) => {
      const r = await testrechnung(await firma());
      const kontoId = await konto(art);
      await bank.importStatement(
        actor,
        KONTEN[art]([
          { tag: "2026-10-06", text: `Rechnung ${r.number}` },
          { ...abgang, tag: "2026-10-07", text: abgang.text.replace("NUMMER", r.number!), betrag: "-595.00" },
        ]),
        kontoId,
      );
      expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [] });
      expect(await gebucht()).toEqual([]);
    });

    it("ein Abgang über denselben Betrag ohne Bezug hält die Zuordnung nicht auf", async () => {
      const r = await testrechnung(await firma());
      await bank.importStatement(
        actor,
        KONTEN[art]([
          { tag: "2026-10-06", text: `Rechnung ${r.number}` },
          { tag: "2026-10-07", text: "Rechnung 4711-2026", name: "Bruno Muster", betrag: "-595.00", iban: "DE75512108001245126199" },
        ]),
        await konto(art),
      );
      expect(await gebucht()).toEqual([["2026-10-06", r.id]]);
    });

    it("nach der Rückbuchung bezahlt die nächste Zahlung die Rechnung", async () => {
      const r = await testrechnung(await firma());
      const text = `Rechnung ${r.number}`;
      await bank.importStatement(
        actor,
        KONTEN[art]([
          { tag: "2026-10-05", text },
          { tag: "2026-10-06", text, betrag: "-595.00" },
          { tag: "2026-10-07", text },
        ]),
        await konto(art),
      );
      expect(await gebucht()).toEqual([["2026-10-07", r.id]]);
    });

    it("von zwei Zahlungen derselben Rechnung zählt die erste, die Umsatzsteuer bei Ist also in ihrem Monat", async () => {
      const r = await testrechnung(await firma("SKR03", "ist"));
      const text = `Rechnung ${r.number}`;
      await bank.importStatement(
        actor,
        KONTEN[art]([
          { tag: "2026-09-30", text },
          { tag: "2026-10-07", text },
        ]),
        await konto(art),
      );
      expect(await gebucht()).toEqual([["2026-09-30", r.id]]);
    });

    it("liegt die erste Zahlung in einem gemeldeten Monat, bezahlt auch die doppelte die Rechnung nicht", async () => {
      const r = await testrechnung(await firma());
      await sql`insert into vat_returns (year, month, status, kz81, kz86, kz66, kz83, sent_at) values (2026, 9, 'sent', 0, 0, 0, 0, now())`;
      const kontoId = await konto(art);
      const text = `Rechnung ${r.number}`;
      await bank.importStatement(
        actor,
        KONTEN[art]([
          { tag: "2026-09-30", text },
          { tag: "2026-10-07", text },
        ]),
        kontoId,
      );
      expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [expect.stringContaining("vom 30.09.2026 bleibt ein Vorschlag")] });
      expect(await gebucht()).toEqual([]);
    });
  });

  it("am Bankkonto bucht die Bestellnummer allein nicht", async () => {
    await testrechnung(await firma(), { bestellnummer: "4000123456" });
    const kontoId = await konto("Bankkonto");
    expect((await bank.importStatement(actor, KONTEN.Bankkonto([{ tag: "2026-10-06", text: "Bestellung 4000123456" }]), kontoId)).added).toBe(1);
    expect(await gebucht()).toEqual([]);
  });
});
