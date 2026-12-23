/**
 * Codes, mit denen ERiC einen Versand beendet, obwohl ELSTER die Daten schon haben kann. Weder API-Referenz noch
 * Entwicklerhandbuch (45.2.6.0) sagen das je Code; ausprobiert ohne Verbindung zu ELSTER (#3825): ERR_TIMEOUT kommt, wenn der
 * Server annimmt und schweigt, ERR_SEND, wenn die Verbindung beim Empfangen abreißt. Im Zweifel steht ein Code hier: Eine
 * Rückfrage zu viel ist besser als eine doppelte Abgabe. Nicht hier stehen Codes ohne Verbindung (CONNECTSERVER, PROXY…,
 * SEND_INIT), Ablehnungen durch den Server (THEADER, NHEADER) und alles, was ERiC vor dem Senden prüft.
 */
const ANGEKOMMEN_MOEGLICH = new Set([
  610001001, // GLOBAL_UNKNOWN: keine genaueren Informationen
  610001013, // GLOBAL_NICHT_GENUEGEND_ARBEITSSPEICHER
  610101200, // TRANSFER_COM_ERROR: allgemeiner Kommunikationsfehler
  610101271, // TRANSFER_ERR_SEND: Fehler beim Datenaustausch
  610101274, // TRANSFER_ERR_NOTENCRYPTED: Antwort nicht verschlüsselt
  610101279, // TRANSFER_ERR_NORESPONSE
  610101283, // TRANSFER_ERR_TIMEOUT
  610101291, // TRANSFER_ERR_OTHER
  // Die Antwort kam an, ließ sich aber nicht lesen oder entschlüsseln (PKCS#7, ASN.1)
  610201108,
  610201109,
  610201110,
  610201114,
  610201125,
  610201229,
  610201230,
  610201231,
  610201232,
]);

/** ERIC_PRINT_…: Das Protokoll druckt ERiC erst nach dem Senden (ausprobiert, #3825) */
const istDruckfehler = (code: number) => Math.floor(code / 1000) === 610501;

/**
 * Ob ELSTER die Daten haben kann, obwohl ERiC sie nicht bestätigt hat. Gilt nur, wenn ERiC den Sendeauftrag bekam; −1 heißt
 * dann, dass es ohne Antwort endete (Zeitgrenze, Absturz).
 */
export const angekommenMoeglich = (code: number): boolean => code === -1 || ANGEKOMMEN_MOEGLICH.has(code) || istDruckfehler(code);
