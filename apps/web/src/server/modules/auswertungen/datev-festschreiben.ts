import { PERSONENKONTO_LABEL } from "@haben/core";
import { and, eq, inArray } from "drizzle-orm";
import { darf } from "../../../lib/rollen.ts";
import { ReadOnlyError, withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { lockContacts, vergibPersonenkonten } from "../stammdaten/index.ts";
import type { DatevExporteur } from "./datev-export.ts";
import { DatevExportError } from "./datev-journal.ts";

/** Was der DATEV-Export an Personenkonten schreibt: fehlende Nummern vergeben und die exportierten festschreiben */

/** Vergeben und festschreiben darf nur der Inhaber (#452), und nur für den Aufruf aus Haben */
const darfSchreiben = (exporteur: DatevExporteur | undefined): exporteur is DatevExporteur =>
  Boolean(exporteur?.festhalten) && darf(exporteur!.role, "inhaber");

/** Ablehnung, wenn der Export schreiben müsste und nicht darf: wem es fehlt, und welche Nummern offen sind */
function ablehnung(exporteur: DatevExporteur | undefined, tut: string, offen: string): DatevExportError {
  if (exporteur && darf(exporteur.role, "inhaber")) {
    return new DatevExportError(
      `Dieser Aufruf liest nur: Er vergibt und schreibt keine Personenkonten fest. Lade den Stapel einmal in Haben über den Knopf herunter. ${offen}.`,
    );
  }
  return new DatevExportError(`Der erste Export mit neuen Personenkonten muss vom Inhaber kommen, weil er ${tut}. ${offen}.`);
}

/** Ablehnung für fehlende Nummern: welche Kontakte noch keine haben */
function ohneNummer(
  exporteur: DatevExporteur | undefined,
  journal: readonly { contactId: string | null; bezug: { kontakt: { name: string } | null } | null }[],
  fehlend: readonly { contactId: string; rolle: "debitor" | "kreditor" }[],
): DatevExportError {
  const namen = new Map(journal.flatMap((e) => (e.contactId && e.bezug?.kontakt ? [[e.contactId, e.bezug.kontakt.name] as const] : [])));
  const liste = [...new Set(fehlend.map((f) => `${PERSONENKONTO_LABEL[f.rolle]} für ${namen.get(f.contactId) ?? "einen Kontakt"}`))].join(", ");
  return ablehnung(exporteur, "fehlende Nummern vergibt und festschreibt", `Noch ohne Nummer: ${liste}`);
}

/** Vergabe für den Export; ein voller Bereich kommt als DatevExportError, damit der Download die Meldung zeigt statt eines 500 */
export async function vergibFuerExport(
  exporteur: DatevExporteur | undefined,
  journal: Parameters<typeof ohneNummer>[1],
  fehlend: Parameters<typeof vergibPersonenkonten>[1],
): Promise<Map<string, number>> {
  if (!darfSchreiben(exporteur)) throw ohneNummer(exporteur, journal, fehlend);
  try {
    return await vergibPersonenkonten(exporteur.id, fehlend);
  } catch (error) {
    if (error instanceof UserError && !(error instanceof ReadOnlyError)) throw new DatevExportError(error.message);
    throw error;
  }
}

/**
 * Exportierte Nummern festhalten, je Kontakt und Rolle einmal; der Trigger prüft, dass die Nummer noch am Kontakt steht.
 * Sind alle schon festgeschrieben, schreibt der Export nichts; sonst nur, wenn er schreiben darf.
 */
export async function festschreiben(
  exporteur: DatevExporteur | undefined,
  verwendet: { rolle: "debitor" | "kreditor"; nummer: number }[],
  year: number,
): Promise<void> {
  const neu: { contactId: string; name: string; rolle: "debitor" | "kreditor"; nummer: number }[] = [];
  for (const rolle of ["debitor", "kreditor"] as const) {
    const nummern = verwendet.filter((v) => v.rolle === rolle).map((v) => v.nummer);
    if (nummern.length === 0) continue;
    const column = rolle === "debitor" ? schema.contacts.debitorNr : schema.contacts.kreditorNr;
    const owners = await db
      .select({ contactId: schema.contacts.id, name: schema.contacts.name, nummer: column })
      .from(schema.contacts)
      .where(inArray(column, nummern));
    const fest = new Set(
      (
        await db
          .select({ nummer: schema.datevPersonenkonten.nummer })
          .from(schema.datevPersonenkonten)
          .where(and(eq(schema.datevPersonenkonten.rolle, rolle), inArray(schema.datevPersonenkonten.nummer, nummern)))
      ).map((r) => r.nummer),
    );
    neu.push(...owners.filter((o) => o.nummer !== null && !fest.has(o.nummer)).map((o) => ({ ...o, rolle, nummer: o.nummer! })));
  }
  if (neu.length === 0) return;
  if (!darfSchreiben(exporteur)) {
    const liste = neu.map((n) => `${PERSONENKONTO_LABEL[n.rolle]} ${n.nummer} (${n.name})`).join(", ");
    throw ablehnung(exporteur, "die Nummern festschreibt", `Noch nicht festgeschrieben: ${liste}`);
  }
  await withActor(exporteur.id, async (tx) => {
    // Der Fremdschlüssel sperrt die Kontakte erst je Zeile, ab der zweiten mit gehaltener Audit-Kette (#4049)
    await lockContacts(
      tx,
      neu.map((n) => n.contactId),
    );
    await tx
      .insert(schema.datevPersonenkonten)
      .values(neu.map((n) => ({ contactId: n.contactId, rolle: n.rolle, nummer: n.nummer, jahr: year })))
      .onConflictDoNothing();
  });
}
