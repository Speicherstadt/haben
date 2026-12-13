import { isUniqueViolation, UserError, userMessage } from "../../errors.ts";
import {
  ACCOUNTS,
  ASSET_KIND_KEYS,
  ASSET_METHOD_KEYS,
  CURRENCY_CODE,
  CUSTOM_RATE_MAX,
  BELEGKATEGORIEN,
  parseExchangeRate,
  periodRange,
  type VatPeriod,
  SELF_ASSESSED_TAX_KEYS,
  VOLLER_ABZUG,
  type OwnInvoiceVerdict,
  inBasisPoints,
  inCents,
  type BasisPoints,
  inProzent,
  MAX_BELEG_POSITIONEN,
  teilleistungenProblem,
} from "@haben/core";
import { readEInvoice } from "@haben/dokumente";
import { and, desc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { documentOwnAccountProblems } from "../eigene-konten/index.ts";
import { contactRoleProblem, loadCompany } from "../stammdaten/index.ts";
import { type BelegBuchenOptionen, belegGesellschafter } from "./beleg-gesellschafter.ts";
import { addDocumentCashEntry, lockCash } from "../bank/index.ts";
import { isReadOnly, withActor } from "../../db/actor.ts";
import { openBooks, periodReported } from "../buchhaltung/index.ts";
import { freigabeAmAusfuehrung } from "../umsatzsteuer/index.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { fileInUse } from "../../db/file-in-use.ts";
import { amountsByRate, fieldsFromEInvoice } from "./e-rechnung-felder.ts";
import { describeExtractionError, extractDocument, extractionAvailable, type ExtractedFields } from "./extraction.ts";
import { KEIN_BELEG_HINWEIS } from "./extraction-schema.ts";
import { ohneBelegdaten, ohneKeinBelegHinweis } from "./kein-beleg.ts";
import { isPaused, type RequestGate } from "./extraction-limits.ts";
import { enqueue, isRunning, kick, requeueInterrupted, SYSTEM_ACTOR } from "./extraction-queue.ts";
import { loadFile, removeFile, sniff, storeFile } from "../../storage.ts";
import { findDocumentByReference, type DocumentReference } from "./external-reference.ts";
import { MAX_DOCUMENT_SIZE, type FileProblem } from "../../grenzen.ts";
import { detectOwnInvoiceFor, ownInvoiceHint, ownInvoiceRecord, partiesOfEInvoice, partiesOfExtraction } from "./own-invoice.ts";
import { pdfTextLines } from "./pdf-text.ts";
import { textebeneNachUpload } from "./textebene.ts";
import { supplierCategory, supplierPayment } from "./vorschlaege.ts";
import { MAX_POSITIONEN, positionInputSchema, splitInputSchema } from "./splits.ts";
import { euroAmounts } from "./belegbetraege.ts";
import {
  belegBuchungstagIn,
  belegbuchungPlanen,
  belegSummen,
  bucheBelegzeilen,
  totalsOf,
  leistungNochNichtAusgefuehrt,
  wirksameVorsteuer,
} from "./belegbuchung.ts";
import { betraegeDerEingabe, positionenDerEingabe } from "./beleg-eingabe.ts";
import { anlageAusBeleg } from "./beleg-anlage.ts";
import { abrechnungBetraege, type AbrechnungMerker } from "./extraction-abrechnung.ts";
import { pruefeBelegKostenstellen } from "./beleg-kostenstellen.ts";
import { erstattetBezahltesProblem, pruefeBuchungsreife } from "./buchungsreife.ts";
import { confirmationOnSave } from "./average-rate-confirmation-save.ts";
import {
  belegKategorie,
  einzigePosition,
  loadPositionen,
  type NeuePosition,
  schreibePositionen,
  schreibePositionenAusBeleg,
  schreibePositionenAusZeilen,
  sperreEigeneKonten,
  sperreKostenstellen,
} from "./positionen.ts";
import { kursAusstehend, resolveRate } from "./kurs.ts";
import { belegZahlungBuchen, zahlungGetrennt } from "./belegzahlung.ts";
import { LAUT_BELEG, lautBelegAus, ohneVerworfeneSaetze } from "./laut-beleg.ts";

/** Schlüssel in `documents.extraction` für den Zeitpunkt der Auslesung (ISO 8601); ältere Auslesungen haben ihn nicht */
export const EXTRACTED_AT = "extractedAt";

/** Zeitpunkt der letzten Auslesung aus `documents.extraction`, null ohne Angabe */
export function extractedAt(extraction: Record<string, unknown> | null): string | null {
  const value = extraction?.[EXTRACTED_AT];
  return typeof value === "string" ? value : null;
}

export { pageBookingIssues, bookingIssueList, bookingIssues, type BookingIssue } from "./buchungsreife.ts";
export { applyPublishedRates } from "./kurs.ts";

export type Document = typeof schema.documents.$inferSelect;
export type DocumentAmount = typeof schema.documentAmounts.$inferSelect;

export class DocumentError extends UserError {}

export { MAX_DOCUMENT_SIZE };

const isoDate = z.iso.date();
const cents = inCents(z.number().int().min(-100_000_000_00).max(100_000_000_00));

const documentFields = z.object({
  supplierName: z.string().trim().max(200),
  supplierUstId: z.string().trim().max(20),
  /** Aus den Kontakten gewählter Lieferant; null = frei eingetragen */
  supplierContactId: z.uuid().nullable().default(null),
  invoiceNumber: z.string().trim().max(100),
  documentDate: isoDate.nullable(),
  dueDate: isoDate.nullable(),
  /** Leistungszeitraum aus dem Beleg (#693): „ausgeführt am“ ist der letzte Tag, siehe leistungsdatum() in @haben/core */
  serviceFrom: isoDate.nullable().default(null),
  serviceTo: isoDate.nullable().default(null),
  /**
   * Kategorie des ganzen Belegs im bisherigen Formular (Übergang, #1975): Gespeichert wird sie als Position je Satz,
   * nicht am Beleg. Leer mit `splits` oder `positions`.
   */
  category: z.enum(BELEGKATEGORIEN).nullable().default(null),
  /** Eigenes Sachkonto (#270) der Kategorie; fehlt = das Konto der Kategorie. Mit Positionen stehen die Konten in den Positionen */
  ownAccountId: z.uuid().nullable().default(null),
  kost1Id: z.uuid().nullable().optional(),
  kost2Id: z.uuid().nullable().optional(),
  payment: z.enum(["bank", "privat", "kasse"]),
  note: z.string().max(2000),
  /**
   * Privatanteil in Prozent im bisherigen Formular, z. B. beim Handyvertrag: Gespeichert wird er je Satz als Position
   * „Privatentnahme“ (#1975), nicht am Beleg
   */
  privateShare: inProzent(z.number().int().min(0).max(100)).default(0),
  /** § 15 Abs. 4 UStG: wirtschaftlich zugeordneter Anteil in Basispunkten; null erbt die Firmendaten. */
  vorsteuerAnteil: inBasisPoints(z.number().int().min(0).max(VOLLER_ABZUG)).nullable().default(null),
  /**
   * Gutschrift erstattet bereits Bezahltes (#786): etwa ein Guthaben aus der Jahresabrechnung oder ein Bonus auf eine
   * schon bezahlte Rechnung. Die Vorsteuerminderung wird dann erst mit der Erstattung oder Verrechnung gezogen
   * (§ 17 Abs. 1 Satz 2 und 8 UStG) und steht bis dahin auf dem Zwischenkonto. Nur an Gutschriften.
   */
  erstattetBezahltes: z.boolean().default(false),
  /**
   * Teilleistungen je Monat bei § 13b Abs. 1 UStG (#2182): Steuer je Teilleistung zum Monatsende, gleichmäßig verteilt.
   * Nur mit EU-Leistung und einem Leistungszeitraum über mehrere Monate (teilleistungenProblem)
   */
  teilleistungen13b: z.boolean().default(false),
  /** Der eigene Satz ist der Durchschnittssatz eines Land- oder Forstwirts (§ 24 UStG, #696); erst damit Vorsteuer */
  averageTaxRateApplies: z.boolean().default(false),
  /** Der Satz, dem der Haken gilt (das Formular schickt ihn); nur Eingabe, keine Spalte (average-rate-confirmation.ts) */
  averageTaxRate: z.number().int().min(1).max(CUSTOM_RATE_MAX).nullable().optional(),
  /** § 13b oder innergemeinschaftlicher Erwerb: Steuer schuldest du selbst; die Beträge tragen die selbst berechnete Steuer */
  reverseCharge: z.enum(SELF_ASSESSED_TAX_KEYS).nullable().default(null),
  /** Nur bei Kategorie „anlage“ */
  asset: z
    .object({
      name: z.string().trim().min(1, "Bezeichnung der Anlage fehlt").max(200),
      kind: z.enum(ASSET_KIND_KEYS),
      method: z.enum(ASSET_METHOD_KEYS),
      usefulLifeMonths: z.number().int().min(1).max(600).nullable(),
    })
    .nullable()
    .default(null),
  /** Währung des Belegs; bei Fremdwährung tragen die Zeilen die Originalbeträge, Euro rechnet Haben mit dem Kurs aus */
  currency: z.string().trim().toUpperCase().regex(CURRENCY_CODE, "Währung als dreistelliger Code, z. B. USD").default("EUR"),
  /** 1 EUR = Kurs Fremdwährung, z. B. "1,0812"; leer, solange der Kurs noch fehlt */
  exchangeRate: z
    .string()
    .nullable()
    .default(null)
    .transform((value, ctx) => {
      if (value === null || value.trim() === "") return null;
      const rate = parseExchangeRate(value);
      if (!rate) ctx.addIssue({ code: "custom", message: "Umrechnungskurs ungültig, z. B. 1,0812" });
      return rate;
    }),
  /** Kursdatum bei einem Tageskurs (wenn das Finanzamt ihn gestattet hat) oder einem Kurs aus der Bankabrechnung */
  exchangeRateDate: isoDate.nullable().default(null),
  amounts: z
    .array(
      z.object({
        // 19, 7, 0 % oder ein eigener Satz bis 25 % (#696); ob er gebucht werden kann, prüft customRateProblem
        taxRate: inBasisPoints(z.number().int().min(0).max(CUSTOM_RATE_MAX)),
        net: cents,
        tax: cents,
        /** null erbt den Anteil des Belegs. */
        vorsteuerAnteil: inBasisPoints(z.number().int().min(0).max(VOLLER_ABZUG)).nullable().default(null),
        /** Nur bei Fremdwährung: Beträge laut Beleg in der Fremdwährung */
        originalNet: cents.nullable().default(null),
        originalTax: cents.nullable().default(null),
      }),
    )
    // 19, 7, 0 % und höchstens ein eigener Satz (#696)
    .max(4)
    .refine((rows) => new Set(rows.map((r) => r.taxRate)).size === rows.length, "Jeder Steuersatz nur einmal"),
  /** Aufteilung auf mehrere Kategorien im bisherigen Formular (#271); leer = die Kategorie oben gilt für den ganzen Beleg */
  splits: z.array(splitInputSchema).max(MAX_BELEG_POSITIONEN).default([]),
  /**
   * Positionen des Belegs (#1975): Kategorie, Beschreibung, Netto in Belegwährung, Satz und eigenes Konto. Die Beträge je
   * Satz folgen daraus; `amounts` nennt dann nur noch je Satz die Steuer laut Rechnung (falls abweichend), den
   * Vorsteueranteil und bei Fremdwährung die Steuer laut Beleg. Ein Privatanteil ist eine Position `privatentnahme`.
   */
  positions: z.array(positionInputSchema).max(MAX_POSITIONEN).default([]),
  /**
   * Gesamt laut Beleg in Belegwährung (#1975), nur zum Abgleich mit den Positionen; null = kein Abgleich. Fehlt das Feld,
   * bleibt der gespeicherte Wert: Das bisherige Formular kennt es nicht und soll die Vorbelegung nicht löschen.
   */
  statedGross: cents.nullable().optional(),
  /**
   * Abrechnung über einen Zeitraum (#3005): die drei Zeilen, die Summe der Kostenpositionen und der Betrag, den der Beleg
   * trägt. Die Positionen sind dann die Aufstellung der Kosten; gebucht wird die Differenz, deren Aufteilung auf die
   * Steuersätze der Server aus den Kostenpositionen rechnet. Fehlt das Feld (ältere Masken), bleibt der gespeicherte Wert.
   */
  abrechnung: z
    .object({
      aufwand: cents,
      zahlungen: z.array(cents).max(24),
      saldo: cents.nullable(),
      kostensumme: cents,
      betrag: cents,
    })
    .nullable()
    .optional(),
  /**
   * Sätze, deren Steuer laut Beleg die Auslesung gelesen hat, ohne dass eine Position sie hat, und die im Formular
   * korrigiert oder entfernt sind (#1975, „Satz falsch ausgelesen“): Sie fallen aus `documents.extraction`
   */
  lautBelegVerworfen: z
    .array(inBasisPoints(z.number().int().min(0).max(CUSTOM_RATE_MAX)))
    .max(8)
    .default([]),
});

// wie bei Rechnungen (invoices.ts): sonst nähme leistungsdatum() ein Ende vor dem Beginn als „ausgeführt am“
export const documentInputSchema = documentFields
  .refine((d) => !d.serviceFrom || !d.serviceTo || d.serviceFrom <= d.serviceTo, {
    message: "Leistungszeitraum endet vor seinem Beginn",
    path: ["serviceTo"],
  })
  // Das Formular schickt das Häkchen nur, wo es gilt; ein gesetztes an einem Beleg, an dem es nichts ändern könnte, wäre ein Fehler
  .superRefine((d, ctx) => {
    const problem = d.teilleistungen13b ? teilleistungenProblem({ reverseCharge: d.reverseCharge, von: d.serviceFrom, bis: d.serviceTo }) : null;
    if (problem) ctx.addIssue({ code: "custom", message: problem, path: ["teilleistungen13b"] });
  })
  // Mit Aufteilung ist ein Privatanteil eine Zeile „Privatentnahme“; am Beleg gespeichert wird er nicht mehr (#1975)
  .refine((d) => d.splits.length === 0 || d.privateShare === 0, {
    message: "Ein Privatanteil mit Aufteilung wird nicht unterstützt",
    path: ["privateShare"],
  })
  .refine((d) => (d.splits.length === 0 && d.positions.length === 0) || (!d.kost1Id && !d.kost2Id), {
    message: "Bei einer Aufteilung stehen die Kostenstellen an den Positionen.",
    path: ["kost1Id"],
  })
  // Positionen tragen die ganze Kontierung; daneben gibt es keine Kategorie, Aufteilung oder Privatanteil am Beleg
  .refine((d) => d.positions.length === 0 || (d.splits.length === 0 && d.category === null && d.ownAccountId === null && d.privateShare === 0), {
    message: "Mit Positionen stehen Kategorie, eigenes Konto und Privatanteil in den Positionen",
    path: ["positions"],
  });

export { euroAmounts } from "./belegbetraege.ts";

export type DocumentInput = z.input<typeof documentInputSchema>;

/**
 * Kategorie und Bezahlung aus den gebuchten Belegen desselben Lieferanten gehen vor (#295), sonst die der Auslesung;
 * gebucht wird erst auf Bestätigung. Keine Ausgabe (eigene Ausgangsrechnung, laut KI kein Beleg): kein Vorschlag.
 * Der Privatanteil kommt aus den Vorgaben der Firmendaten, z. B. Telefon 20 %.
 */
async function vorschlaege(fields: ExtractedFields, categoryKnown: boolean, keineAusgabe: boolean, privateShares: Record<string, number>) {
  if (keineAusgabe) return { category: null, payment: null, privateShare: 0 };
  const lieferant = { supplierName: fields.supplierName, supplierUstId: fields.supplierUstId, supplierContactId: null };
  const category = (await supplierCategory(lieferant))?.category ?? (categoryKnown ? fields.category : null);
  const payment = (await supplierPayment(lieferant))?.payment ?? null;
  return { category, payment, privateShare: category ? (privateShares[category] ?? 0) : 0 };
}

/** Übernimmt ausgelesene Felder, solange der Beleg noch nicht gebucht ist. */
async function applyFields(
  actor: string,
  id: string,
  ausgelesen: ExtractedFields,
  extractedBy: "zugferd" | "xrechnung" | "ki",
  raw: Record<string, unknown>,
  categoryKnown: boolean,
  ownInvoice: OwnInvoiceVerdict | null = null,
) {
  // Eigene Ausgangsrechnung: keine Ausgabe vorschlagen, also keine Kategorie, auch nicht die des Lieferanten (= wir selbst)
  const hint = ownInvoice && ownInvoiceHint(ownInvoice);
  // Laut KI gar kein Beleg (#2353), außer es ist die eigene Ausgangsrechnung: deren Hinweis geht vor. Keine Ausgabe
  // vorschlagen und keine Belegdaten speichern; den Grund nennen schon die Hinweise aus toFields
  const keinBeleg = ausgelesen.keinBeleg === true && !hint;
  const fields = keinBeleg ? ohneBelegdaten(ausgelesen) : ausgelesen;
  const keineAusgabe = Boolean(hint) || keinBeleg;
  const company = await loadCompany();
  const { category, payment, privateShare } = await vorschlaege(fields, categoryKnown, keineAusgabe, company.privateShares);
  await withActor(actor, async (tx) => {
    const [doc] = await tx.select().from(schema.documents).where(eq(schema.documents.id, id)).for("update");
    if (!doc || doc.lockedAt) return;
    // Neu ausgelesen bleibt die Steuerbehandlung des Belegs; § 13b und Erwerbsteuer rechnet der Server aus dem Netto.
    // Ist am Beleg noch nichts gewählt, gilt der Vorschlag aus dem Beleg (Reverse-Charge-Hinweis, #1054), nicht aber bei
    // einer eigenen Ausgangsrechnung: Dort schuldet der Kunde die Steuer (§ 13b Abs. 5 UStG)
    const reverseCharge = doc.reverseCharge ?? (keineAusgabe ? null : (fields.reverseCharge ?? null));
    // Fremdwährung: die ausgelesenen Beträge sind die Originalbeträge; Euro mit dem USt-Kurs des Monats, sobald es ihn
    // gibt, nach Leistungszeitraum und Steuerbehandlung (kursdatumBeleg)
    const { serviceFrom = null, serviceTo = null } = fields;
    const rate = await resolveRate(
      tx,
      { currency: fields.currency, documentDate: fields.documentDate, serviceFrom, serviceTo, reverseCharge, exchangeRate: null, exchangeRateDate: null },
      null,
      company.tageskurs,
    );
    // Mit dem Kurs des Monats ist der Hinweis auf den fehlenden Kurs erledigt
    const rateWarnings = rate.exchangeRate ? fields.warnings.filter((w) => !w.startsWith(`Währung ${fields.currency}`)) : fields.warnings;
    const warnings = hint ? [hint, ...rateWarnings.filter((w) => !w.startsWith(KEIN_BELEG_HINWEIS))] : rateWarnings;
    // Der Beleg weist bei § 13b 0 % aus; gebucht wird mit dem Satz, den der Leistungsempfänger schuldet (§ 12 Abs. 1
    // UStG, 19 %; einen ermäßigten Satz stellt der Nutzer von Hand ein). Die Zeilen ziehen mit, sonst passten sie nicht
    // zu den Beträgen und das Buchen scheiterte an satzIssues
    const mitSatz = <T extends { taxRate: number }>(row: T): T => (reverseCharge && row.taxRate === 0 ? { ...row, taxRate: 1900 } : row);
    const rows = fields.amounts.map(mitSatz);
    const extracted = amountsByRate(rows).map((a) => ({ ...a, originalNet: a.net, originalTax: a.tax }));
    const amounts = euroAmounts({ currency: fields.currency, exchangeRate: rate.exchangeRate, reverseCharge, amounts: extracted });
    // Ein anderer eigener Satz aus der Auslesung braucht einen neuen Haken § 24 (#696)
    const dateFields = { documentDate: fields.documentDate, serviceFrom, serviceTo, reverseCharge };
    const rates = amounts.map((a) => a.taxRate);
    const averageTaxRateApplies = await confirmationOnSave(tx, doc, { ...dateFields, applies: doc.averageTaxRateApplies, rates });
    await tx.delete(schema.documentAmounts).where(eq(schema.documentAmounts.documentId, id));
    if (amounts.length > 0) {
      await tx.insert(schema.documentAmounts).values(amounts.map((a) => ({ documentId: id, ...a })));
    }
    // Neu ausgelesen gilt die ausgelesene Kategorie als Position je Satz, der Privatanteil der Firmendaten gleich
    // abgespalten (#1975); frühere Positionen passten zu den alten Beträgen
    const kontierung = { category, ownAccountId: null, privateShare, fremd: fields.currency !== "EUR" };
    // Erkannte Belegzeilen gehen vor: Sie ergeben eine Position je Zeile statt einer je Steuersatz (#1975)
    const zeilen = (fields.positionen ?? []).map(mitSatz);
    if (zeilen.length > 0) await schreibePositionenAusZeilen(tx, id, zeilen, kontierung, amounts);
    else await schreibePositionenAusBeleg(tx, id, kontierung, amounts);
    await tx
      .update(schema.documents)
      .set({
        supplierName: fields.supplierName,
        supplierUstId: fields.supplierUstId,
        // Anderer Lieferant ausgelesen: die Verknüpfung zum Kontakt passt nicht mehr (wie beim Ändern von Hand)
        supplierContactId: fields.supplierName === doc.supplierName ? doc.supplierContactId : null,
        invoiceNumber: fields.invoiceNumber,
        documentDate: fields.documentDate,
        dueDate: fields.dueDate,
        serviceFrom: fields.serviceFrom,
        serviceTo: fields.serviceTo,
        currency: fields.currency,
        ...rate,
        // Kategorie und Privatanteil stehen in den Positionen; ein eigenes Konto der alten Kategorie passt nicht mehr
        category: null,
        ownAccountId: null,
        ...(payment ? { payment } : {}),
        privateShare: 0,
        ...totalsOf(amounts, reverseCharge),
        statedGross: fields.statedGross ?? null,
        // Die drei Zeilen der Abrechnung, damit die Maske die Positionen später gegen die Kostensumme halten kann (#3005)
        abrechnung: fields.abrechnung ?? null,
        averageTaxRateApplies,
        ...(reverseCharge && !doc.reverseCharge ? { reverseCharge } : {}),
        extractedBy,
        // Ein wartender Beleg ist wieder zu prüfen: Gebucht wird nur, was der Nutzer freigegeben hat
        status: "neu",
        gbrPartnerNumber: null,
        wartendVon: null,
        extractionStatus: "fertig",
        extractionQueuePosition: null,
        extractionError: warnings.length > 0 ? warnings.join(" · ") : null,
        // Wann ausgelesen wurde, zeigt die Belegansicht neben den Belegdaten; updatedAt ändert sich mit jedem Speichern
        extraction: {
          ...raw,
          ...(hint ? { eigeneRechnung: ownInvoiceRecord(ownInvoice) } : {}),
          // Werte „laut Beleg“ für die Markierung im Formular, nicht bei einer Beilage ohne Belegdaten
          ...(keinBeleg ? {} : { [LAUT_BELEG]: lautBelegAus(fields) }),
          [EXTRACTED_AT]: new Date().toISOString(),
        },
        updatedAt: new Date(),
      })
      .where(eq(schema.documents.id, id));
  });
}

/**
 * Ohne Felder aus E-Rechnung oder KI: nur der Hinweis auf die eigene Ausgangsrechnung aus der Textebene des PDFs;
 * ohne Erkennung bleibt der Beleg, wie er ist.
 */
async function applyOwnInvoiceHint(actor: string, id: string, verdict: OwnInvoiceVerdict): Promise<void> {
  const hint = ownInvoiceHint(verdict);
  if (!hint) return;
  await withActor(actor, async (tx) => {
    const [doc] = await tx.select().from(schema.documents).where(eq(schema.documents.id, id)).for("update");
    if (!doc || doc.lockedAt) return;
    // Keine Ausgabe: die Positionen ohne Kategorie und ohne Privatanteil, die Beträge bleiben
    const amounts = await tx.select().from(schema.documentAmounts).where(eq(schema.documentAmounts.documentId, id));
    const fremd = doc.currency !== "EUR";
    await schreibePositionenAusBeleg(tx, id, { category: null, ownAccountId: null, privateShare: 0, fremd }, amounts);
    await tx
      .update(schema.documents)
      .set({
        category: null,
        ownAccountId: null,
        privateShare: 0,
        extractionStatus: "fertig",
        extractionError: hint,
        extraction: { eigeneRechnung: ownInvoiceRecord(verdict) },
        updatedAt: new Date(),
      })
      .where(eq(schema.documents.id, id));
  });
}

/** Textebene eines PDFs für die Erkennung eigener Rechnungen; Fotos haben keine */
function textLinesOf(bytes: Uint8Array, kind: string) {
  return kind === "pdf" ? pdfTextLines(bytes) : Promise.resolve(null);
}

async function setExtractionState(actor: string, id: string, status: "fehler" | "wartet", error: string | null) {
  await withActor(actor, (tx) =>
    tx
      .update(schema.documents)
      // Nur ein wartender Beleg behält seinen Platz in der Warteschlange
      .set({ extractionStatus: status, extractionError: error, ...(status === "wartet" ? {} : { extractionQueuePosition: null }), updatedAt: new Date() })
      .where(and(eq(schema.documents.id, id), sql`${schema.documents.lockedAt} is null`)),
  );
}

/**
 * Reiht Belege zur KI-Auslesung ein (extraction-queue.ts) und stößt die Warteschlange an; mit `first` vor allen
 * Wartenden. Gibt die Zahl der eingereihten Belege und den Durchgang zurück, der sie ausliest.
 */
export async function queueExtraction(actor: string, ids: readonly string[], options: { first?: boolean } = {}) {
  const queued = await enqueue(actor, ids, options);
  return { queued, work: kick(extractQueued) };
}

/** Nach einem Neustart oder „Fortsetzen“: abgebrochene Auslesungen wieder einreihen und die Warteschlange weiterlaufen lassen */
export async function resumeExtractionQueue(): Promise<void> {
  await requeueInterrupted();
  await kick(extractQueued);
}

/** Ein Beleg aus der Warteschlange, schon auf „läuft“; Fehler stehen danach am Beleg */
async function extractQueued(id: string, gate: RequestGate): Promise<void> {
  const [doc] = await db.select().from(schema.documents).where(eq(schema.documents.id, id));
  if (!doc || doc.lockedAt) return;
  try {
    const bytes = await loadFile(doc.sha256);
    const sniffed = sniff(bytes);
    if (!sniffed) throw new DocumentError("Dateityp unbekannt");
    const [{ extraction, fields }, lines] = await Promise.all([
      extractDocument(bytes, sniffed.kind, undefined, undefined, gate),
      textLinesOf(bytes, sniffed.kind),
    ]);
    const gross = totalsOf(fields.amounts).gross;
    const ownInvoice = await detectOwnInvoiceFor({
      parties: partiesOfExtraction(extraction),
      lines,
      invoiceNumber: fields.invoiceNumber,
      gross,
      currency: fields.currency,
    });
    await applyFields(SYSTEM_ACTOR, id, fields, "ki", extraction, true, ownInvoice);
  } catch (error) {
    // Angehalten, während die Anfrage auf ihren Platz in den Grenzen wartete: Der Beleg wartet an seinem Platz weiter
    if (isPaused(error)) await setExtractionState(SYSTEM_ACTOR, id, "wartet", null);
    else await setExtractionState(SYSTEM_ACTOR, id, "fehler", describeExtractionError(error));
  }
}

export interface UploadResult {
  id: string;
  /** Kein neuer Beleg: dieselbe Datei oder dieselbe externe Referenz gab es schon, id ist dieser Beleg */
  duplicate: boolean;
}

/** Was gegen die Datei als Beleg spricht, oder null; dieselben Regeln für Upload, E-Mail und REST-API */
export function documentFileProblem(file: { bytes: Uint8Array; filename: string }): FileProblem | null {
  if (file.bytes.byteLength === 0) return { kind: "leer", message: `${file.filename}: Die Datei ist leer.` };
  if (file.bytes.byteLength > MAX_DOCUMENT_SIZE) return { kind: "zu_gross", message: `${file.filename}: größer als 20 MB.` };
  if (!sniff(file.bytes)) return { kind: "format", message: `${file.filename}: Erlaubt sind PDF, JPEG, PNG, WebP, HEIC und E-Rechnungs-XML.` };
  return null;
}

/**
 * Beleg mit dieser Datei; nach einem Storno mit Neuerfassung (#237) der neueste, also die Neuerfassung. Belege aus einem
 * Dauerbeleg zählen nicht: Sie teilen sich den Vertrag, der als eigener Beleg hochgeladen werden darf.
 */
async function latestWithFile(sha256: string): Promise<string | null> {
  const [row] = await db
    .select({ id: schema.documents.id })
    .from(schema.documents)
    .where(and(eq(schema.documents.sha256, sha256), isNull(schema.documents.recurringDocumentId)))
    .orderBy(desc(schema.documents.uploadedAt))
    .limit(1);
  return row?.id ?? null;
}

/** Legt die Zeile an, mit `fields` gleich in derselben Transaktion ausgefüllt; null, wenn dieselbe Datei gleichzeitig angelegt wurde */
async function insertDocument(
  actor: string,
  row: { sha256: string; filename: string; mimeType: string; size: number; note: string; reference: DocumentReference | null },
  fields: DocumentInput | null,
): Promise<string | null> {
  const { reference, ...values } = row;
  return withActor(actor, async (tx) => {
    // Das Anlegen schreibt ins Audit-Log; die eigenen Konten der Felder deshalb vorher sperren (sperreEigeneKonten)
    if (fields) {
      const eingaben = [fields, ...(fields.splits ?? []), ...(fields.positions ?? [])];
      await sperreEigeneKonten(tx, eingaben);
      await sperreKostenstellen(tx, eingaben);
    }
    const [created] = await tx
      .insert(schema.documents)
      .values({ ...values, ...reference })
      // Eindeutig ist die Datei nur außerhalb der Neuerfassungen und Dauerbelege (documents_sha256)
      .onConflictDoNothing({
        target: schema.documents.sha256,
        where: sql`${schema.documents.replacesDocumentId} is null and ${schema.documents.recurringDocumentId} is null`,
      })
      .returning({ id: schema.documents.id });
    if (created && fields) await updateDocumentIn(tx, created.id, fields);
    return created?.id ?? null;
  });
}

/**
 * Legt einen Beleg ab. E-Rechnungen werden sofort gelesen; andere PDFs und Fotos
 * gehen an die KI-Auslesung im Hintergrund, falls eingerichtet. Mit externer Referenz (REST-API) liefert dieselbe
 * Referenz den vorhandenen Beleg, auch bei gleichzeitigen Anfragen. Mit `fields` (Duplikat, #1295) stehen diese Felder am
 * Beleg, ausgelesen wird dann nichts.
 */
export async function uploadDocument(
  actor: string,
  file: { bytes: Uint8Array; filename: string },
  options: { background?: (work: Promise<void>) => void; reference?: DocumentReference; note?: string; fields?: DocumentInput } = {},
): Promise<UploadResult> {
  const problem = documentFileProblem(file);
  if (problem) throw new DocumentError(problem.message);
  const type = sniff(file.bytes)!;
  const reference = options.reference ?? null;
  // Vor dem Speichern: Wer dieselbe Referenz erneut schickt, hinterlässt keine zweite Datei
  const known = reference && (await findDocumentByReference(reference));
  if (known) return { id: known.id, duplicate: true };

  const sha256 = await storeFile(file.bytes);
  const existing = await latestWithFile(sha256);
  if (existing) return { id: existing, duplicate: true };

  const row = { sha256, filename: file.filename.slice(0, 200), mimeType: type.mimeType, size: file.bytes.byteLength, note: options.note ?? "", reference };
  let id: string | null;
  try {
    id = await insertDocument(actor, row, options.fields ?? null);
  } catch (error) {
    // Gleichzeitig mit derselben Referenz angelegt: der andere Beleg gilt. Die eigene Datei bleibt liegen, denn eine
    // dritte Anfrage mit derselben Datei könnte sie gerade nutzen; unter ihrem Hash schadet sie nicht.
    const winner = reference && isUniqueViolation(error, "documents_external_ref") ? await findDocumentByReference(reference) : null;
    if (!winner) throw error;
    return { id: winner.id, duplicate: true };
  }
  if (!id) {
    return { id: (await latestWithFile(sha256))!, duplicate: true };
  }
  // Textebene für die Suche (#2160), neben Auslesung und Erkennung; was hier ausfällt, holt der Nachlauf nach
  if (type.kind === "pdf") {
    const text = textebeneNachUpload(id, file.bytes);
    if (options.background) options.background(text);
    else await text;
  }
  if (options.fields) return { id, duplicate: false };

  if (type.kind === "pdf" || type.kind === "xml") {
    try {
      const einvoice = await readEInvoice({ bytes: file.bytes, mimeType: type.mimeType, filename: file.filename });
      if (einvoice) {
        const { invoice } = einvoice;
        const lines = await textLinesOf(file.bytes, type.kind);
        const ownInvoice = await detectOwnInvoiceFor({
          parties: partiesOfEInvoice(invoice),
          lines,
          invoiceNumber: invoice.number,
          gross: invoice.gross,
          currency: invoice.currency,
        });
        await applyFields(actor, id, fieldsFromEInvoice(invoice), einvoice.source, { ...invoice }, false, ownInvoice);
        return { id, duplicate: false };
      }
    } catch (error) {
      if (type.kind === "xml") {
        // Meldungen für den Nutzer übernehmen; Interna wie Datenbankfehler gehören ins Server-Log
        await setExtractionState(actor, id, "fehler", userMessage(error) ?? describeExtractionError(error));
        return { id, duplicate: false };
      }
    }
  }

  const ai = await extractionAvailable();
  if (!ai && type.kind === "pdf") {
    // Ohne KI-Auslesung bleibt der Beleg leer; eine eigene Rechnung lässt sich trotzdem an der Textebene erkennen
    const lines = await pdfTextLines(file.bytes);
    if (lines) await applyOwnInvoiceHint(actor, id, await detectOwnInvoiceFor({ lines }));
    return { id, duplicate: false };
  }

  if (ai && (type.kind === "pdf" || type.kind === "jpeg" || type.kind === "png" || type.kind === "webp")) {
    // Vorn in die Warteschlange, wie die Liste ihn oben zeigt: Ausgelesen wird dort von oben nach unten
    const { work } = await queueExtraction(actor, [id], { first: true });
    if (options.background) options.background(work);
    else await work;
  }
  return { id, duplicate: false };
}

async function lockOpen(tx: Tx, id: string): Promise<Document> {
  const [doc] = await tx.select().from(schema.documents).where(eq(schema.documents.id, id)).for("update");
  if (!doc) throw new DocumentError("Beleg nicht gefunden.");
  if (doc.lockedAt) throw new DocumentError("Der Beleg ist gebucht und kann nicht mehr geändert werden.");
  return doc;
}

export async function updateDocument(actor: string, id: string, input: DocumentInput): Promise<void> {
  await withActor(actor, (tx) => updateDocumentIn(tx, id, input));
}

/** Wie updateDocument, in einer laufenden Transaktion; etwa gleich nach dem Anlegen eines Duplikats */
async function updateDocumentIn(tx: Tx, id: string, input: DocumentInput): Promise<void> {
  const previous = await lockOpen(tx, id);
  const parsed = documentInputSchema.parse(input);
  // Nur eine neue Zuordnung wird geprüft: ein Kontakt, der inzwischen kein Lieferant mehr ist, bleibt am Beleg
  if (parsed.supplierContactId && parsed.supplierContactId !== previous.supplierContactId) {
    const problem = await contactRoleProblem(tx, parsed.supplierContactId, "lieferant", "Lieferant nicht gefunden.");
    if (problem) throw new DocumentError(problem);
  }
  // Eigene Sachkonten (#270): am Beleg (bisheriges Formular) oder je Position, passend zur Kategorie; ein archiviertes nur,
  // wenn schon gewählt
  const bisherigePositionen = await loadPositionen(id, tx);
  const beleg = parsed.splits.length > 0 || parsed.positions.length > 0 ? { ownAccountId: null, category: null } : parsed;
  const bisher = { beleg: einzigePosition(bisherigePositionen)?.ownAccountId ?? null, zeilen: bisherigePositionen.map((p) => p.ownAccountId) };
  const [kontoProblem] = await documentOwnAccountProblems(tx, beleg, [...parsed.splits, ...parsed.positions], bisher);
  if (kontoProblem) throw new DocumentError(kontoProblem);
  const rate = await resolveRate(tx, parsed, previous, (await loadCompany(tx)).tageskurs);
  // Abrechnung über einen Zeitraum (#3005): Die Positionen bleiben die Aufstellung der Kosten, gebucht wird die Differenz aus
  // Aufwand und Zahlungen — sonst zählten die Abschläge doppelt. Die Aufteilung der Differenz auf die Steuersätze folgt dem
  // Verhältnis der Kostenpositionen; für die Positionen selbst gilt keine Steuer aus den Beträgen, die sind die Differenz.
  const abrechnung = parsed.abrechnung ?? null;
  if (abrechnung && parsed.currency !== "EUR")
    throw new DocumentError(
      "Eine Abrechnung über einen Zeitraum gibt es nur in Euro: Die Differenz wird im Verhältnis der Kosten auf die Steuersätze verteilt.",
    );
  const kosten = abrechnung ? positionenDerEingabe({ ...parsed, amounts: [] }, []) : null;
  const amounts = abrechnung
    ? abrechnungAmounts(kosten ?? [], abrechnung, parsed.amounts)
    : euroAmounts({ ...parsed, amounts: betraegeDerEingabe(parsed), exchangeRate: rate.exchangeRate });
  // Positionen (#1975): Beträge je Satz folgen aus ihnen; im bisherigen Formular aus Kategorie und Privatanteil daneben
  const positionen = kosten ?? positionenDerEingabe(parsed, amounts);
  await pruefeBelegKostenstellen(tx, positionen, bisherigePositionen);
  const category = belegKategorie(positionen);
  if (parsed.erstattetBezahltes) {
    const problem = erstattetBezahltesProblem(totalsOf(amounts, parsed.reverseCharge), parsed.reverseCharge, parsed.payment, category);
    if (problem) throw new DocumentError(problem);
    // Dieselbe Sperre wie bei jeder Änderung am gebuchten Beleg: Ein gemeldeter Zeitraum bleibt unberührt (#786)
    if (!previous.erstattetBezahltes && parsed.documentDate && (await periodReported(tx, parsed.documentDate))) {
      throw new DocumentError(
        "Der Belegmonat ist schon gemeldet; die Vorsteuerminderung ließe sich nach § 17 Abs. 1 Satz 2 UStG nicht mehr in ihm ziehen. Lass die Angabe weg oder nimm ein Belegdatum im laufenden Zeitraum.",
      );
    }
  }
  await schreibePositionen(tx, id, positionen);
  const {
    amounts: _amounts,
    splits: _splits,
    positions: _positions,
    asset,
    category: _category,
    ownAccountId: _konto,
    kost1Id: _kost1,
    kost2Id: _kost2,
    privateShare: _privat,
    averageTaxRate,
    lautBelegVerworfen,
    ...fields
  } = parsed;
  const nextState = { ...fields, applies: fields.averageTaxRateApplies, forRate: averageTaxRate, rates: amounts.map((a) => a.taxRate) };
  const averageTaxRateApplies = await confirmationOnSave(tx, previous, nextState);
  await tx
    .update(schema.documents)
    .set({
      ...fields,
      ...rate,
      // Geändert ist nicht mehr, was zum Buchen freigegeben wurde: Ein wartender Beleg ist wieder zu prüfen
      status: "neu",
      gbrPartnerNumber: null,
      wartendVon: null,
      // Kontierung und Privatanteil stehen nur in den Positionen (#1975)
      category: null,
      ownAccountId: null,
      privateShare: 0,
      // Eine Anlage hat eine Kategorie: Mit Aufteilung gibt es keine (Anlagegüter lassen sich nicht aufteilen)
      asset: category === "anlage" ? (asset ?? null) : null,
      supplierUstId: fields.supplierUstId.replace(/\s/g, "").toUpperCase(),
      ...totalsOf(amounts, fields.reverseCharge),
      averageTaxRateApplies,
      // Mit Beträgen von Hand gespeichert ist es ein Beleg (#2353): Einschätzung und Hinweis der KI fallen weg, ihre
      // übrige Antwort bleibt. Nur eine Notiz an einer Beilage ändert daran nichts
      ...(previous.extraction?.keinBeleg === true && amounts.length > 0
        ? { extraction: sql`${schema.documents.extraction} - 'keinBeleg'`, extractionError: ohneKeinBelegHinweis(previous.extractionError) }
        : {}),
      ...extractionNachSpeichern(previous, amounts.length > 0, lautBelegVerworfen),
      updatedAt: new Date(),
    })
    .where(eq(schema.documents.id, id));
  // Beträge zuletzt: Ihr Audit-Eintrag sperrt die Hash-Kette, Zeilen und Beleg prüfen davor ihre eigenen Konten
  // (Fremdschlüssel). Sonst wartete das Speichern mit der Kette auf ein Konto, das gerade jemand umbenennt (Deadlock).
  await tx.delete(schema.documentAmounts).where(eq(schema.documentAmounts.documentId, id));
  if (amounts.length > 0) {
    await tx.insert(schema.documentAmounts).values(amounts.map((a) => ({ documentId: id, ...a })));
  }
}

/**
 * Die Beträge je Satz einer Abrechnung (#3005): die Differenz, im Verhältnis der Kostenpositionen geteilt, dazu der
 * Vorsteueranteil je Satz aus der Eingabe. Lässt sich die Differenz nicht aufteilen, bleibt der Beleg stehen, statt eine
 * Aufteilung zu raten — die Positionen selbst bleiben die Aufstellung und tragen keine Beträge des Belegs.
 */
function abrechnungAmounts(
  kosten: readonly NeuePosition[],
  merker: AbrechnungMerker,
  gegeben: readonly { taxRate: BasisPoints; vorsteuerAnteil: BasisPoints | null }[],
) {
  const geteilt = abrechnungBetraege(
    kosten.map((p) => ({ taxRate: p.taxRate, net: p.net, tax: p.tax })),
    merker,
  );
  if (geteilt === null)
    throw new DocumentError(
      "Die Differenz der Abrechnung lässt sich nicht auf die Steuersätze der Kostenpositionen aufteilen; bitte Netto und Steuersatz der Positionen prüfen.",
    );
  return geteilt.map((a) => ({
    taxRate: a.taxRate,
    net: a.net,
    tax: a.tax,
    vorsteuerAnteil: gegeben.find((g) => g.taxRate === a.taxRate)?.vorsteuerAnteil ?? null,
    originalNet: null,
    originalTax: null,
  }));
}

/** Was beim Speichern aus `documents.extraction` fällt: verworfene Sätze laut Beleg (#1975), samt „kein Beleg“ (#2353) */
function extractionNachSpeichern(previous: Document, mitBetraegen: boolean, verworfen: readonly number[]) {
  const ohne = ohneVerworfeneSaetze(previous.extraction, verworfen);
  if (!ohne) return {};
  const { keinBeleg: _keinBeleg, ...rest } = ohne;
  return { extraction: previous.extraction?.keinBeleg === true && mitBetraegen ? rest : ohne };
}

export async function getDocument(id: string) {
  let [doc] = await db.select().from(schema.documents).where(eq(schema.documents.id, id));
  if (!doc) return null;
  // Nur lesend (Steuerberatung) bleibt der Beleg, wie er ist; freigeben darf ihn erst der Inhaber beim Öffnen
  if (doc.extractionStatus === "laeuft" && doc.extractionQueuePosition === null && !isRunning(id) && !isReadOnly()) {
    // Vor der Warteschlange (#1735) begonnen und vom Neustart abgebrochen: Beleg wieder freigeben statt ewig „läuft“.
    // Was mit Platz in der Warteschlange abbrach, reiht resumeExtractionQueue beim Start wieder ein
    [doc] = await withActor("system:auslesung", (tx) =>
      tx
        .update(schema.documents)
        .set({ extractionStatus: "fehler", extractionError: "Die Auslesung wurde unterbrochen. Bitte erneut auslesen oder von Hand ausfüllen." })
        .where(and(eq(schema.documents.id, id), eq(schema.documents.extractionStatus, "laeuft"), sql`${schema.documents.lockedAt} is null`))
        .returning(),
    );
    [doc] = doc ? [doc] : await db.select().from(schema.documents).where(eq(schema.documents.id, id));
    if (!doc) return null;
  }
  const amounts = await db.select().from(schema.documentAmounts).where(eq(schema.documentAmounts.documentId, id)).orderBy(desc(schema.documentAmounts.taxRate));
  return { document: doc, amounts, positionen: await loadPositionen(id) };
}

/** Bucht den Beleg (Aufwand + Vorsteuer an Verbindlichkeiten bzw. Privateinlage) und sperrt ihn. */
export async function bookDocument(actor: string, id: string, optionen: BelegBuchenOptionen = {}): Promise<void> {
  await withActor(actor, (tx) => bookDocumentIn(tx, id, optionen));
}

/** Wie bookDocument, in einer laufenden Transaktion; etwa zusammen mit der Zuordnung im Bankabgleich */
export async function bookDocumentIn(tx: Tx, id: string, optionen: BelegBuchenOptionen = {}): Promise<void> {
  const doc = await lockOpen(tx, id);
  // Kasse vor der ersten Buchung sperren, wie beim Kassenbuch selbst (siehe lockCash)
  if (doc.payment === "kasse") await lockCash(tx);
  const company = await openBooks(tx);
  const amounts = await tx.select().from(schema.documentAmounts).where(eq(schema.documentAmounts.documentId, id));
  const positionen = await loadPositionen(id, tx);
  // Abziehbarer Anteil der Vorsteuer: beim Buchen am Beleg festgehalten, damit spätere Auswertungen stimmen
  const { vorsteuerAnteil, wirksameBetraege } = wirksameVorsteuer(company, doc, amounts, positionen);
  const vorsteuerAbzug = wirksameBetraege.some((a) => a.vorsteuerAnteil > 0);
  // Vor der Prüfung, die die Anlage an diesem Tag prüft; ohne Belegdatum lehnt die Prüfung ab
  const tag = await belegBuchungstagIn(tx, doc, company);
  // Kurs des Monats noch nicht veröffentlicht: Alles andere muss passen, dann wartet der Beleg und applyPublishedRates
  // bucht ihn mit dem Kurs, sobald er da ist. Jede Änderung am Beleg nimmt das zurück (updateDocumentIn)
  const kursMonat = kursAusstehend(doc, company.tageskurs);
  await pruefeBuchungsreife(tx, doc, amounts, positionen, company, wirksameBetraege, tag, kursMonat !== null);
  if (kursMonat) {
    // Wer freigibt, gibt auch die spätere Buchung frei: Der Akteur der Transaktion bleibt am Beleg (siehe wartendBuchen)
    const [{ actor }] = (await tx.execute(sql`select current_setting('haben.actor', true) as actor`)) as unknown as [{ actor: string | null }];
    await tx
      .update(schema.documents)
      .set({ status: "wartend", gbrPartnerNumber: optionen.gbrPartnerNumber ?? null, wartendVon: actor || null, wartendFehler: null, updatedAt: new Date() })
      .where(eq(schema.documents.id, id));
    return;
  }
  const buchungstag = tag!;

  // Je Satz die Beträge vom Beleg übernehmen, nicht nachrechnen: die Steuer steht auf der Rechnung.
  const totals = belegSummen(doc, amounts);
  const asset = belegKategorie(positionen) === "anlage" ? doc.asset : null;
  const now = new Date();
  // Bar oder privat bezahlt und früher gebucht (#2147): der Beleg gegen Verbindlichkeiten, die Zahlung zum Belegdatum;
  // dann parkt er wie über die Bank bezahlt, die Zahlung zum Belegdatum gibt den Rest der Steuer nach § 13b frei (#2182)
  const { lines, getrennt, wieBank } = await belegbuchungPlanen(tx, doc, amounts, positionen, company, buchungstag);
  const gesellschafter = await belegGesellschafter(tx, company, lines, getrennt && doc.payment === "privat", optionen.gbrPartnerNumber);
  const entryId = await bucheBelegzeilen(tx, company, {
    date: buchungstag,
    description: `Beleg ${doc.invoiceNumber || doc.filename} · ${doc.supplierName}`,
    sourceType: "document",
    sourceId: id,
    gbrPartnerNumber: gesellschafter.beleg,
    lines,
  });
  // Leistung beim Buchen noch nicht ausgeführt: Die Vorsteuer verlässt das Zwischenkonto im Monat der Ausführung (#693),
  // nicht erst mit der Zahlung. Die Freigabe entsteht als eigene Buchung, damit der Beleg selbst unverändert bleibt.
  if (leistungNochNichtAusgefuehrt(wieBank, positionen)) await freigabeAmAusfuehrung(tx, wieBank, company, getrennt ? doc.documentDate : null);
  // zahlungGetrennt wie in belegbuchungPlanen, hier für den Typ der Bezahlung
  const zahlungId = zahlungGetrennt(doc, buchungstag) ? await belegZahlungBuchen(tx, company, doc, totals.gross, gesellschafter.zahlung) : entryId;
  // Bar aus der Kasse: Zeile im Kassenbuch; lehnt ab, wenn der Bestand dadurch negativ würde
  if (doc.payment === "kasse") {
    await addDocumentCashEntry(tx, {
      id,
      date: doc.documentDate!,
      gross: totals.gross,
      text: `${doc.supplierName}${doc.invoiceNumber ? ` · ${doc.invoiceNumber}` : ""}`,
      journalEntryId: zahlungId,
    });
  }
  // Vor dem Sperren festhalten: Entwürfe erben, gebuchte Satzzeilen tragen stets die tatsächlich angewandten Werte.
  for (const a of wirksameBetraege)
    await tx.update(schema.documentAmounts).set({ vorsteuerAnteil: a.vorsteuerAnteil }).where(eq(schema.documentAmounts.id, a.id));
  await tx
    .update(schema.documents)
    .set({ status: "gebucht", gbrPartnerNumber: null, wartendVon: null, wartendFehler: null, vorsteuerAbzug, vorsteuerAnteil, lockedAt: now, updatedAt: now })
    .where(eq(schema.documents.id, id));
  if (asset) await anlageAusBeleg(tx, id, asset, positionen, company, buchungstag, totals.net, wirksameBetraege);
}

/** Nur ungebuchte Belege lassen sich löschen; die Datei geht mit, solange sie sonst niemand nutzt. */
export async function deleteDocument(actor: string, id: string): Promise<void> {
  const { sha256, shared } = await withActor(actor, async (tx) => {
    const doc = await lockOpen(tx, id);
    await tx.delete(schema.documents).where(eq(schema.documents.id, id));
    return { sha256: doc.sha256, shared: await fileInUse(tx, doc.sha256) };
  });
  if (!shared) await removeFile(sha256);
}

/** Vorsteuer aus gebuchten Belegen eines Monats oder Quartals (nach Belegdatum), für Kz 66; ohne die vorgetragene aus einer Eröffnung */
export async function inputTaxForPeriod(period: VatPeriod): Promise<number> {
  const { start, end } = periodRange(period);
  const company = await loadCompany();
  const vorsteuer = Object.values(ACCOUNTS[company.kontenrahmen].vorsteuer);
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${schema.journalLines.debit} - ${schema.journalLines.credit}), 0)` })
    .from(schema.journalLines)
    .innerJoin(schema.journalEntries, eq(schema.journalEntries.id, schema.journalLines.entryId))
    .where(
      and(
        gte(schema.journalEntries.date, start),
        lt(schema.journalEntries.date, end),
        inArray(schema.journalLines.account, vorsteuer),
        ne(schema.journalEntries.sourceType, "eroeffnung"),
      ),
    );
  return Number(row?.total ?? 0);
}
