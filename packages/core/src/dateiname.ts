/**
 * Ein Dateiname ohne Steuer- und Richtungszeichen (Unicode Bidi_Control). Richtungszeichen drehen die Anzeige um, die Endung,
 * die man liest, wäre dann nicht die der Datei. Andere unsichtbare Zeichen bleiben, zusammengesetzte Emoji brauchen sie.
 * Halbe Zeichen (einzelne Surrogate) fallen weg: encodeURIComponent wirft an ihnen, und der Download ginge nicht.
 */
export const ohneSteuerzeichen = (name: string) => name.replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}]/gu, "");

/** Der Name ohne Steuerzeichen, auf `max` Zeichen gekürzt und nie mitten in einem Emoji */
export function gekuerzterDateiname(name: string, max = 200, behalten: "anfang" | "ende" = "anfang"): string {
  const sauber = ohneSteuerzeichen(name).trim();
  return ohneSteuerzeichen(behalten === "ende" ? sauber.slice(-max) : sauber.slice(0, max));
}
