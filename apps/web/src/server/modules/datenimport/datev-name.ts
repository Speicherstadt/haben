import type { ExternalJournal } from "./external-schema.ts";

/** So viele Buchungen oder Zeiträume nennt eine Meldung */
const HOECHSTENS = 5;

export const nennen = (liste: readonly string[]) =>
  liste.length > HOECHSTENS ? `${liste.slice(0, HOECHSTENS).join(", ")} und ${liste.length - HOECHSTENS} weitere` : liste.join(", ");

/** Name einer Buchung für Menschen: die Nummer, bei einem Stapel ohne Nummern Zeile und Datei */
export function buchungName({ externalId, evidence }: Pick<ExternalJournal, "externalId" | "evidence">): string {
  const archiv = (evidence as { archiv?: { datei: string; zeile: number } } | undefined)?.archiv;
  return archiv ? zeileName(archiv) : externalId;
}

export const zeileName = ({ datei, zeile }: { datei: string; zeile: number }) => `Zeile ${zeile} in ${datei}`;
