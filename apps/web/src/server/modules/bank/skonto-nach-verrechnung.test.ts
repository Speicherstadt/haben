import { ACCOUNTS } from "@haben/core";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, firma, saldo, umgebung, umsatz } from "../auswertungen/test-korrektur-ausbuchung.ts";
import { neuerSatz } from "../auswertungen/test-neuer-satz.ts";
import { FAELLE, offeneKorrektur, SKONTO, ZAHLUNG } from "../auswertungen/test-zahlung-korrektur.ts";

describe.skipIf(!testDatabaseUrl)("Skonto nach verrechneter Korrektur (Postgres)", () => {
  const u = umgebung();

  /** Ob Bankabgleich (restAngebot) und Kasse (CashInvoiceFields) eine offene Korrektur sehen; dann bieten sie kein Skonto an */
  async function korrekturOffen(id: string) {
    const posten = (await u.bank.openItems()).find((item) => item.id === id);
    const kasse = (await u.bank.cashInvoiceCandidates()).find((item) => item.id === id);
    return { bank: (posten?.openCorrections?.length ?? 0) > 0, kasse: kasse?.offeneKorrektur };
  }

  const zahle = {
    bank: async (invoiceId: string) =>
      u.bank.allocateWithRest(actor, {
        transactionId: await umsatz(u, ZAHLUNG, "2026-10-08"),
        offen: ZAHLUNG,
        target: { kind: "invoice", invoiceId },
        rest: "skonto",
        restBetrag: SKONTO,
      }),
    kasse: (invoiceId: string) =>
      u.bank.createCashInvoiceEntry(actor, { invoiceId, date: "2026-10-08", amount: ZAHLUNG, skonto: true, restBetrag: SKONTO }, "2026-10-12"),
  };

  it.each(FAELLE)(
    "$kontenrahmen/$versteuerung, $weg: erst verrechnen, dann Zahlung und Skonto",
    async ({ kontenrahmen, versteuerung, weg }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const { id, korrektur: counterInvoiceId } = await offeneKorrektur(u, true);
      expect(await korrekturOffen(id)).toEqual({ bank: true, kasse: true });

      // Verrechnet wird erst, wenn die Zahlung schon da ist: Es zählt die Reihenfolge der Buchungen, nicht das Datum
      await u.invoices.settleInvoices(actor, { invoiceId: id, counterInvoiceId, amount: 5_350, date: "2026-10-12", note: "Korrektur" });
      expect(await korrekturOffen(id)).toEqual({ bank: false, kasse: false });
      await zahle[weg](id);

      const { computeVatFigures } = await import("../umsatzsteuer/index.ts");
      const gemeldet = { kz81: 0, tax81: 0, kz86: 0, tax86: 0 };
      for (const month of [9, 10]) {
        const zahlen = await computeVatFigures({ year: 2026, month });
        for (const kz of ["kz81", "tax81", "kz86", "tax86"] as const) gemeldet[kz] += zahlen[kz];
      }
      expect(gemeldet).toEqual({ kz81: 98_000, tax81: 18_620, kz86: 4_900, tax86: 343 });
      expect(await neuerSatz(u).einnahmen()).toEqual({ einnahmenSteuerpflichtig: 102_900, vereinnahmteUst: 18_963 });
      const { ustNichtFaellig, forderungen } = ACCOUNTS[kontenrahmen];
      for (const konto of [ustNichtFaellig[1900], ustNichtFaellig[700], forderungen]) expect(await saldo(u, [konto]), konto).toBe(0);
    },
    60_000,
  );
});
