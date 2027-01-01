import { buildEInvoice } from "@haben/dokumente";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sampleDocument } from "../../../../../../packages/dokumente/src/samples.ts";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/** Endet der Render-Prozess bei der Zeichenprobe (#4418), etwa aus Speichermangel, betrifft das nur die eine Rechnung */
vi.mock("../../../../../../packages/dokumente/src/satz.ts", async (original) => {
  const { RenderProcessError } = await import("../../../../../../packages/dokumente/src/render-client.ts");
  return {
    ...(await original<typeof import("../../../../../../packages/dokumente/src/satz.ts")>()),
    characterInPdf: () => Promise.reject(new RenderProcessError("Ob Haben alle Zeichen drucken kann, ließ sich nicht prüfen.")),
  };
});

describe.skipIf(!testDatabaseUrl)("Alle eindeutigen übernehmen, wenn der Render-Prozess endet (Postgres)", () => {
  let belege: typeof import("./index.ts");
  let sql: postgres.Sql;
  const buyer = { name: "Webshop-Kunden", strasse: "Hafenweg 3", plz: "20457", ort: "Hamburg", land: "DE" };

  beforeAll(async () => {
    sql = await setupTestDb();
    belege = await import("./index.ts");
    const contacts = await import("../stammdaten/contacts.ts");
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                   payment_term_days, skonto, kleinunternehmer)
      values (1, 'Erika Mustermann', 'Lindenstraße 12', '10969', 'Berlin', 'rechnung@mustermann.example', '+49 30 1234567', '13/345/67890',
              'DE123456789', 'BE', 'DE89370400440532013000', 'ist', 'SKR03', 14, '[]'::jsonb, false)`;
    const leer = { kundennummer: "", email: "", ustId: "", iban: "", leitwegId: "", defaultFormat: null };
    await contacts.createContact("test-user", { ...buyer, ...leer });
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("die betroffene bleibt mit Grund offen, die übrigen werden geprüft und übernommen", async () => {
    const einliefern = async (number: string) => {
      const { pdf } = await buildEInvoice(sampleDocument({ number, buyer }));
      return (await belege.einliefernAusgang("api:test:Webshop", { bytes: pdf, filename: `${number}.pdf` }, { tokenName: "Webshop", angaben: null })).row.id;
    };
    const ids = [await einliefern("SHOP-1"), await einliefern("SHOP-2★"), await einliefern("SHOP-3")];
    const offen = { id: ids[1], nummer: null, grund: "Ob Haben alle Zeichen drucken kann, ließ sich nicht prüfen." };

    expect(await belege.eindeutigePruefen(ids)).toMatchObject([{ nummer: "SHOP-1", eindeutig: true }, { ...offen, eindeutig: false }, { nummer: "SHOP-3" }]);
    expect(await belege.eindeutigeUebernehmen("test-user", ids, kleinunternehmerStand)).toEqual([
      { id: ids[0], nummer: "SHOP-1", invoiceId: expect.any(String) },
      offen,
      { id: ids[2], nummer: "SHOP-3", invoiceId: expect.any(String) },
    ]);
    expect(await sql`select number from invoices order by number`).toEqual([{ number: "SHOP-1" }, { number: "SHOP-3" }]);
    expect(await sql`select status from inbox_outgoing where id = ${ids[1]!}`).toEqual([{ status: "offen" }]);
  }, 60_000);
});
