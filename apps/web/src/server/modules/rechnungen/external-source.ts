import { getInvoice, type Invoice } from "./invoices.ts";

/*
 * Rechnungen, die ein Token mit einem Recht der Quelle (rechnungen:stornieren, rechnungen:korrigieren, rechnungen:mahnen,
 * #3562) bearbeiten darf: festgeschriebene Rechnungen mit genau der externen Quelle, für die das Token in Haben
 * freigegeben ist. Eine Rechnung aus einer anderen Quelle oder eine in Haben angelegte fasst es nicht an.
 */

export type Ablehnung = { ok: false; code: "not_found" | "forbidden" | "conflict" | "unprocessable"; message: string };

export const abgelehnt = (code: Ablehnung["code"], message: string): Ablehnung => ({ ok: false, code, message });

export type Vorgang = "stornieren" | "korrigieren" | "mahnen";

/** Die festgeschriebene Rechnung der Quelle, oder warum das Token sie nicht bearbeiten darf */
export async function rechnungDerQuelle(id: string, source: string, vorgang: Vorgang): Promise<{ ok: true; invoice: Invoice } | Ablehnung> {
  const found = await getInvoice(id);
  if (!found) return abgelehnt("not_found", "Rechnung nicht gefunden.");
  const { invoice } = found;
  if (invoice.externalSource !== source) {
    const herkunft = invoice.externalSource ? `kommt aus „${invoice.externalSource}“` : "ist in Haben angelegt";
    return abgelehnt("forbidden", `Dieses Token darf nur Rechnungen der Quelle „${source}“ ${vorgang}, diese Rechnung ${herkunft}.`);
  }
  if (invoice.kind !== "rechnung") return abgelehnt("unprocessable", `Über die API lassen sich nur Rechnungen ${vorgang}, keine Stornos oder Korrekturen.`);
  if (invoice.status === "draft") return abgelehnt("unprocessable", "Die Rechnung ist ein Entwurf. Einen Entwurf änderst oder löschst du.");
  return { ok: true, invoice };
}
