import type { LexofficeSource } from "@haben/import";
import { and, eq, ne, notExists, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { gueltigeFassung } from "../auswertungen/index.ts";
import { isSalesType, type ListedVoucher, type OffeneDatei } from "./lexoffice-belege.ts";
import { storableText } from "./umzug-gemeinsam.ts";

/*
 * Dateien, die in Lexware Office erst nach dem ersten Abruf an den Beleg kamen (#4520, docs/umzug-abruf.md, „Dateistand“). Ohne
 * vermerkten Fehler (offeneDateien) zeigt nur die Quelle, ob es inzwischen eine gibt.
 */

/** Übernommene Belege ganz ohne Datei oder nur mit XML, nach Kennung in Lexware Office; Buchungen ohne Beleg haben dort nie eine */
export async function belegeOhneDatei(): Promise<Map<string, string>> {
  const { lexofficeVouchers: v, lexofficeVoucherFiles: f } = schema;
  const rows = await db
    .select({ id: v.id, lexofficeId: v.lexofficeId })
    .from(v)
    .where(
      and(
        eq(v.source, "lexoffice"),
        gueltigeFassung("lexoffice_vouchers"),
        // Als Text verglichen: Bei Belegen der API ist das Feld ungeprüft, ein anderer Wert als true/false bräche den Lauf ab
        sql`${v.raw}->>'ohneBeleg' is distinct from 'true'`,
        notExists(
          db
            .select({ id: f.id })
            .from(f)
            .where(and(eq(f.voucherId, v.id), ne(f.role, "xml"))),
        ),
      ),
    );
  return new Map(rows.map((r) => [r.lexofficeId, r.id]));
}

const key = (file: { role: string | null; fileId: string | null }) => `${file.role}/${file.fileId ?? ""}`;

/**
 * Was am Beleg hängt oder schon nachgeladen ist. Der Stand zählt mit, weil Sicherung und API dieselbe Datei verschieden nennen: Mit
 * gleichem Inhalt bekommt sie unter der zweiten Kennung keine eigene Zeile und käme sonst bei jedem Lauf erneut
 */
async function erledigteDateien(voucherId: string): Promise<Set<string>> {
  const { lexofficeVoucherFiles: f, legacyFileStates: s } = schema;
  const attached = await db.select({ role: f.role, fileId: f.lexofficeFileId }).from(f).where(eq(f.voucherId, voucherId));
  const loaded = await db
    .select({ role: s.role, fileId: s.sourceFileId })
    .from(s)
    .where(and(eq(s.voucherId, voucherId), eq(s.state, "nachgeladen")));
  return new Set([...attached, ...loaded].map(key));
}

/**
 * Was bei einem schon übernommenen Beleg abzufragen ist, `offen` sind die vermerkten Fehler, `ohneDateiId` hat ein Beleg ganz ohne
 * Datei. Rechnungen: PDF und XML. Sonst die Anhänge, die die Quelle heute nennt und die noch nicht am Beleg hängen; ein dort
 * ersetzter fällt damit weg.
 */
export async function abzufragendeDateien(
  client: LexofficeSource,
  item: ListedVoucher,
  offen: OffeneDatei[],
  ohneDateiId: string | undefined,
): Promise<OffeneDatei[]> {
  const voucherId = ohneDateiId ?? offen[0]?.voucherId;
  if (!voucherId) return [];
  const file = (role: OffeneDatei["role"], fileId: string | null): OffeneDatei =>
    offen.find((o) => o.role === role && o.fileId === fileId) ?? { voucherId, number: item.number, type: item.type, role, fileId, vermerkt: false };
  const done = await erledigteDateien(voucherId);
  // Ein XML und seine PDF-Ansicht teilen sich die Kennung: Fehlt laut Vermerk noch eine davon, zählt die andere nicht als erledigt (#4515)
  const pending = (files: OffeneDatei[]) => files.filter((f) => f.vermerkt || !done.has(key(f)));
  if (isSalesType(item.type)) return ohneDateiId ? pending([file("pdf", null), file("xml", null)]) : offen;
  const named = storableText((await client.voucher(item.id)).files ?? []);
  if (named.length === 0) return offen;
  return pending(named.map((fileId) => file("anhang", fileId)));
}
