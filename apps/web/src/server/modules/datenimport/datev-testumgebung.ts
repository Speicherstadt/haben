import type { ExportPart } from "@haben/import";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { leeren, setupTestDb } from "../../test-db.ts";
import type { JournalFaelle } from "./datev-journal.ts";

export const actor = "test-user";
export const HEUTE = "2026-12-24";

const laden = async () => ({
  sql: await setupTestDb(),
  bhb: await import("./bhb-journal.ts"),
  journal: await import("./datev-journal-archiv.ts"),
  buchen: await import("./datev-buchen.ts"),
  paket: await import("./datev-paket.ts"),
  eingang: await import("./external-import.ts"),
  archiv: await import("../archiv/index.ts"),
  buchhaltung: await import("../buchhaltung/index.ts"),
});

/** Datenbank, Module und Wege zum Buchen von DATEV-Stapeln; vor jedem Test eine leere GmbH. Innerhalb von `describe` aufrufen */
export function datevUmgebung() {
  // Erst beforeAll füllt sie: Die Module dürfen erst nach setupTestDb laden
  const u = {} as Awaited<ReturnType<typeof laden>>;
  beforeAll(async () => void Object.assign(u, await laden()), 30_000);
  afterAll(async () => {
    await u.sql?.end();
  });

  const firma = async ({ kr = "SKR03", versteuerung = "soll", rechtsform = "gmbh", beginn = 1, kleinunternehmer = false } = {}) => {
    // Aus dem Audit-Log entsteht der Verlauf des Kleinunternehmers: eine frühere Firma darf darin nicht stehen
    await leeren(u.sql)`truncate seals, audit_log, audit_chain, datev_bookings, archive_files, company, kleinunternehmer_changes, year_closings, vat_returns,
      cash_entries, journal_entries, external_imports, invoices, documents, assets, lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports cascade`;
    await u.sql`insert into company (id, name, rechtsform, kontenrahmen, versteuerung, bundesland, wirtschaftsjahr_beginn, kleinunternehmer)
      values (1, 'Nordlicht', ${rechtsform}, ${kr}, ${versteuerung}, 'HB', ${beginn}, ${kleinunternehmer})`;
  };
  beforeEach(() => firma());

  return Object.assign(u, {
    firma,
    stand: async () =>
      (
        await u.sql`select (select count(*)::int from journal_entries) as journal, (select count(*)::int from lexoffice_vouchers) as belege,
          (select count(*)::int from datev_bookings) as stapelzeilen, (select count(*)::int from archive_files where kind = 'datev') as stapel`
      )[0]!,
    befehlszeile: async (bytes: Uint8Array, quelle = "BuchhaltungsButler", rc: string[] = []) =>
      u.buchen.runDatevImport(actor, u.paket.datevPaket(bytes, quelle, u.paket.rcAngaben(rc), "SKR03").paket),
    /** BuchhaltungsButler-Export archivieren und buchen */
    importieren: async (parts: ExportPart[], faelle: JournalFaelle = {}) => {
      const { ergebnis } = await u.bhb.bhbJournalVorschau(actor, parts, faelle);
      return u.bhb.bhbImportMitJournal(actor, parts, { faelle, pruefwert: ergebnis!.pruefwert });
    },
    ablegen: async (...dateien: [name: string, bytes: Uint8Array][]) => {
      const files = dateien.map(([name, bytes]) => new File([bytes as Uint8Array<ArrayBuffer>], name));
      const ergebnisse = await u.archiv.archiveUploads(actor, files, { kind: "datev", year: null, note: "" });
      const fehler = ergebnisse.flatMap((r) => r.error ?? []);
      if (fehler.length > 0) throw new Error(fehler.join("\n"));
    },
    vorschau: (jahre: number[], faelle: JournalFaelle = {}) => u.journal.archivJournalVorschau(actor, jahre, faelle),
    /** Archivierte Stapel dieser Geschäftsjahre buchen */
    jahreBuchen: async (jahre: number[], faelle: JournalFaelle = {}) => {
      const { ergebnis } = await u.journal.archivJournalVorschau(actor, jahre, faelle);
      return u.journal.archivJournalBuchen(actor, jahre, { faelle, pruefwert: ergebnis!.pruefwert });
    },
  });
}
