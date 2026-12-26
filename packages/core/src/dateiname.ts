/**
 * Ein Dateiname ohne Steuer- und Richtungszeichen (Unicode Bidi_Control). Richtungszeichen drehen die Anzeige um, die Endung,
 * die man liest, wäre dann nicht die der Datei. Andere unsichtbare Zeichen bleiben, zusammengesetzte Emoji brauchen sie.
 */
export const ohneSteuerzeichen = (name: string) => name.replace(/[\p{Cc}\p{Bidi_Control}]/gu, "");
