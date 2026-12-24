/*
 * Kostenstellen eines Markenprofils (#245) als Vorgabe für die Positionen einer Rechnung, damit die Auswertung nach
 * Kostenstellen den Umsatz je Marke zeigt. Editor und Server (rechnungen/marken-kostenstellen.ts) entscheiden damit gleich.
 */

/** KOST1 und KOST2 für neue Positionen, unabhängig voneinander; null = keine */
export interface Kostenvorgabe {
  defaultKost1Id: string | null;
  defaultKost2Id: string | null;
}

/** Archivierte Kostenstellen fehlen in der Vorgabe des Profils */
export interface ProfilMitKostenstellen extends Kostenvorgabe {
  id: string;
  isDefault: boolean;
}

/** Was außer dem Profil entscheidet: Eine Anzahlung trägt keine Kostenstellen, ihr Erlös steht an der Schlussrechnung */
interface Rechnungsart {
  variant?: "abschlag" | "schluss" | null | undefined;
  advanceType?: "anzahlung" | "teilleistung" | null | undefined;
}

export const OHNE_KOSTENSTELLEN: Kostenvorgabe = { defaultKost1Id: null, defaultKost2Id: null };

const FELDER = [
  { vorgabe: "defaultKost1Id", position: "kost1Id" },
  { vorgabe: "defaultKost2Id", position: "kost2Id" },
] as const;

export const istAnzahlung = ({ variant, advanceType }: Rechnungsart): boolean => variant === "abschlag" && advanceType !== "teilleistung";

/** Vorgabe des gewählten Profils; leer oder null ist das Standardprofil */
export function kostenstellenDesProfils(profile: readonly ProfilMitKostenstellen[], profil: string | null | undefined, art: Rechnungsart = {}): Kostenvorgabe {
  const gewaehlt = istAnzahlung(art) ? undefined : profile.find((p) => (profil ? p.id === profil : p.isDefault));
  if (!gewaehlt) return OHNE_KOSTENSTELLEN;
  const { defaultKost1Id, defaultKost2Id } = gewaehlt;
  return { defaultKost1Id, defaultKost2Id };
}

/**
 * Rechnung nach einem Wechsel der Vorgabe, etwa mit dem Markenprofil: Solange ein Feld noch die bisherige hat, bekommt es
 * die neue, ebenso die Positionen mit der bisherigen Zuordnung. Eine selbst gewählte Kostenstelle bleibt. Eine Position
 * ohne Angabe (undefined) folgt der Rechnung ohnehin.
 */
export function kostenNachWechsel<L extends { kost1Id?: string | null; kost2Id?: string | null }>(
  rechnung: Kostenvorgabe & { lines: readonly L[] },
  bisher: Kostenvorgabe,
  neu: Kostenvorgabe,
): Kostenvorgabe & { lines: L[] } {
  const ergebnis = { defaultKost1Id: rechnung.defaultKost1Id, defaultKost2Id: rechnung.defaultKost2Id, lines: [...rechnung.lines] };
  for (const { vorgabe, position } of FELDER) {
    const [alt, danach] = [bisher[vorgabe], neu[vorgabe]];
    if (alt === danach || ergebnis[vorgabe] !== alt) continue;
    ergebnis[vorgabe] = danach;
    ergebnis.lines = ergebnis.lines.map((line) => (line[position] === alt ? { ...line, [position]: danach } : line));
  }
  return ergebnis;
}
