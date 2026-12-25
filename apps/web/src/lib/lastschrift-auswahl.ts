import { DIRECT_DEBITS_PER_FILE, formatEuro } from "@haben/core";

/** Die Auswahlzeile unter Verkauf › Lastschriften (#2636) */

type Gewaehlt = { scheme: "CORE" | "B2B" };

/** Wie viele Dateien die Auswahl ergibt: CORE und B2B getrennt, je höchstens DIRECT_DEBITS_PER_FILE */
export const dateiAnzahl = (chosen: Gewaehlt[]) =>
  (["CORE", "B2B"] as const).reduce((files, scheme) => files + Math.ceil(chosen.filter((c) => c.scheme === scheme).length / DIRECT_DEBITS_PER_FILE), 0);

export function auswahlText(chosen: Gewaehlt[], total: number, hidden: number): string {
  const files = dateiAnzahl(chosen);
  return [
    `${chosen.length.toLocaleString("de-DE")} ausgewählt`,
    formatEuro(total),
    ...(files > 1 ? [`${files} Dateien`] : []),
    ...(hidden > 0 ? [`${hidden.toLocaleString("de-DE")} ausgeblendet, nicht dabei`] : []),
  ].join(" · ");
}

/** IBAN in Vierergruppen, wie sie auf Rechnungen steht */
export const groupedIban = (iban: string) => iban.replace(/(.{4})/g, "$1 ").trim();

/** Was die Rückfrage vor dem Erzeugen nennt (#4078) */
export function rueckfrage(chosen: Gewaehlt[], total: number, account: { name: string; iban: string }) {
  const files = dateiAnzahl(chosen);
  const eine = files === 1;
  return {
    title: eine ? "Lastschriftdatei erzeugen?" : `${files} Lastschriftdateien erzeugen?`,
    confirmLabel: eine ? "Datei erzeugen" : "Dateien erzeugen",
    facts: [
      { label: "Lastschriften", value: chosen.length.toLocaleString("de-DE") },
      { label: "Summe", value: formatEuro(total), strong: true },
      { label: "Konto", value: `${account.name} · ${groupedIban(account.iban)}` },
      { label: "Dateien", value: files.toLocaleString("de-DE") },
    ],
    folgen: eine
      ? "Haben lädt die Datei herunter. Ändern oder löschen lässt sie sich nicht, und ihre Rechnungen stehen danach nicht mehr zur Wahl. Das Geld zieht die Bank erst ein, wenn du die Datei im Online-Banking hochlädst."
      : "Haben lädt die Dateien herunter. Ändern oder löschen lassen sie sich nicht, und ihre Rechnungen stehen danach nicht mehr zur Wahl. Das Geld zieht die Bank erst ein, wenn du die Dateien im Online-Banking hochlädst.",
  };
}
