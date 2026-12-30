import type { LexofficeSource } from "@haben/import";
import { and, eq, notExists, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { isSalesType, type ListedVoucher, type OffeneDatei } from "./lexoffice-belege.ts";

/*
 * Dateien, die in Lexware Office erst nach dem ersten Abruf an den Beleg kamen (#4520, docs/umzug-abruf.md, „Dateistand“). Ohne
 * vermerkten Fehler (offeneDateien) zeigt nur die Quelle, ob es inzwischen eine gibt.
 */

/** Übernommene Belege ganz ohne Datei, nach Kennung in Lexware Office; Buchungen ohne Beleg haben dort nie eine */
export async function belegeOhneDatei(): Promise<Map<string, string>> {
  const { lexofficeVouchers: v, lexofficeVoucherFiles: f } = schema;
  const rows = await db
    .select({ id: v.id, lexofficeId: v.lexofficeId })
    .from(v)
    .where(
      and(
        eq(v.source, "lexoffice"),
        // Als Text verglichen: Bei Belegen der API ist das Feld ungeprüft, ein anderer Wert als true/false bräche den Lauf ab
        sql`${v.raw}->>'ohneBeleg' is distinct from 'true'`,
        notExists(db.select({ id: f.id }).from(f).where(eq(f.voucherId, v.id))),
      ),
    );
  return new Map(rows.map((r) => [r.lexofficeId, r.id]));
}

/**
 * Was bei einem schon übernommenen Beleg abzufragen ist: die offenen Dateien, und hat er noch gar keine (`voucherId`), was die Quelle
 * heute nennt. Bei Rechnungen sind das PDF und XML, sonst die Anhänge; ein ersetzter Anhang löst den fehlgeschlagenen ab.
 */
export async function abzufragendeDateien(
  client: LexofficeSource,
  item: ListedVoucher,
  offen: OffeneDatei[],
  voucherId: string | undefined,
): Promise<OffeneDatei[]> {
  const sales = isSalesType(item.type);
  if (!voucherId || (sales && offen.length > 0)) return offen;
  const file = (role: OffeneDatei["role"], fileId: string | null) => ({ voucherId, number: item.number, type: item.type, role, fileId, vermerkt: false });
  if (sales) return [file("pdf", null), file("xml", null)];
  const fileIds = (await client.voucher(item.id)).files ?? [];
  return fileIds.length === 0 ? offen : fileIds.map((fileId) => offen.find((o) => o.fileId === fileId) ?? file("anhang", fileId));
}
