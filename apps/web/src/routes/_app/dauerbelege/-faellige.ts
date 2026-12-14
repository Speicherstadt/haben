import { faelligeTermine, type DauerbelegStatus, type DauerbelegTermine } from "@haben/core";

/** Eine Vorlage, wie die Liste sie liefert: ob sie läuft und wann ihr nächster Termin ist */
export type FaelligeVorlage = DauerbelegTermine & { status: DauerbelegStatus };

/**
 * Zahl der Belege, die ein Lauf jetzt anlegt (#3094): je fälligem Termin einer, die verpassten eingeschlossen.
 * Gezählt wird mit `faelligeTermine` aus @haben/core, derselben Quelle, aus der der Lauf die Termine bildet.
 */
export function faelligeBelege(vorlagen: readonly FaelligeVorlage[], heute: string): number {
  return vorlagen.filter((vorlage) => vorlage.status === "aktiv").reduce((anzahl, vorlage) => anzahl + faelligeTermine(vorlage, heute).length, 0);
}

/** Beschriftung des Knopfs „fällige jetzt anlegen“: „1 fälligen Beleg jetzt anlegen“ / „13 fällige Belege jetzt anlegen“ */
export function knopfText(anzahl: number): string {
  return anzahl === 1 ? "1 fälligen Beleg jetzt anlegen" : `${anzahl} fällige Belege jetzt anlegen`;
}
