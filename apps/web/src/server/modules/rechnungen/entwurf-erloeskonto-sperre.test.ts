import { describe, expect, it, vi } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, draftInput, firma, umgebung } from "../auswertungen/test-korrektur-ausbuchung.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * #4361: Ein Entwurf mit eigenem Erlöskonto sperrt das Konto, bevor er ins Audit-Log schreibt. Sonst hält das Speichern
 * die Hash-Kette und wartet auf das Konto, das Archivieren hält das Konto und wartet auf die Kette.
 */
describe.skipIf(!testDatabaseUrl)("Rechnungsentwurf neben dem Archivieren seines Erlöskontos (#4361, Postgres)", { timeout: 60_000 }, () => {
  const u = umgebung();

  /** Startet `speichern`, während eine andere Transaktion die Zeile des Kontos hält, und lässt diese dann `dabei` ausführen */
  async function gegen(id: string, dabei: "archivieren" | "umbenennen" | "loeschen", speichern: () => Promise<unknown>) {
    let lauf: Promise<unknown> | undefined;
    await u.sql.begin(async (tx) => {
      await tx`select id from own_accounts where id = ${id} for update`;
      lauf = speichern();
      lauf.catch(() => {});
      await vi.waitFor(
        async () => expect(await u.sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`).toHaveLength(1),
        { timeout: 10_000, interval: 20 },
      );
      if (dabei === "archivieren") await tx`update own_accounts set archived_at = now() where id = ${id}`;
      else if (dabei === "umbenennen") await tx`update own_accounts set name = 'Neu' where id = ${id}`;
      else await tx`delete from own_accounts where id = ${id}`;
    });
    await lauf;
  }

  async function vorbereiten() {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
    const { createOwnAccount } = await import("../eigene-konten/index.ts");
    const id = await createOwnAccount(actor, { account: "8401", name: "Beispiel", parentCategory: "erloese19" } as never);
    const ohne = draftInput(u, [{ netto: 100_00, satz: 1900 }], {});
    return { id: id as unknown as string, ohne, mit: { ...ohne, lines: ohne.lines.map((l) => ({ ...l, ownAccountId: id })) } as typeof ohne };
  }

  const zeilen = () => u.sql<{ own_account_id: string | null }[]>`select own_account_id from invoice_lines`;

  it.each([
    { dabei: "archivieren", meldung: /ist archiviert/ },
    { dabei: "loeschen", meldung: /gibt es nicht mehr/ },
  ] as const)("weist den neuen Entwurf beim $dabei ab", async ({ dabei, meldung }) => {
    const { id, mit } = await vorbereiten();
    await expect(gegen(id, dabei, () => u.invoices.createDraft(actor, mit))).rejects.toThrow(meldung);
    expect(await zeilen()).toEqual([]);
  });

  it.each([
    { dabei: "archivieren", meldung: /ist archiviert/ },
    { dabei: "loeschen", meldung: /gibt es nicht mehr/ },
  ] as const)("weist das neu gewählte Konto beim $dabei ab", async ({ dabei, meldung }) => {
    const { id, ohne, mit } = await vorbereiten();
    const entwurf = await u.invoices.createDraft(actor, ohne);
    await expect(gegen(id, dabei, () => u.invoices.updateDraft(actor, entwurf.id, mit, entwurf.version))).rejects.toThrow(meldung);
    expect(await zeilen()).toEqual([{ own_account_id: null }]);
  });

  it("legt den Entwurf neben dem Umbenennen an", async () => {
    const { id, mit } = await vorbereiten();
    await gegen(id, "umbenennen", () => u.invoices.createDraft(actor, mit));
    expect(await zeilen()).toEqual([{ own_account_id: id }]);
  });

  it("ändert den Entwurf, der das Konto schon hat, neben dem Archivieren", async () => {
    const { id, mit } = await vorbereiten();
    const entwurf = await u.invoices.createDraft(actor, mit);
    await gegen(id, "archivieren", () => u.invoices.updateDraft(actor, entwurf.id, mit, entwurf.version));
    expect(await zeilen()).toEqual([{ own_account_id: id }]);
  });

  it("storniert Rechnung und Korrektur mit verschiedenen Konten", async () => {
    const { mit } = await vorbereiten();
    const { createOwnAccount } = await import("../eigene-konten/index.ts");
    const zweites = (await createOwnAccount(actor, { account: "8402", name: "Zweites", parentCategory: "erloese19" } as never)) as unknown as string;
    const rechnung = await u.invoices.createDraft(actor, mit);
    await u.invoices.finalizeInvoice(actor, rechnung.id, kleinunternehmerStand);
    const korrektur = await u.invoices.createCorrection(actor, rechnung.id, "2026-09-02");
    const halb = { ...mit, lines: mit.lines.map((l) => ({ ...l, unitPrice: -l.unitPrice / 2, ownAccountId: zweites })) };
    await u.invoices.updateDraft(actor, korrektur.id, halb as typeof mit);
    await u.invoices.finalizeInvoice(actor, korrektur.id, kleinunternehmerStand);
    await gegen(zweites, "archivieren", () => u.invoices.cancelInvoice(actor, rechnung.id, "2026-12-01"));
    expect((await u.sql`select 1 from invoices where kind = 'storno'`).length).toBeGreaterThan(0);
  });
});
