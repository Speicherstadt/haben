import { decrypt } from "./crypto.ts";

/*
 * Gespeicherte Zugänge zu Anbietern (Banken, Zahlungsdienstleister, Stores, Marktplätze) nach einem neuen HABEN_ENCRYPTION_KEY,
 * etwa nach einer Wiederherstellung ohne den alten (#4118, #4189): Sie sind nicht mehr lesbar und werden neu eingetragen.
 */

/** Steht als Fehler an der Verbindung und kommt als Meldung, wenn eine Aktion den Zugang braucht */
export const ZUGANG_UNLESBAR =
  "Haben kann den gespeicherten Zugang nicht mehr lesen, etwa nach einem neuen HABEN_ENCRYPTION_KEY. Trag ihn vollständig neu ein.";

/** Der entschlüsselte Zugang als Text; null, wenn er sich mit dem Schlüssel dieser Installation nicht lesen lässt */
export function gespeicherterZugang(ciphertext: Uint8Array): string | null {
  try {
    return decrypt(ciphertext).toString("utf8");
  } catch {
    return null;
  }
}
