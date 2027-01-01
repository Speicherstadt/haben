import type { LexofficeSource } from "@haben/import";
import { and, eq, ne, notExists, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { gueltigeFassung } from "../auswertungen/index.ts";
import { isSalesType, type ListedVoucher } from "./lexoffice-belege.ts";
import { nochOffen, type OffeneDatei, type VermerkteDatei } from "./lexoffice-offene-dateien.ts";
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
 * gleichem Inhalt bekommt sie unter der zweiten Kennung keine eigene Zeile und käme sonst bei jedem Lauf erneut. `nurXml`: Ein XML und
 * seine PDF-Ansicht teilen sich die Kennung, hier ist bisher nur das XML da (#4515)
 */
async function vorhandeneDateien(voucherId: string): Promise<{ done: Set<string>; nurXml: (k: string) => boolean }> {
  const { lexofficeVoucherFiles: f, legacyFileStates: s } = schema;
  const attached = await db.select({ role: f.role, fileId: f.lexofficeFileId, mimeType: f.mimeType }).from(f).where(eq(f.voucherId, voucherId));
  const loaded = await db
    .select({ role: s.role, fileId: s.sourceFileId })
    .from(s)
    .where(and(eq(s.voucherId, voucherId), eq(s.state, "nachgeladen")));
  const mitAnsicht = new Set([...attached.filter((a) => !a.mimeType.includes("xml")), ...loaded].map(key));
  const done = new Set([...attached, ...loaded].map(key));
  return { done, nurXml: (k) => done.has(k) && !mitAnsicht.has(k) };
}

/**
 * Was bei einem schon übernommenen Beleg abzufragen ist, `vermerkt` sind die vermerkten Fehler, `ohneDateiId` hat ein Beleg ganz ohne
 * Datei. Rechnungen: PDF und XML. Sonst die Anhänge, die die Quelle heute nennt und die noch nicht am Beleg hängen; ein dort
 * ersetzter fällt damit weg.
 */
export async function abzufragendeDateien(
  client: LexofficeSource,
  item: ListedVoucher,
  vermerkt: VermerkteDatei[],
  ohneDateiId: string | undefined,
): Promise<OffeneDatei[]> {
  const voucherId = ohneDateiId ?? vermerkt[0]?.voucherId;
  if (!voucherId) return [];
  const sales = isSalesType(item.type);
  if (sales && !ohneDateiId) return vermerkt;
  const offen = vermerkt.filter(await nochOffen(db, voucherId));
  // Dem Beleg fehlt nur sein XML: Andere Anhänge der Quelle sind unter deren Kennung womöglich schon da (#4515)
  if (!ohneDateiId && offen.length > 0 && offen.every((o) => o.role === "xml")) return offen;
  const named = sales ? [] : storableText((await client.voucher(item.id)).files ?? []);
  if (!sales && named.length === 0) return offen;
  const { done, nurXml } = await vorhandeneDateien(voucherId);
  const abfrage = (role: OffeneDatei["role"], fileId: string | null): OffeneDatei[] => {
    const k = key({ role, fileId });
    const fehlt = offen.find((o) => key(o) === k);
    if (fehlt) return [fehlt];
    // Ein Vermerk von früher: Der Beleg ist seither über eine andere Quelle vollständig, hier wird nur noch nachgefragt
    const frueher = vermerkt.find((v) => key(v) === k);
    if (!done.has(k))
      return [frueher ? { ...frueher, nachfrage: "datei" } : { voucherId, number: item.number, type: item.type, role, fileId, vermerkt: false }];
    return frueher && role === "anhang" && nurXml(k) ? [{ ...frueher, nachfrage: "ansicht" }] : [];
  };
  return sales ? [...abfrage("pdf", null), ...abfrage("xml", null)] : named.flatMap((fileId) => abfrage("anhang", fileId));
}
