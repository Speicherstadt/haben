import { AUFLADUNG, kategorieAnzeige, kategorieArt, type KategorieAngabe, type Kontenrahmen } from "@haben/core";

/**
 * Titel der Vorschlagskarte im Zuordnungsdialog (#1369): Eine Aufladung nennt ihre Art, denn die gewählte Kategorie ist
 * nur der Aufwand, zu dem sie gehört — „Ausgabe: Telefon“ verriete nicht, dass der Vorschlag eine Aufladung ist. Jede
 * andere Art mit Kategorie nennt die Kategorie wie bisher, Ausgaben mit der Nummer ihres Kontos („Ausgabe: Telefon (4920)“,
 * #1438); ohne Kategorie bleibt es bei ihrem Namen aus der Liste (null).
 */
export function vorschlagTitel(direct: { kind: string; kategorie?: KategorieAngabe | null }, kontenrahmen: Kontenrahmen): string | null {
  if (direct.kind === AUFLADUNG.kind) return AUFLADUNG.text;
  if (!direct.kategorie) return null;
  return `${kategorieArt(direct.kategorie.kategorie) === "einnahme" ? "Einnahme" : "Ausgabe"}: ${kategorieAnzeige(direct.kategorie, kontenrahmen)}`;
}
