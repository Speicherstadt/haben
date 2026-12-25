/**
 * Frische Anmeldung für Schritte, die eine offene Sitzung dauerhaft wirken lassen: einen OAuth-Client zulassen (#96), einen
 * Passkey hinzufügen, Zugänge von Inhabern ändern (#3937). Gezählt wird ab dem Anlegen der Sitzung, wie bei `freshAge` von
 * Better Auth, das aber für alle Endpunkte gälte.
 */
const FRESH_LOGIN_MS = 5 * 60_000;

export const freshLogin = (signedInAt: Date, now = Date.now()) => now - signedInAt.getTime() < FRESH_LOGIN_MS;
