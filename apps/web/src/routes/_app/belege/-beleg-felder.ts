import {
  formatDecimal,
  formatExchangeRate,
  istTabellenkurs,
  taxOf,
  type AssetKind,
  type AssetMethod,
  type BasisPoints,
  type SelfAssessedTax,
} from "@haben/core";
import { useRef, useState } from "react";
import { formatVorsteuerAnteil } from "../../../components/VorsteuerAnteil.tsx";
import { inWeitereAngaben } from "../../../components/WeitereAngaben.tsx";
import { confirmedRateOnLoad, taxRateDate } from "../../../lib/tax-rate-field.ts";
import type { Detail } from "./-beleg-vorschau.tsx";
import { type Basis, neuePosition, type PositionState, type SteuerLautBeleg } from "./-beleg-positionen.ts";
import { abweichendeSteuer, positionenAusDetail } from "./-beleg-laden.ts";
import { gelesenOhnePosition } from "./-beleg-satz-vom-beleg.ts";

// Eingabestand des Belegformulars: Felder und Positionen (useDocumentForm in -beleg-zustand.ts)

/** Lieferant, Daten, Zahlung, Notiz und Anlage, vorbelegt mit dem gespeicherten Stand */
function useBelegdatenFields(doc: Detail["document"]) {
  const [supplierName, setSupplierName] = useState(doc.supplierName);
  const [supplierUstId, setSupplierUstId] = useState(doc.supplierUstId);
  const [supplierContactId, setSupplierContactId] = useState<string | null>(doc.supplierContactId);
  /** Getippter Name, wenn der Dialog für einen neuen Lieferanten offen ist; null = geschlossen */
  const [newSupplierName, setNewSupplierName] = useState<string | null>(null);
  const [invoiceNumber, setInvoiceNumber] = useState(doc.invoiceNumber);
  const [documentDate, setDocumentDate] = useState(doc.documentDate ?? "");
  const [dueDate, setDueDate] = useState(doc.dueDate ?? "");
  // Leistungszeitraum (#693): worauf sich die Leistung bezieht, nicht wann die Rechnung kam
  const [serviceFrom, setServiceFrom] = useState(doc.serviceFrom ?? "");
  const [serviceTo, setServiceTo] = useState(doc.serviceTo ?? "");
  const [payment, setPayment] = useState(doc.payment);
  // Angaben zur Anlage bei Kategorie „anlage“; Vorschläge laut AfA-Tabelle
  const [assetName, setAssetName] = useState(doc.asset?.name ?? "");
  const [assetKind, setAssetKind] = useState<AssetKind>(doc.asset?.kind ?? "edv");
  const [assetMethod, setAssetMethod] = useState<AssetMethod>(doc.asset?.method ?? "digital");
  const [assetYears, setAssetYears] = useState(doc.asset?.usefulLifeMonths ? String(doc.asset.usefulLifeMonths / 12) : "");
  const [note, setNote] = useState(doc.note);
  return {
    supplierName,
    setSupplierName,
    supplierUstId,
    setSupplierUstId,
    supplierContactId,
    setSupplierContactId,
    newSupplierName,
    setNewSupplierName,
    invoiceNumber,
    setInvoiceNumber,
    documentDate,
    setDocumentDate,
    dueDate,
    setDueDate,
    serviceFrom,
    setServiceFrom,
    serviceTo,
    setServiceTo,
    payment,
    setPayment,
    assetName,
    setAssetName,
    assetKind,
    setAssetKind,
    assetMethod,
    setAssetMethod,
    assetYears,
    setAssetYears,
    note,
    setNote,
  };
}

/** Vorsteuer, § 13b und Währung; dazu, ob „Weitere Angaben“ offen stehen */
function useSteuerFields(doc: Detail["document"], issues: Detail["issues"], rates: readonly BasisPoints[], anteilWeichtAb: boolean) {
  // Leer = Firmenvorgabe, sonst wirtschaftlich zugeordneter Anteil mit bis zu zwei Nachkommastellen.
  const [vorsteuerAnteil, setVorsteuerAnteil] = useState(formatVorsteuerAnteil(doc.vorsteuerAnteil));
  // Gutschrift erstattet bereits Bezahltes (#786): die Vorsteuerminderung wartet auf den Ausgleich
  const [erstattetBezahltes, setErstattetBezahltes] = useState(doc.erstattetBezahltes);
  // Der eigene Satz, für den der Haken „Durchschnittssatz eines Land- oder Forstwirts“ (§ 24 UStG, #696) gesetzt ist; ein
  // anderer eigener Satz danach braucht einen neuen (averageRateConfirmed)
  const [confirmedRate, setConfirmedRate] = useState<BasisPoints | null>(() =>
    confirmedRateOnLoad(
      doc.averageTaxRateApplies,
      rates,
      taxRateDate({ documentDate: doc.documentDate ?? "", serviceFrom: doc.serviceFrom ?? "", serviceTo: doc.serviceTo ?? "" }),
    ),
  );
  const [reverseCharge, setReverseCharge] = useState<SelfAssessedTax | null>(doc.reverseCharge ?? null);
  // Teilleistungen je Monat bei § 13b mit EU-Leistung (#2182); geschickt wird es nur, wo es gilt (teilleistungenWaehlbar)
  const [teilleistungen13b, setTeilleistungen13b] = useState(doc.teilleistungen13b);
  const [currency, setCurrency] = useState(doc.currency);
  const [exchangeRate, setExchangeRate] = useState(doc.exchangeRate ? formatExchangeRate(doc.exchangeRate) : "");
  const [exchangeRateDate, setExchangeRateDate] = useState(istTabellenkurs(doc.exchangeRateSource) ? "" : (doc.exchangeRateDate ?? ""));
  // Der übernommene USt-Kurs beim Öffnen: steht er unverändert im Feld, schickt das Formular keinen Kurs (#2138)
  const [exchangeRateGeladen] = useState(istTabellenkurs(doc.exchangeRateSource) ? doc.exchangeRate : null);
  // „Weitere Angaben“ stehen offen, wo sie gebraucht werden: bei Fremdwährung (Kurs) und wenn ein Hinweis „Vor dem Buchen“ an
  // einem Feld darin liegt, etwa an der USt-IdNr. beim Erwerb
  // Dazu bei anteiligem Vorsteuerabzug: Gilt laut Firmendaten keiner (ohne Vorsteuerabzug) oder steht am Beleg ein eigener
  // Anteil, steht das Feld offen; sonst braucht es fast niemand (#433)
  const [weitereOffen, setWeitereOffen] = useState(() => doc.currency !== "EUR" || issues.some((issue) => inWeitereAngaben(issue.feld)) || anteilWeichtAb);
  return {
    vorsteuerAnteil,
    setVorsteuerAnteil,
    erstattetBezahltes,
    setErstattetBezahltes,
    confirmedRate,
    setConfirmedRate,
    reverseCharge,
    setReverseCharge,
    teilleistungen13b,
    setTeilleistungen13b,
    currency,
    setCurrency,
    exchangeRate,
    setExchangeRate,
    exchangeRateDate,
    setExchangeRateDate,
    exchangeRateGeladen,
    weitereOffen,
    setWeitereOffen,
  };
}

/** Die Felder des Belegs außer den Positionen */
export function useDocumentFields(doc: Detail["document"], issues: Detail["issues"], rates: readonly BasisPoints[], anteilWeichtAb = false) {
  return { ...useBelegdatenFields(doc), ...useSteuerFields(doc, issues, rates, anteilWeichtAb) };
}

export type DocumentFields = ReturnType<typeof useDocumentFields>;

/**
 * Positionen, Basis der Beträge, Steuer und Vorsteueranteil je Satz, Gesamt laut Beleg und ob etwas ungespeichert ist.
 * Bei § 13b und Erwerb stehen die Beträge netto, gezahlt wird ohne Steuer; sonst brutto wie auf dem Beleg.
 */
export function useDocumentRows(data: Detail, calculateInitialTax: boolean) {
  const { document: doc, amounts } = data;
  const fremd = doc.currency !== "EUR";
  // Netto bei § 13b und Erwerb (gezahlt wird ohne Steuer) und wenn die Auslesung Belegzeilen gelesen hat: Die stehen netto
  // auf dem Beleg, so zeigen die Positionen sie wie gelesen
  const [basis, setBasis] = useState<Basis>(doc.reverseCharge || data.lautBeleg?.zeilen ? "netto" : "brutto");
  const [positionen, setPositionen] = useState<PositionState[]>(() => {
    const geladen = positionenAusDetail(data.positionen, amounts, fremd, basis);
    return geladen.length > 0 ? geladen : [neuePosition([], 1900)];
  });
  // Steuer laut Beleg je Satz: ausgelesen (KI, E-Rechnung) steht sie da, wie sie auf dem Beleg steht; von Hand erfasst nur,
  // wo sie von der gerechneten abweicht, sonst folgt sie dem Netto der Positionen. Bei § 13b rechnet Haben sie immer
  const ausBeleg = doc.extractedBy !== null && doc.extractedBy !== "manuell";
  // Gelesene Sätze ohne Beträge am Beleg („Satz falsch ausgelesen“) stehen als eigene Zeile mit ihrer gelesenen Steuer
  const [ohnePosition] = useState(() =>
    gelesenOhnePosition(
      data.lautBeleg,
      amounts.map((a) => a.taxRate),
      Boolean(doc.reverseCharge) || doc.status === "gebucht",
    ),
  );
  const [steuerLautBeleg, setSteuerLautBeleg] = useState<SteuerLautBeleg>(() =>
    doc.reverseCharge
      ? {}
      : {
          ...ohnePosition.steuer,
          ...Object.fromEntries(
            abweichendeSteuer(data.positionen, amounts, fremd, ausBeleg).map((a) => [a.taxRate, formatDecimal((fremd ? a.originalTax : a.tax) ?? 0)]),
          ),
        },
  );
  // Sätze laut Beleg ohne Position (-beleg-satz-vom-beleg.ts) und gelesene, die korrigiert oder entfernt sind
  const [zusatzSaetze, setZusatzSaetze] = useState<BasisPoints[]>(ohnePosition.zusatz);
  const [verworfeneSaetze, setVerworfeneSaetze] = useState<BasisPoints[]>([]);
  // Sätze, deren Steuer laut Beleg Haben selbst festhielt (Umschalten brutto ↔ netto, Rest als Position netto): Ändert
  // sich danach ein Betrag des Satzes, rechnet Haben sie wieder (updatePosition); eine eingetippte Steuer bleibt
  const steuerGehalten = useRef(new Set<BasisPoints>());
  // Vorsteueranteil je Satz (§ 15 Abs. 4 UStG); leer erbt den Anteil des Belegs
  const [vorsteuerAnteile, setVorsteuerAnteile] = useState<Record<number, string>>(() =>
    Object.fromEntries(amounts.map((a) => [a.taxRate, formatVorsteuerAnteil(a.vorsteuerAnteil)])),
  );
  // Gesamt laut Beleg (#1975), nur zum Abgleich; leer = kein Abgleich
  const [gesamt, setGesamt] = useState(doc.statedGross === null ? "" : formatDecimal(doc.statedGross));
  // Altbestand mit § 13b: Die frühere Maske ließ die selbst geschuldete Steuer von Hand ändern; Haben rechnet sie neu, und
  // der Beleg gilt als geändert, damit auch „Buchen“ sie zuerst speichert
  const [dirty, setDirty] = useState(
    () => calculateInitialTax && amounts.some((a) => (fremd ? (a.originalTax ?? 0) : a.tax) !== taxOf(fremd ? (a.originalNet ?? 0) : a.net, a.taxRate)),
  );
  return {
    basis,
    setBasis,
    positionen,
    setPositionen,
    steuerLautBeleg,
    setSteuerLautBeleg,
    zusatzSaetze,
    setZusatzSaetze,
    verworfeneSaetze,
    setVerworfeneSaetze,
    steuerGehalten,
    vorsteuerAnteile,
    setVorsteuerAnteile,
    gesamt,
    setGesamt,
    dirty,
    setDirty,
  };
}

export type DocumentRows = ReturnType<typeof useDocumentRows>;
