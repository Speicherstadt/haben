import { betraegeAusPositionen, formatTaxRate, mehrereTeilleistungsmonate, type Cents, type ExpenseCategory } from "@haben/core";
import { eq } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { schema } from "../../db/index.ts";
import { totalsOf } from "./belegbuchung.ts";
import type { DocumentInput } from "./beleg-schema.ts";
import { updateDocumentIn } from "./beleg-speichern.ts";
import { eingabeAusStand, kontierungsStand } from "./beleg-stand-eingabe.ts";
import { DocumentError } from "./document-error.ts";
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

const KONTIERUNG_GEAENDERT =
  "Mit dieser Änderung ergäben sich andere Positionen oder Beträge je Satz. Schick lines und amounts mit, damit klar ist, wie gebucht wird.";

/** Eine Position, deren Zuordnung die API beim Ersetzen verlöre: Kostenstelle, eigenes Konto, Verweis oder Fläche */
const mitZuordnung = (p: Belegposition) => Boolean(p.kost1Id || p.kost2Id || p.ownAccountId || p.parentId != null || p.allocation);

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
 * an der Kontierung nichts ändern: Ergäbe das Speichern andere Positionen oder Beträge (etwa eine andere
 * Steuerbehandlung), rollt die API zurück und verlangt sie ausdrücklich.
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
      if (aenderung.positionen && positionen.some(mitZuordnung)) {
        const text =
          "Die Positionen haben Kostenstellen, eigene Konten oder Privatanteile mit Bezug; ersetzen lassen sie sich nur in Haben. Ohne lines bleiben sie erhalten.";
        return abgelehnt("unprocessable", text, [{ path: "lines", message: text }]);
      }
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
      await updateDocumentIn(tx, id, {
        ...eingabe,
        paidAt: bezahltAmWieImFormular(eingabe, aenderung.felder),
        ...haekchenWieImFormular(eingabe, aenderung.felder),
      });
      if (!aenderung.positionen && !aenderung.saetze) {
        const danach = await tx.select().from(schema.documentAmounts).where(eq(schema.documentAmounts.documentId, id));
        if (kontierungsStand(danach, await loadPositionen(id, tx)) !== kontierungsStand(amounts, positionen)) {
          throw new DocumentError(KONTIERUNG_GEAENDERT, { felder: ["positions", "amounts"] });
        }
      }
      return { ok: true };
    });
  } catch (error) {
    return alsAblehnung(error);
  }
}
