import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema, type Tx } from "../../db/index.ts";
import { gueltigeFassung } from "../auswertungen/index.ts";

/* Dateien, die an Belegen aus Lexware Office noch fehlen, nach dem Dateistand in legacy_file_states (#1504, #1624, #4515). */

/**
 * Rechnung mit dem Profil „XRechnung“. Das Feld ist für die Public API dokumentiert (Invoices properties: NONE, EN16931,
 * XRechnung); die Web-Oberfläche nennt es am Dokument, ihre Werte außer „NONE“ sind an keinem echten Konto geprüft.
 */
export const IST_XRECHNUNG = sql<boolean>`coalesce(${schema.lexofficeVouchers.raw}->>'electronicDocumentProfile',
  ${schema.lexofficeVouchers.raw}#>>'{web,document,voucher,electronicDocumentProfile}', '') ilike '%xrechnung%'`;

/**
 * `vermerkt`: Der Beleg trägt dazu schon einen Dateistand; sonst fällt sie bei diesem Lauf zum ersten Mal auf. `nachfrage`: Der Beleg
 * ist seit dem Vermerk vollständig, es fehlt die ganze Datei oder nur die PDF-Ansicht eines XML; bleibt sie aus, öffnet das ihn nicht
 * wieder (#4515).
 */
export type OffeneDatei = {
  voucherId: string;
  number: string;
  type: string;
  role: "pdf" | "xml" | "anhang";
  fileId: string | null;
  vermerkt: boolean;
  nachfrage?: "datei" | "ansicht";
};
export type VermerkteDatei = OffeneDatei & { xrechnung: boolean; state: "abruf_fehlgeschlagen" | "anhang_fehlt"; message: string; createdAt: Date };

/**
 * Belege mit einer offenen Datei, je Datei der jüngste Stand. Der Stand nennt Rolle und Kennung in der Quelle; offen ist
 * eine Datei, solange kein späterer Stand genau diese Rolle und Kennung ablöst. Offen sind beide Stände: ein
 * fehlgeschlagener Abruf (`abruf_fehlgeschlagen`) und ein fehlender Anhang (`anhang_fehlt`, etwa das XML einer
 * E-Rechnung). Ein späterer Lauf holt deshalb jede offene Datei nach und nicht nur eine je Beleg (#1504, #1624). PDF und
 * XML der Rechnung tragen keine Kennung; sie kommen nur mit dem Beleg selbst und stehen deshalb mit leerer Kennung da.
 */
export async function offeneDateien(tx: Tx | typeof db = db): Promise<Map<string, VermerkteDatei[]>> {
  const rows = await tx
    .selectDistinctOn([schema.legacyFileStates.voucherId, schema.legacyFileStates.role, schema.legacyFileStates.sourceFileId], {
      lexofficeId: schema.lexofficeVouchers.lexofficeId,
      number: schema.lexofficeVouchers.number,
      type: schema.lexofficeVouchers.type,
      voucherId: schema.legacyFileStates.voucherId,
      role: schema.legacyFileStates.role,
      fileId: schema.legacyFileStates.sourceFileId,
      state: schema.legacyFileStates.state,
      message: schema.legacyFileStates.message,
      createdAt: schema.legacyFileStates.createdAt,
      xrechnung: IST_XRECHNUNG,
    })
    .from(schema.legacyFileStates)
    .innerJoin(schema.lexofficeVouchers, eq(schema.lexofficeVouchers.id, schema.legacyFileStates.voucherId))
    .where(and(eq(schema.lexofficeVouchers.source, "lexoffice"), gueltigeFassung("lexoffice_vouchers")))
    .orderBy(
      schema.legacyFileStates.voucherId,
      schema.legacyFileStates.role,
      schema.legacyFileStates.sourceFileId,
      desc(schema.legacyFileStates.createdAt),
      desc(schema.legacyFileStates.id),
    );
  const out = new Map<string, VermerkteDatei[]>();
  for (const row of rows) {
    // Vorlagen- und DATEV-Dateien kommen aus sevDesk, nicht aus diesem API-Abruf.
    if ((row.state !== "abruf_fehlgeschlagen" && row.state !== "anhang_fehlt") || !row.role || row.role === "vorlage" || row.role === "datev-export") continue;
    const liste = out.get(row.lexofficeId) ?? [];
    const { lexofficeId: _, ...datei } = row;
    liste.push({ ...datei, role: row.role, state: row.state, vermerkt: true });
    out.set(row.lexofficeId, liste);
  }
  return out;
}

/**
 * Filter für Dateien, die noch fehlen. Jeder Lauf vermerkt sie nach dem Nachgeladenen erneut (gleiche Millisekunde zählt als offen);
 * ein älterer Vermerk ist erledigt, etwa weil der Anhang in Lexware Office ersetzt wurde (#4520).
 */
export async function nochOffen(tx: Tx | typeof db, voucherId: string): Promise<(datei: VermerkteDatei) => boolean> {
  const s = schema.legacyFileStates;
  const [letzter] = await tx
    .select({ createdAt: s.createdAt })
    .from(s)
    .where(and(eq(s.voucherId, voucherId), eq(s.state, "nachgeladen")))
    .orderBy(desc(s.createdAt))
    .limit(1);
  return (datei) => !letzter || datei.createdAt >= letzter.createdAt;
}
