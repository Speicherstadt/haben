/**
 * Rechtsform des Unternehmens. Sie bestimmt, wohin Geld zwischen Unternehmen und Inhaber bzw. Gesellschafter gebucht wird
 * und welche Erklärungen es gibt: Ein Einzelunternehmen hat Privatkonten, EÜR und Einkommensteuer. Eine Kapitalgesellschaft
 * (GmbH, UG) hat kein Privat; was zwischen ihr und dem Gesellschafter fließt, steht auf dem Gesellschafter-Verrechnungskonto.
 * Die GbR mit EÜR verwendet Einlagen und Entnahmen. Die Gewinnanteile werden gesondert und einheitlich festgestellt (§ 180 AO).
 */
export const RECHTSFORMEN = {
  einzelunternehmen: "Einzelunternehmen",
  ek: "Eingetragene Kaufleute (e.K.)",
  gbr: "GbR (mit EÜR)",
  gmbh: "GmbH",
  ug: "UG (haftungsbeschränkt)",
} as const;

export type Rechtsform = keyof typeof RECHTSFORMEN;

export const RECHTSFORM_KEYS = Object.keys(RECHTSFORMEN) as [Rechtsform, ...Rechtsform[]];

/** Die Handelsregistereintragung ändert den Inhaber und die Privatkonten des Einzelunternehmens nicht (#677). */
export function isEinzelunternehmen(rechtsform: Rechtsform): rechtsform is "einzelunternehmen" | "ek" {
  return rechtsform === "einzelunternehmen" || rechtsform === "ek";
}

/** Nur der Statuswechsel innerhalb desselben Einzelunternehmens lässt die bisherigen Buchungen unverändert zu. */
export function rechtsformBuchungsgleich(von: Rechtsform, nach: Rechtsform): boolean {
  return von === nach || (isEinzelunternehmen(von) && isEinzelunternehmen(nach));
}

/** GmbH und UG sind Kapitalgesellschaften (§ 1 Abs. 1 Nr. 1 KStG), sie bilanzieren und haben keine Privatsphäre */
export function isKapitalgesellschaft(rechtsform: Rechtsform): rechtsform is "gmbh" | "ug" {
  return rechtsform === "gmbh" || rechtsform === "ug";
}

/** Ob es in dieser Rechtsform einen Privatanteil gibt (Prozent am Beleg oder Privatentnahme, #1975); GmbH und UG kennen kein Privat */
export function privatZulaessig(rechtsform: Rechtsform): boolean {
  return !isKapitalgesellschaft(rechtsform);
}

/** Bezeichnungen für Geld zwischen Unternehmen und Inhaber bzw. Gesellschafter, je nach Rechtsform */
export interface OwnerLabels {
  /** Bankumsatz ohne Rechnung oder Beleg */
  bank: string;
  /** Beleg, den der Inhaber bzw. Gesellschafter aus eigenem Geld bezahlt hat */
  documentPaid: string;
  /** Kassenbuch: Geld in die Kasse und aus der Kasse */
  cashIn: string;
  cashOut: string;
}

const PERSON_LABELS: OwnerLabels = {
  bank: "Privat (Entnahme oder Einlage)",
  documentPaid: "Privat bezahlt (Privateinlage)",
  cashIn: "Einlage",
  cashOut: "Entnahme",
};

const GESELLSCHAFT_LABELS: OwnerLabels = {
  bank: "Gesellschafter (Verrechnungskonto)",
  documentPaid: "Vom Gesellschafter ausgelegt (Verrechnungskonto)",
  cashIn: "Vom Gesellschafter",
  cashOut: "An den Gesellschafter",
};

export function ownerLabels(rechtsform: Rechtsform): OwnerLabels {
  return isKapitalgesellschaft(rechtsform) ? GESELLSCHAFT_LABELS : PERSON_LABELS;
}
