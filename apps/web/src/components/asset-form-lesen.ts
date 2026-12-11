import {
  allowsMemoValue,
  type AssetKind,
  type AssetMethod,
  type CarDrive,
  type CarPrivateUse,
  formatDecimal,
  formatDegressiveRate,
  maxDegressiveRate,
  openingDateIssue,
  parseEuro,
  type PrivateUseRate,
  privateUseMonth,
  suggestedPrivateUseRate,
  usesUsefulLife,
} from "@haben/core";
import { parseUsefulLifeMonths } from "../lib/format.ts";
import { parseRatePercent, ratePercentText } from "./AssetMethodOptions.tsx";
import type { AssetFormValues } from "./AssetForm.tsx";

/*
 * Stand des Formulars für eine Anlage (AssetForm.tsx) und was daraus folgt: gelesene Beträge, Vorschlag für die
 * Privatnutzung, Fehler je Feld und die Werte zum Speichern. Ohne React, damit es sich für sich prüfen lässt.
 */

/** Bearbeitbarer Stand; Beträge, Jahre und Satz als getippter Text */
export type AssetState = {
  name: string;
  kind: AssetKind;
  method: AssetMethod;
  acquisitionDate: string;
  cost: string;
  years: string;
  rateText: string;
  linearFrom: string;
  memoValue: boolean;
  openingDate: string;
  openingBookValue: string;
  kost1Id: string | null;
  disposalDate: string;
  /** Art des Abgangs (#1970): Verkauf oder Verschrottung, oder Entnahme ins Privatvermögen (nur Einzelunternehmen) */
  disposalKind: "abgang" | "entnahme";
  withdrawalValue: string;
  withdrawalInputVat: boolean;
  note: string;
  privateUsed: boolean;
  listPrice: string;
  drive: CarDrive;
  rate: PrivateUseRate;
  /** Satz von Hand gewählt; sonst folgt er dem Vorschlag */
  rateTouched: boolean;
  vat: boolean;
};

/** `inputVatDefault`: Vorbelegung „Beim Kauf Vorsteuer gezogen“ für eine neue Entnahme, aus dem Anschaffungsbeleg */
export function assetState(initial: AssetFormValues, inputVatDefault = false): AssetState {
  return {
    name: initial.name,
    kind: initial.kind,
    method: initial.method,
    acquisitionDate: initial.acquisitionDate,
    cost: initial.cost ? formatDecimal(initial.cost) : "",
    years: initial.usefulLifeMonths ? String(initial.usefulLifeMonths / 12) : "",
    rateText: ratePercentText(initial.degressiveRate),
    linearFrom: initial.linearFromYear ? String(initial.linearFromYear) : "",
    memoValue: initial.memoValue,
    openingDate: initial.openingDate,
    openingBookValue: initial.openingDate ? formatDecimal(initial.openingBookValue) : "",
    kost1Id: initial.kost1Id,
    disposalDate: initial.disposalDate ?? "",
    disposalKind: initial.disposalWithdrawal ? "entnahme" : "abgang",
    withdrawalValue: initial.disposalWithdrawal ? formatDecimal(initial.disposalWithdrawal.value) : "",
    withdrawalInputVat: initial.disposalWithdrawal?.inputVat ?? inputVatDefault,
    note: initial.note,
    privateUsed: initial.privateUse !== null,
    listPrice: initial.privateUse ? formatDecimal(initial.privateUse.listPrice) : "",
    drive: initial.privateUse?.drive ?? "elektro",
    rate: initial.privateUse?.rate ?? 25,
    rateTouched: initial.privateUse !== null,
    vat: initial.privateUse?.vat ?? true,
  };
}

/** Name des Felds für den Satz der degressiven AfA, wie er über dem Feld steht (ohne „(degressiv)“) */
const SATZ = "Abschreibungssatz in %";

export type AssetErrorKey = "name" | "acquisitionDate" | "cost" | "years" | "rate" | "linearFrom" | "openingDate" | "opening" | "listPrice" | "withdrawalValue";

function privateUseOf(v: AssetState) {
  const parsedListPrice = parseEuro(v.listPrice);
  // Satz folgt Antrieb, Listenpreis und Anschaffungsdatum, bis er von Hand gewählt wurde (ohne Datum: 1 %)
  const suggestion = suggestedPrivateUseRate(v.drive, parsedListPrice ?? 0, v.acquisitionDate);
  const effectiveRate = v.rateTouched ? v.rate : suggestion;
  const privateUse: CarPrivateUse | null =
    v.kind === "kfz" && v.privateUsed && parsedListPrice ? { listPrice: parsedListPrice, drive: v.drive, rate: effectiveRate, vat: v.vat } : null;
  const privateUseValid = v.kind !== "kfz" || !v.privateUsed || (parsedListPrice !== null && parsedListPrice > 0);
  return { suggestion, effectiveRate, privateUse, privateUseValid, monthly: privateUse ? privateUseMonth(privateUse) : null };
}

/**
 * Meldung an einem Betragsfeld mit dem Namen über ihm (ohne „(€)“); `ueberNull` verlangt mehr als 0, sonst reicht 0.
 * `mehrzahl` für Namen wie „Anschaffungskosten“.
 */
function betragFehler(feld: string, text: string, { ueberNull = false, mehrzahl = false } = {}): string | null {
  const cents = parseEuro(text);
  if (text.trim() === "") return `${feld} ${mehrzahl ? "fehlen" : "fehlt"}.`;
  if (cents === null) return `${feld} ${mehrzahl ? "sind" : "ist"} kein gültiger Betrag.`;
  if (ueberNull && cents <= 0) return `${feld} ${mehrzahl ? "müssen" : "muss"} über 0 sein.`;
  return !ueberNull && cents < 0 ? `${feld} ${mehrzahl ? "dürfen" : "darf"} nicht negativ sein.` : null;
}

/** Entnahme nur mit Abgangsdatum; `valid` ist false, solange der Entnahmewert fehlt */
function withdrawalOf(v: AssetState) {
  if (!v.disposalDate || v.disposalKind !== "entnahme") return { withdrawal: null, valid: true };
  const value = parseEuro(v.withdrawalValue);
  return value !== null && value >= 0 ? { withdrawal: { value, inputVat: v.withdrawalInputVat }, valid: true } : { withdrawal: null, valid: false };
}

/**
 * Alles, was das Formular aus dem Stand braucht; `values` ist null, solange ein Feld nicht stimmt. `openingLocked`:
 * Der erste Tag in Haben ist gespeichert und gesperrt; eine alte Angabe hält dann das Speichern nicht auf.
 */
export function readAsset(v: AssetState, showOpening: boolean, openingLocked = false) {
  const parsedCost = parseEuro(v.cost);
  const parsedOpening = parseEuro(v.openingBookValue);
  const lifeMonths = parseUsefulLifeMonths(v.years);
  const lifeValid = !usesUsefulLife(v.method) || lifeMonths !== null;
  const parsedRate = parseRatePercent(v.rateText);
  const linearFrom = v.linearFrom.trim();
  const parsedLinearFrom = /^\d{4}$/.test(linearFrom) ? Number(linearFrom) : linearFrom ? Number.NaN : null;
  const privat = privateUseOf(v);
  const entnahme = withdrawalOf(v);
  // Der erste Tag in Haben ist ein Monatserster oder der Anschaffungstag; gesperrt gilt, was gespeichert ist (#2714)
  const openingValid =
    !showOpening ||
    openingLocked ||
    (Boolean(v.openingDate) && parsedOpening !== null && parsedOpening >= 0 && openingDateIssue(v.openingDate, v.acquisitionDate) === null);
  // Über dem Höchstsatz (§ 7 Abs. 2 EStG) ist ein Fehler am Satz, wie der Hinweis darunter sagt
  const maxRate = v.method === "degressiv" && v.acquisitionDate && lifeMonths ? maxDegressiveRate(v.acquisitionDate, lifeMonths) : null;
  const rateAboveMax = parsedRate !== null && maxRate !== null && parsedRate > maxRate ? `${SATZ} darf höchstens ${formatDegressiveRate(maxRate)} sein.` : null;
  const errors: Record<AssetErrorKey, string | null> = {
    name: v.name.trim() === "" ? "Bezeichnung fehlt." : null,
    acquisitionDate: v.acquisitionDate ? null : "Anschaffungsdatum fehlt.",
    cost: betragFehler("Anschaffungskosten netto", v.cost, { ueberNull: true, mehrzahl: true }),
    years: lifeValid ? null : v.years.trim() === "" ? "Nutzungsdauer in Jahren fehlt." : "Nutzungsdauer in Jahren muss über 0 liegen und ganze Monate ergeben.",
    rate: v.method !== "degressiv" ? null : Number.isNaN(parsedRate) ? `${SATZ} muss eine Zahl sein.` : rateAboveMax,
    linearFrom: v.method === "degressiv" && Number.isNaN(parsedLinearFrom) ? "Linear ab Jahr muss vierstellig sein." : null,
    openingDate: !showOpening || openingLocked ? null : !v.openingDate ? "Erster Tag in Haben fehlt." : openingDateIssue(v.openingDate, v.acquisitionDate),
    opening: showOpening ? betragFehler("Restbuchwert zum Vortag", v.openingBookValue) : null,
    listPrice: privat.privateUseValid ? null : betragFehler("Bruttolistenpreis", v.listPrice, { ueberNull: true }),
    withdrawalValue: entnahme.valid ? null : betragFehler("Entnahmewert netto", v.withdrawalValue),
  };
  const degressiveValid = v.method !== "degressiv" || (!Number.isNaN(parsedRate) && !Number.isNaN(parsedLinearFrom));
  const valid =
    privat.privateUseValid &&
    entnahme.valid &&
    v.name.trim() !== "" &&
    Boolean(v.acquisitionDate) &&
    parsedCost !== null &&
    parsedCost > 0 &&
    lifeValid &&
    degressiveValid &&
    openingValid;
  const values: AssetFormValues | null = valid
    ? {
        name: v.name.trim(),
        kind: v.kind,
        method: v.method,
        acquisitionDate: v.acquisitionDate,
        cost: parsedCost!,
        usefulLifeMonths: usesUsefulLife(v.method) ? lifeMonths : null,
        degressiveRate: v.method === "degressiv" ? parsedRate : null,
        linearFromYear: v.method === "degressiv" ? parsedLinearFrom : null,
        // Ein ausgeblendetes Häkchen (GWG, Sammelposten, Computer) geht nicht mit
        memoValue: allowsMemoValue(v.method) && v.memoValue,
        openingDate: v.openingDate,
        openingBookValue: parsedOpening ?? 0,
        kost1Id: v.kost1Id,
        disposalDate: v.disposalDate || null,
        disposalWithdrawal: entnahme.withdrawal,
        privateUse: privat.privateUse,
        note: v.note,
      }
    : null;
  return { lifeMonths, suggestion: privat.suggestion, effectiveRate: privat.effectiveRate, monthly: privat.monthly, errors, values };
}
