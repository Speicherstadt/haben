import { confirmableProjectWarnings, projectConfirmationKey, type Cents, type ProjectWarning } from "@haben/core";
import type { Db, Tx } from "../../db/index.ts";
import { projectCheck } from "../projekte/index.ts";
import { serviceDate } from "./draft-rate.ts";
import { InvoiceError } from "./invoice-error.ts";
import type { Invoice } from "./invoices.ts";

/**
 * Rückfrage beim Festschreiben, wenn die Rechnung das Budget ihres Projekts übersteigt oder die Leistung nach dessen Ende
 * liegt. Das Budget ist eine Planungsangabe: Festschreiben bleibt möglich, die Person bestätigt den Stand, den sie gesehen hat.
 */
export class ProjektRueckfrageError extends InvoiceError {
  constructor(
    readonly projectName: string,
    readonly warnings: ProjectWarning[],
    /** Schlüssel, den die Bestätigung zurückgibt (`projectConfirmationKey`) */
    readonly key: string,
  ) {
    super(`Die Rechnung passt nicht zum Projekt „${projectName}“. Prüfe Budget und Enddatum und bestätige das Festschreiben.`);
  }
}

/**
 * Nur das Festschreiben im Editor fragt (`bestaetigt` ist dann der bestätigte Schlüssel oder null); wiederkehrende
 * Rechnungen, REST-API und Storno schreiben ohne Rückfrage fest.
 */
export interface ProjektRueckfrage {
  bestaetigt: string | null;
}

export async function pruefeProjekt(
  q: Db | Tx,
  invoice: Pick<Invoice, "id" | "kind" | "issueDate" | "serviceFrom" | "serviceTo">,
  net: Cents,
  rueckfrage: ProjektRueckfrage | undefined,
): Promise<void> {
  if (!rueckfrage) return;
  const check = await projectCheck(q, { id: invoice.id, kind: invoice.kind, net, serviceDate: serviceDate(invoice) });
  if (!check) return;
  const warnings = confirmableProjectWarnings(check.warnings);
  if (warnings.length === 0) return;
  const key = projectConfirmationKey(check.projectId, warnings);
  if (rueckfrage.bestaetigt === key) return;
  throw new ProjektRueckfrageError(check.name, warnings, key);
}
