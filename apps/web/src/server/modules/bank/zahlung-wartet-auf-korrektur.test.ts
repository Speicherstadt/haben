import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, firma, korrekturEntwurf, rechnung, umgebung, umsatz } from "../auswertungen/test-korrektur-ausbuchung.ts";
import { neuerSatz } from "../auswertungen/test-neuer-satz.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { ZAHLUNG } from "../auswertungen/test-zahlung-korrektur.ts";

describe.skipIf(!testDatabaseUrl)("Zahlung wartet auf eine Korrektur (Postgres, #3962)", () => {
  const u = umgebung();
  const { kennzahlen, einnahmen, genannt } = neuerSatz(u);

  it.each(["bank", "kasse"])(
    "%s: auch in der EÜR gilt die beim Buchen bereits festgeschriebene Korrektur",
    async (weg) => {
      await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
      const { id } = await rechnung(u, [
        { netto: 100_000, satz: 1900 },
        { netto: 10_000, satz: 700 },
      ]);
      const entwurf = await korrekturEntwurf(u, id, [{ netto: -5_000, satz: 700 }], { datum: "2026-09-10" });
      const daten = { invoiceId: id, date: "2026-09-11", amount: ZAHLUNG };
      const transactionId = weg === "bank" ? await umsatz(u, ZAHLUNG, daten.date) : "";
      const wartende = async () => (await u.sql`select pid from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`).length;
      // Beide Transaktionen beginnen vor der Festschreibung. Erst die Korrektur, dann die Zahlung erhält die Sperre.
      const { beide } = await u.sql.begin(async (tx) => {
        await tx`select id from invoices where id = ${id} for update`;
        const fest = u.invoices.finalizeInvoice(actor, entwurf.id, kleinunternehmerStand);
        await expect.poll(wartende, { timeout: 5000 }).toBe(1);
        const zahlung =
          weg === "bank"
            ? u.bank.allocate(actor, { kind: "invoice", transactionId, invoiceId: id, amount: ZAHLUNG })
            : u.bank.createCashInvoiceEntry(actor, daten, "2026-09-12");
        const beide = Promise.all([fest, zahlung]);
        await expect.poll(wartende, { timeout: 5000 }).toBe(2);
        return { beide };
      });
      await beide;
      expect(await kennzahlen(9)).toEqual({ kz81: 98_000, tax81: 18_620, kz86: 4_900, tax86: 343 });
      expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 102_900, vereinnahmteUst: 18_963 });
      expect(await genannt()).toEqual([]);
    },
    60_000,
  );
});
