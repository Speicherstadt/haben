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

  /** Startet `speichern`, während das Archivieren die Zeile des Kontos hält, und archiviert dann */
  async function gegenArchivieren(id: string, speichern: () => Promise<unknown>) {
    let lauf: Promise<unknown> | undefined;
    await u.sql.begin(async (tx) => {
      await tx`select id from own_accounts where id = ${id} for update`;
      lauf = speichern();
      lauf.catch(() => {});
      await vi.waitFor(
        async () => expect(await u.sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`).toHaveLength(1),
        { timeout: 10_000, interval: 20 },
      );
      await tx`update own_accounts set archived_at = now() where id = ${id}`;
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

  it("legt den Entwurf an", async () => {
    const { id, mit } = await vorbereiten();
    await gegenArchivieren(id, () => u.invoices.createDraft(actor, mit));
    expect(await zeilen()).toEqual([{ own_account_id: id }]);
  });

  it("ändert den Entwurf", async () => {
    const { id, ohne, mit } = await vorbereiten();
    const entwurf = await u.invoices.createDraft(actor, ohne);
    await gegenArchivieren(id, () => u.invoices.updateDraft(actor, entwurf.id, mit, entwurf.version));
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
    await gegenArchivieren(zweites, () => u.invoices.cancelInvoice(actor, rechnung.id, "2026-12-01"));
    expect((await u.sql`select 1 from invoices where kind = 'storno'`).length).toBeGreaterThan(0);
  });
});
