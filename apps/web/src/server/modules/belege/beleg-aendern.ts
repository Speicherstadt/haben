import { betraegeAusPositionen, formatTaxRate, mehrereTeilleistungsmonate, type Cents, type ExpenseCategory } from "@haben/core";
import { eq } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { schema } from "../../db/index.ts";
import { totalsOf } from "./belegbuchung.ts";
import type { DocumentInput } from "./beleg-schema.ts";
import { updateDocumentIn } from "./beleg-speichern.ts";
import { eingabeAusStand, positionenStand, saetzeStand } from "./beleg-stand-eingabe.ts";
import { DocumentError } from "./document-error.ts";
import type { Document, DocumentAmount } from "./documents.ts";
import { loadPositionen, type Belegposition } from "./positionen.ts";
import { vorlagegrundlageInTx } from "./vorlagegrundlage.ts";
import { type FreigabeHinweis, type FreigabeAblehnung, abgelehnt, nurImFormular, sperrenMitVersion, alsAblehnung } from "./beleg-version.ts";

/* Belege ändern über die REST-API (#439): Speichern wie im Formular (updateDocumentIn) auf dem Stand der gelesenen Version */

/** Felder am Beleg, die ein PATCH ändern kann */
type KopfFeld =
  | "supplierName"
  | "supplierUstId"
  | "supplierContactId"
  | "invoiceNumber"
  | "documentDate"
  | "dueDate"
  | "serviceFrom"
  | "serviceTo"
  | "payment"
  | "paidAt"
  | "note"
  | "vorsteuerAnteil"
  | "erstattetBezahltes"
  | "teilleistungen13b"
  | "reverseCharge"
  | "asset"
  | "furtherAssets"
  | "statedGross";

/** Änderung eines offenen Belegs; was fehlt, bleibt, wie es gespeichert ist */
export interface BelegAenderung {
  felder: Partial<Pick<DocumentInput, KopfFeld>>;
  /** Ersetzt alle Positionen; Netto in Euro, die Steuer verteilt Haben */
  positionen?: { category: ExpenseCategory | null; description: string; taxRate: number; net: Cents; assetNumber?: number | null }[];
  /** Je Satz die Steuer laut Rechnung und der abziehbare Anteil; ohne Steuer rechnet Haben sie aus neuen Positionen, sonst bleibt die gespeicherte */
  saetze?: { taxRate: number; tax?: Cents; vorsteuerAnteil?: number | null }[];
  /** Gelesene Sätze laut Beleg ohne Position, die nicht gelten (#1975) */
  verworfeneSaetze?: number[];
}

type Ergebnis = { ok: true } | FreigabeAblehnung;

const ZUORDNUNG = "Die Positionen haben Kostenstellen, eigene Konten oder Privatanteile mit Bezug";
const ERSETZEN_NUR_IN_HABEN = `${ZUORDNUNG}; ersetzen lassen sie sich nur in Haben. Ohne lines bleiben sie erhalten.`;
const WECHSEL_NUR_IN_HABEN = `${ZUORDNUNG}; zwischen mit und ohne selbst geschuldete Steuer wechselst du dann nur in Haben.`;
/** Der Empfänger schuldet die Steuer nach § 13b Abs. 5 UStG, beim innergemeinschaftlichen Erwerb nach § 13a Abs. 1 Nr. 2 UStG */
const ZAHLBETRAG_NUR_MIT_LINES =
  "Mit selbst geschuldeter Steuer (reverseCharge) ist das Netto der Zahlbetrag, ohne sie das Brutto. Schick beim Wechsel lines mit, damit klar ist, wie gebucht wird.";
const STEUER_RECHNET_HABEN = "Bei selbst geschuldeter Steuer (reverseCharge) rechnet Haben die Steuer aus Netto und Satz. Lass tax weg.";
const KONTIERUNG_GEAENDERT = "Mit dieser Änderung ergäben sich andere Beträge je Satz. Schick lines mit, damit klar ist, wie gebucht wird.";

/** Eine Position, deren Zuordnung die API beim Ersetzen verlöre: Kostenstelle, eigenes Konto, Verweis oder Fläche */
const mitZuordnung = (p: Belegposition) => Boolean(p.kost1Id || p.kost2Id || p.ownAccountId || p.parentId != null || p.allocation);

/** Ob die Änderung die Positionen ersetzen dürfte oder müsste; ein anderer Zahlbetrag verlangt sie ausdrücklich, ein Entwurf ohne Beträge hat keinen */
function positionenProblem(aenderung: BelegAenderung, doc: Document, positionen: readonly Belegposition[]): FreigabeHinweis | null {
  const zugeordnet = positionen.some(mitZuordnung);
  if (aenderung.positionen) return zugeordnet ? { path: "lines", message: ERSETZEN_NUR_IN_HABEN } : null;
  const { reverseCharge } = aenderung.felder;
  if (reverseCharge === undefined || Boolean(reverseCharge) === Boolean(doc.reverseCharge)) return null;
  if (positionen.every((p) => p.net === 0 && p.tax === 0)) return null;
  return zugeordnet ? { path: "reverseCharge", message: WECHSEL_NUR_IN_HABEN } : { path: "lines", message: ZAHLBETRAG_NUR_MIT_LINES };
}

type Betraege = { amounts: DocumentInput["amounts"] } | { problem: FreigabeHinweis };

/** Beträge je Satz der Eingabe: neu aus den Positionen oder die gespeicherten, je Satz mit Steuer und Anteil aus `saetze` */
function betraegeDerAenderung(aenderung: BelegAenderung, gespeichert: DocumentInput["amounts"]): Betraege {
  const saetze = aenderung.saetze ?? [];
  const angabe = (taxRate: number) => saetze.find((s) => s.taxRate === taxRate);
  const steuer = saetze.flatMap((s) => (s.tax === undefined ? [] : [{ taxRate: s.taxRate, tax: s.tax }]));
  const basis: DocumentInput["amounts"] = aenderung.positionen
    ? betraegeAusPositionen(aenderung.positionen, steuer).map((a) => ({ ...a, originalNet: null, originalTax: null }))
    : gespeichert.map((a) => ({ ...a, tax: angabe(a.taxRate)?.tax ?? a.tax }));
  const fremd = saetze.findIndex((s) => !basis.some((a) => a.taxRate === s.taxRate));
  if (fremd >= 0) {
    const message = `Zum Satz ${formatTaxRate(saetze[fremd]!.taxRate)} gibt es keine Position.`;
    return { problem: { path: `amounts.${fremd}.taxRate`, message } };
  }
  const anteil = (taxRate: number) => {
    const gesetzt = angabe(taxRate)?.vorsteuerAnteil;
    if (gesetzt !== undefined) return gesetzt;
    return gespeichert.find((a) => a.taxRate === taxRate)?.vorsteuerAnteil ?? null;
  };
  return { amounts: basis.map((a) => ({ ...a, vorsteuerAnteil: anteil(a.taxRate) })) };
}

/** Ob das Speichern die Beträge je Satz ergab, die der Aufruf nennt, aus neuen Positionen folgen oder bleiben; sonst rollt die API zurück */
function pruefeBetraege(aenderung: BelegAenderung, verlangt: DocumentInput["amounts"], danach: readonly DocumentAmount[]): void {
  const andereSteuer = aenderung.saetze?.some((s) => s.tax !== undefined && s.tax !== danach.find((a) => a.taxRate === s.taxRate)?.tax);
  if (andereSteuer) throw new DocumentError(STEUER_RECHNET_HABEN, { felder: ["amounts"] });
  if (saetzeStand(danach) !== saetzeStand(verlangt)) throw new DocumentError(KONTIERUNG_GEAENDERT, { felder: ["positions"] });
}

/** „Bezahlt am“ wie im Formular (#3625): nur bei privat bezahlt und nur, wenn es vom Belegdatum abweicht; ausdrücklich gesetzt prüft es das Speichern */
function bezahltAmWieImFormular(eingabe: DocumentInput, felder: BelegAenderung["felder"]): string | null {
  const paidAt = eingabe.paidAt ?? null;
  if (paidAt === eingabe.documentDate) return null;
  return felder.paidAt || eingabe.payment === "privat" ? paidAt : null;
}

/**
 * Häkchen, die das Formular nur zeigt, wo sie gelten, und sonst als „nein“ schickt (documentInput in -beleg-pruefung.ts):
 * „Erstattet bereits Bezahltes“ nur an einer Gutschrift über die Bank (#786), „Teilleistungen je Monat“ nur bei § 13b für
 * eine EU-Leistung ohne Gutschrift mit Teilleistungen in mehr als einem Monat (#2182). Ausdrücklich gesetzte prüft das
 * Speichern selbst.
 */
function haekchenWieImFormular(eingabe: DocumentInput, felder: BelegAenderung["felder"]): Pick<DocumentInput, "erstattetBezahltes" | "teilleistungen13b"> {
  const { gross } = totalsOf(eingabe.amounts, eingabe.reverseCharge);
  const gutschriftUeberBank = gross < 0 && eingabe.payment === "bank";
  const teilleistungen = eingabe.reverseCharge === "eu" && gross >= 0 && mehrereTeilleistungsmonate(eingabe.serviceFrom, eingabe.serviceTo);
  return {
    erstattetBezahltes: felder.erstattetBezahltes ?? (Boolean(eingabe.erstattetBezahltes) && gutschriftUeberBank),
    teilleistungen13b: felder.teilleistungen13b ?? (Boolean(eingabe.teilleistungen13b) && teilleistungen),
  };
}

/**
 * Ändert einen offenen Beleg mit derselben Funktion wie Speichern in Haben. Ohne Positionen und Steuer je Satz darf sich
 * an der Kontierung nichts ändern: Der Wechsel zwischen mit und ohne selbst geschuldete Steuer verlangt die Positionen, auch
 * wenn die Steuer je Satz zufällig gleich bliebe, denn der Zahlbetrag wäre ein anderer. Rechnete das Speichern überholte
 * Beträge neu, rollt die API zurück.
 */
export async function belegMitVersionAendern(actor: string, id: string, version: string, aenderung: BelegAenderung): Promise<Ergebnis> {
  try {
    return await withActor(actor, async (tx): Promise<Ergebnis> => {
      const doc = await sperrenMitVersion(tx, id, version);
      if ("code" in doc) return doc;
      const vorlage = await vorlagegrundlageInTx(tx, id);
      const grund = nurImFormular(doc) ?? (vorlage ? "Eine Vorlagegrundlage wird nicht gebucht." : null);
      if (grund) return abgelehnt("unprocessable", `${grund} Ändere den Beleg dort.`);
      const amounts = await tx.select().from(schema.documentAmounts).where(eq(schema.documentAmounts.documentId, id));
      const positionen = await loadPositionen(id, tx);
      const problem = positionenProblem(aenderung, doc, positionen);
      if (problem) return abgelehnt("unprocessable", problem.message, [problem]);
      const stand = eingabeAusStand(doc, amounts, positionen);
      const betraege = betraegeDerAenderung(aenderung, stand.amounts);
      if ("problem" in betraege) return abgelehnt("unprocessable", betraege.problem.message, [betraege.problem]);
      const positionenDanach = aenderung.positionen ?? stand.positions ?? [];
      const eingabe: DocumentInput = {
        ...stand,
        // Wie im Formular: Ein anderer Name löst die Verknüpfung zum Kontakt, außer der Kontakt kommt mit
        ...(aenderung.felder.supplierName !== undefined && aenderung.felder.supplierName !== stand.supplierName ? { supplierContactId: null } : {}),
        ...aenderung.felder,
        ...(aenderung.positionen ? { positions: aenderung.positionen } : {}),
        amounts: betraege.amounts,
        // Wie das Formular: Ein Satz mit Position ist nicht verworfen, seine Steuer laut Beleg bleibt in der Auslesung
        lautBelegVerworfen: (aenderung.verworfeneSaetze ?? []).filter((satz) => !positionenDanach.some((p) => p.taxRate === satz)),
      };
      const wieImFormular = { paidAt: bezahltAmWieImFormular(eingabe, aenderung.felder), ...haekchenWieImFormular(eingabe, aenderung.felder) };
      await updateDocumentIn(tx, id, { ...eingabe, ...wieImFormular }, { positionenBehalten: !aenderung.positionen });
      pruefeBetraege(aenderung, betraege.amounts, await tx.select().from(schema.documentAmounts).where(eq(schema.documentAmounts.documentId, id)));
      if (!aenderung.positionen && !aenderung.saetze?.length && positionenStand(await loadPositionen(id, tx)) !== positionenStand(positionen)) {
        throw new DocumentError(KONTIERUNG_GEAENDERT, { felder: ["positions"] });
      }
      return { ok: true };
    });
  } catch (error) {
    return alsAblehnung(error);
  }
}
