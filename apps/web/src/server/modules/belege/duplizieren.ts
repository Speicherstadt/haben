import {
  abziehbarerAnteil,
  distribute,
  PRIVATENTNAHME,
  saetzeOhneVorsteuerabzug,
  uebernommeneAnteile,
  type BasisPoints,
  type Cents,
  type ExpenseCategory,
} from "@haben/core";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { today } from "../../today.ts";
import { ownAccountAssignmentProblem } from "../eigene-konten/index.ts";
import { listCostCenters, type CostCenterAssignment } from "../kostenstellen/index.ts";
import { getContact, loadCompany } from "../stammdaten/index.ts";
import type { DocumentInput } from "./beleg-schema.ts";
import { DocumentError } from "./document-error.ts";
import { uploadDocument, type Document, type DocumentAmount, type UploadResult } from "./documents.ts";
import { hatGespeichertePositionen, loadPositionen, positionenAusBeleg, type Belegposition } from "./positionen.ts";

/*
 * Beleg duplizieren (#1295): ein neuer Entwurf mit der Kontierung eines vorhandenen Belegs, für wiederkehrende Einkäufe
 * beim selben Lieferanten. Jeder Beleg hat seine Datei (documents.sha256), deshalb kommt die neue gleich mit; sie geht
 * denselben Weg wie beim Hochladen, wird aber nicht ausgelesen. Datei, Zahlungen und Festschreibung des Originals
 * bleiben, wo sie sind.
 */

/** Steuersatz einer Zeile, wie ihn documentInputSchema annimmt; gespeichert sind nur diese drei */
type Satz = DocumentInput["amounts"][number]["taxRate"];

/**
 * Felder des Duplikats: Lieferant, Positionen (Kategorie, eigenes Konto, Kostenstellen, Privatanteil), Bezahlung,
 * Steuerbehandlung und Beträge je Satz wie am Original, das Belegdatum heute. Die Positionen gehen mit dem Netto in
 * Belegwährung mit, eine Entnahme in Euro mit ihrer Steuer, damit sie rundet wie am Original; die Steuer je Satz folgt aus
 * den Beträgen des Originals. Leer bleiben Rechnungsnummer, Fälligkeit, Leistungszeitraum (und mit ihm das Häkchen
 * „Teilleistungen je Monat“, #2182), Notiz und „erstattet bereits Bezahltes“; der Kurs einer Fremdwährung gilt neu für
 * den Monat des Belegdatums (resolveExchangeRate). `vorgabe`: Vorsteueranteil nach den Firmendaten ohne Angabe am Beleg.
 */
function duplicateFields(original: Document, amounts: DocumentAmount[], positionen: Belegposition[], vorgabe: BasisPoints, todayDate: string): DocumentInput {
  // Den Anteil 0 eines Satzes mit nicht abziehbaren Geschenken setzt das Buchen (wirksameVorsteuer); geerbt hielte er
  // auch, wenn das Duplikat eine andere Kategorie bekommt
  const ohneAbzug = saetzeOhneVorsteuerabzug(positionen);
  const anteile = uebernommeneAnteile(
    { gebucht: original.lockedAt !== null, ...original },
    amounts.map((a) => (ohneAbzug.has(a.taxRate) ? null : a.vorsteuerAnteil)),
    vorgabe,
  );
  const fremd = original.currency !== "EUR";
  const lautBeleg = fremd ? nettoLautBeleg(positionen, amounts) : [];
  return {
    supplierName: original.supplierName,
    supplierUstId: original.supplierUstId,
    supplierContactId: original.supplierContactId,
    invoiceNumber: "",
    documentDate: todayDate,
    dueDate: null,
    payment: original.payment,
    note: "",
    vorsteuerAnteil: anteile.beleg,
    reverseCharge: original.reverseCharge,
    asset: original.asset,
    currency: original.currency,
    amounts: amounts.map((a, i) => ({
      taxRate: a.taxRate as Satz,
      net: a.net,
      tax: a.tax,
      vorsteuerAnteil: anteile.saetze[i] ?? null,
      originalNet: a.originalNet,
      originalTax: a.originalTax,
    })),
    positions: positionen.map((p, i) => ({
      category: p.category as ExpenseCategory | null,
      ownAccountId: p.ownAccountId,
      kost1Id: p.kost1Id,
      kost2Id: p.kost2Id,
      taxRate: p.taxRate as Satz,
      net: fremd ? lautBeleg[i]! : p.net,
      tax: !fremd && p.category === PRIVATENTNAHME ? p.tax : null,
      description: p.description,
      parentId: p.parentId ?? null,
      allocation: p.allocation ?? null,
    })),
  };
}

/**
 * Netto laut Beleg je Position in Fremdwährung. Einer Aufteilung des früheren Formulars fehlt es (original_net leer);
 * für ihren Satz teilt Haben das Netto laut Beleg des Satzes nach dem gespeicherten Netto der Positionen. Das ist vor dem
 * Kurs das eingegebene, danach das umgerechnete in Euro; das Verhältnis bleibt dasselbe.
 */
function nettoLautBeleg(positionen: readonly Belegposition[], amounts: readonly DocumentAmount[]): Cents[] {
  const saetze = new Set(positionen.filter((p) => p.originalNet === null).map((p) => p.taxRate));
  const anteil = new Map(
    [...saetze].flatMap((satz) => {
      const plaetze = positionen.flatMap((p, i) => (p.taxRate === satz ? [i] : []));
      const gesamt = amounts.find((a) => a.taxRate === satz)?.originalNet ?? 0;
      const anteile = distribute(
        gesamt,
        plaetze.map((i) => positionen[i]!.net),
      );
      return plaetze.map((platz, k) => [platz, anteile[k]!] as const);
    }),
  );
  return positionen.map((p, i) => anteil.get(i) ?? p.originalNet ?? 0);
}

/**
 * Legt mit der Datei `file` einen Entwurf mit den Feldern des Belegs `id` an. Liegt die Datei schon in Haben, entsteht
 * nichts, und das Ergebnis nennt den vorhandenen Beleg (duplicate), wie beim Hochladen.
 */
export async function duplicateDocument(actor: string, id: string, file: { bytes: Uint8Array; filename: string }): Promise<UploadResult> {
  const [original] = await db.select().from(schema.documents).where(eq(schema.documents.id, id));
  if (!original) throw new DocumentError("Beleg nicht gefunden.");
  if (original.extractionStatus === "laeuft" || original.extractionStatus === "wartet")
    throw new DocumentError("Der Beleg wird gerade ausgelesen. Dupliziere ihn, wenn die Felder da sind.");
  const amounts = await db.select().from(schema.documentAmounts).where(eq(schema.documentAmounts.documentId, id)).orderBy(desc(schema.documentAmounts.taxRate));
  // Was sich heute am Beleg nicht mehr wählen ließe, fällt weg, statt das Duplikat abzulehnen: ein archivierter Kontakt oder
  // einer, der kein Lieferant mehr ist (wie listContactChoices), ein archiviertes oder unpassendes eigenes Konto (dann
  // gilt das Konto der Kategorie) oder eine archivierte Kostenstelle.
  const lieferant = original.supplierContactId ? (await getContact(original.supplierContactId))?.contact : null;
  const kontakt = lieferant?.isSupplier && !lieferant.archivedAt ? lieferant.id : null;
  const konto = async (ownAccountId: string | null, category: string | null) =>
    ownAccountId && !(await ownAccountAssignmentProblem(db, ownAccountId, category)) ? ownAccountId : null;
  // Festgeschriebener Altbestand ohne Zeilen trägt Kategorie, eigenes Konto und Privatanteil am Beleg; das Duplikat bekommt
  // daraus Positionen, den Privatanteil als Entnahme je Satz (wie die Stornokopie, cancellation.ts)
  const positionen = (await hatGespeichertePositionen(id))
    ? await loadPositionen(id)
    : positionenAusBeleg({ ...original, fremd: original.currency !== "EUR" }, amounts);
  const kostenstellen = positionen.some((p) => p.kost1Id || p.kost2Id) ? await listCostCenters() : [];
  const aktiveIds = new Set(kostenstellen.filter((k) => k.archivedAt === null).map((k) => k.id));
  const uebernehmeKostenstellen = ({ kost1Id, kost2Id }: CostCenterAssignment) => ({
    kost1Id: kost1Id && aktiveIds.has(kost1Id) ? kost1Id : null,
    kost2Id: kost2Id && aktiveIds.has(kost2Id) ? kost2Id : null,
  });
  const zeilen = await Promise.all(
    positionen.map(async (p) => ({ ...p, ...uebernehmeKostenstellen(p), ownAccountId: await konto(p.ownAccountId, p.category) })),
  );
  const fields = duplicateFields({ ...original, supplierContactId: kontakt }, amounts, zeilen, abziehbarerAnteil(await loadCompany(), null), today());
  return uploadDocument(actor, file, { fields });
}
