import { describe, expect, it } from "vitest";
import { authFehlertext, bekannterAuthFehler } from "./auth-fehler.ts";
import { checkTwoFactorError } from "./two-factor.ts";

describe("Fehler von Better Auth auf Deutsch", () => {
  it("falsche Anmeldedaten und doppelter Passkey erscheinen nicht mehr englisch", () => {
    expect(authFehlertext({ code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password", status: 401 }, "x")).toBe(
      "E-Mail-Adresse oder Passwort stimmen nicht.",
    );
    expect(authFehlertext({ code: "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED", message: "Previously registered", status: 400 }, "x")).toBe(
      "Dieses Gerät hat schon einen Passkey für dein Konto.",
    );
  });

  it("unbekannter Code: die Meldung des Servers, ohne Meldung der Rückfall", () => {
    expect(authFehlertext({ code: "PASSKEY_MINIMUM", message: "Mindestens zwei Passkeys bleiben eingerichtet." }, "x")).toBe(
      "Mindestens zwei Passkeys bleiben eingerichtet.",
    );
    expect(authFehlertext({}, "Anmeldung fehlgeschlagen.")).toBe("Anmeldung fehlgeschlagen.");
  });

  it("Ratenlimit ohne Code", () => {
    expect(bekannterAuthFehler({ status: 429, message: "Too many requests" })).toBe("Zu viele Versuche. Bitte warte etwas.");
  });

  it("2FA nutzt dieselben Sätze und bleibt ohne bekannten Code beim allgemeinen", () => {
    expect(() => checkTwoFactorError({ code: "INVALID_CODE" })).toThrow("Der Code stimmt nicht oder ist abgelaufen.");
    expect(() => checkTwoFactorError({ code: "SONSTWAS" })).toThrow("Die Aktion ist fehlgeschlagen. Bitte erneut anmelden.");
    expect(() => checkTwoFactorError(null)).not.toThrow();
  });
});
