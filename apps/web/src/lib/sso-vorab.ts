/** HTTP-Vertrag: Diese 401 kam aus der SSO-Prüfung vor Validator und Fach-Handler. */
export const SSO_VORAB_HEADER = "x-haben-sso-vorab";
export const SSO_VORAB_VALUE = "1";

/** Einstieg und Ziel der erneuten Anmeldung im separaten Fenster. */
export const SSO_ERNEUERN_PATH = "/sso/erneuern";

/** Der zentrale SSO-Status zeigt diesen Fehler bereits; Formulare dürfen ihn nicht zusätzlich als alten Fehler stehen lassen. */
export class SsoErneuerungAusnahme extends Error {}

/** Nur diese konkrete Ablehnung erlaubt eine automatische Wiederholung, niemals eine allgemeine 401. */
export function istSsoVorab(response: Response): boolean {
  return response.status === 401 && response.headers.get(SSO_VORAB_HEADER) === SSO_VORAB_VALUE;
}
