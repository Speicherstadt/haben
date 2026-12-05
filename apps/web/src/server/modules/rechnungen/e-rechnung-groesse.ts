/* Obergrenze des XML mit Anhängen (#1279); ohne Importe, damit Tests und Oberfläche sie ohne Umgebung laden */

/**
 * Größtes XML der E-Rechnung mit eingebetteten Anhängen, in Bytes. Die Rechnungseingangsplattform des Bundes (OZG-RE)
 * nimmt per E-Mail „genau eine XRechnungs-Datei pro E-Mail …, deren Größe 10MB nicht überschreitet“, weitere Dateien
 * „in die XRechnungs-Datei eingebettet“; im Portal Anhänge bis 15 MB (Leitfaden für Rechnungsversender OZG-RE,
 * Version 2.4, Bundesdruckerei, S. 21 und 28). Base64 macht die Dateien um ein Drittel größer.
 */
export const MAX_E_RECHNUNG_BYTES = 10_000_000;

/** Warum ein XML dieser Größe in Bytes zu groß ist; null, wenn es passt */
export function eRechnungZuGross(bytes: number): string | null {
  if (bytes <= MAX_E_RECHNUNG_BYTES) return null;
  const mb = (n: number) => (n / 1_000_000).toLocaleString("de-DE", { maximumFractionDigits: 1 });
  return `Die E-Rechnung wäre mit den Anhängen ${mb(bytes)} MB groß. Die Rechnungsplattform des Bundes nimmt per E-Mail höchstens ${mb(MAX_E_RECHNUNG_BYTES)} MB je Rechnung an. Anhänge verkleinern oder „Anhänge in die E-Rechnung“ ausschalten.`;
}
