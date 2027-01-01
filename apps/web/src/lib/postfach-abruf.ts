/** Texte zum Postfach für Belege, ohne Serverfunktionen, damit Tests sie laden können */

const mails = (n: number) => `${n} ${n === 1 ? "Mail" : "Mails"}`;

/** Was der Abruf ungelesen im Postfach ließ, als Sätze mit Leerzeichen davor; leer, wenn nichts */
export const ungelesenText = ({ rejected, withoutReceipt = 0 }: { rejected: number; withoutReceipt?: number }) =>
  [
    rejected ? ` ${mails(rejected)} nicht freigegebener Absender ungelesen gelassen.` : "",
    withoutReceipt ? ` ${mails(withoutReceipt)} ohne möglichen Beleg ungelesen gelassen.` : "",
  ].join("");

/** Was „Jetzt abrufen“ meldet; Mails nicht freigegebener Absender und Mails ohne möglichen Beleg bleiben ungelesen und zählen nur als Hinweis */
export function abrufText(r: {
  messages: number;
  documents: number;
  duplicates: number;
  skipped: number;
  rejected: number;
  withoutReceipt?: number;
  outgoing?: number;
}): string {
  const ungelesen = ungelesenText(r);
  if (r.messages === 0) return `Keine neuen Mails.${ungelesen}`;
  const teile = [
    `${r.documents} neue Belege`,
    r.outgoing ? `${r.outgoing} Ausgangsrechnungen zum Übernehmen` : "",
    r.duplicates ? `${r.duplicates} schon vorhanden` : "",
    r.skipped ? `${r.skipped} übersprungen` : "",
  ];
  return `${mails(r.messages)} abgerufen: ${teile.filter(Boolean).join(", ")}.${ungelesen}`;
}
