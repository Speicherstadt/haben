import { formatDate } from "../../../lib/format.ts";
import type { IncomingInvoice } from "@haben/dokumente";
import { isCancellation } from "./fremdstorno-pruefung.ts";

/*
 * Prüfung der E-Rechnung eines Stornos oder einer Rechnungskorrektur aus dem Fremdsystem zu einer Rechnung vor dem Start
 * in Haben (#2911), ohne Datenbank. Die Rechnung steht in den alten Büchern; Haben bucht nur die Minderung je Steuersatz,
 * voll oder teilweise. Bezug ist die vorausgegangene Rechnung BG-3 (BT-25 Nummer, BT-26 Datum) nach EN 16931.
 */

const SAETZE = new Set([0, 700, 1900]);

/** Steuerkategorien (UNCL 5305), die Haben hier übernimmt: S und Z regulär, E nur als Kleinunternehmer (§ 19 UStG) */
const KATEGORIEN = { regulaer: new Set(["S", "Z"]), kleinunternehmer: new Set(["E"]) } as const;

export type KorrekturBehandlung = keyof typeof KATEGORIEN;

/** Die Rechnung, auf die sich die Korrektur bezieht, mit Datum; sonst null */
export function rechnungDerKorrektur(xml: IncomingInvoice): { number: string; issueDate: string } | null {
  const refs = xml.precedingInvoices ?? [];
  const ref = refs[0];
  return refs.length === 1 && ref?.issueDate ? { number: ref.number, issueDate: ref.issueDate } : null;
}

/** Die Behandlung nach den Steuerkategorien der E-Rechnung, null bei einer, die Haben hier nicht übernimmt */
export function behandlungDerKorrektur(xml: IncomingInvoice): KorrekturBehandlung | null {
  for (const behandlung of ["regulaer", "kleinunternehmer"] as const)
    if (xml.taxes.length > 0 && xml.taxes.every((t) => KATEGORIEN[behandlung].has(t.category))) return behandlung;
  return null;
}

/**
 * Was gegen die Übernahme spricht, oder null. `start` ist der erste Tag in Haben (null: noch keiner), `input` die bestätigten
 * Angaben; ohne sie prüft der Vorschlag beim Einlesen nur die Datei.
 */
export function korrekturVorStartProblem(xml: IncomingInvoice, start: string | null, input?: { number: string; issueDate: string }): string | null {
  if (!isCancellation(xml)) return "Die E-Rechnung ist weder Gutschrift noch Korrektur mit negativem Betrag.";
  if (xml.currency !== "EUR") return `Die E-Rechnung lautet auf ${xml.currency}; Haben übernimmt hier nur Euro.`;
  if (input && xml.number !== input.number) return `Die E-Rechnung trägt die Nummer ${xml.number} statt ${input.number}.`;
  if (input && xml.issueDate !== input.issueDate) return `Die E-Rechnung trägt das Datum ${xml.issueDate} statt ${input.issueDate}.`;
  const refs = xml.precedingInvoices ?? [];
  if (refs.length === 0) return "Die E-Rechnung nennt keine Rechnung (BT-25).";
  if (refs.length > 1) return "Die E-Rechnung nennt mehrere Rechnungen (BT-25); Haben übernimmt hier nur eine Korrektur zu genau einer Rechnung.";
  const rechnung = rechnungDerKorrektur(xml);
  if (!rechnung) return `Die E-Rechnung nennt kein Datum der Rechnung ${refs[0]!.number} (BT-26).`;
  if (!start) return "In Haben ist noch nichts gebucht; der Start in Haben steht noch nicht fest.";
  if (rechnung.issueDate >= start)
    return `Die Rechnung ${rechnung.number} vom ${formatDate(rechnung.issueDate)} liegt nicht vor dem Start in Haben (${formatDate(start)}); übernimm zuerst die Rechnung.`;
  if (xml.issueDate < start)
    return `Die Korrektur vom ${formatDate(xml.issueDate)} liegt vor dem Start in Haben (${formatDate(start)}) und gehört in die alten Bücher.`;
  if (xml.issueDate < rechnung.issueDate) return `Die Korrektur ist älter als die Rechnung ${rechnung.number}.`;
  if (xml.taxes.some((t) => !SAETZE.has(t.rate))) return "Haben kennt hier nur die Steuersätze 0 %, 7 % und 19 %.";
  if (xml.taxes.some((t) => t.base > 0 || t.tax > 0) || xml.gross >= 0)
    return "Die E-Rechnung erhöht einen Betrag; Haben übernimmt hier nur Minderungen. Eine Nachberechnung ist eine neue Rechnung.";
  if (!behandlungDerKorrektur(xml))
    return `Steuerkategorie ${[...new Set(xml.taxes.map((t) => t.category))].join(", ")}: Haben übernimmt hier nur regulär besteuerte Umsätze (S, Z) und solche nach § 19 UStG (E).`;
  return null;
}
