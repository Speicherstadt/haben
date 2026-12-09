import { expect, test } from "@playwright/test";
import { ANONYMOUS, USER } from "./daten.ts";
import { gehe } from "./warten.ts";

/*
 * Passkey-Autofill auf der Anmeldeseite. Es braucht ein Feld mit autocomplete="webauthn", sonst wirft
 * startAuthentication von @simplewebauthn/browser, noch bevor der Browser gefragt wird. Das Feld gibt es erst im
 * Passwort-Formular. Bricht das Autofill ab, hat niemand etwas getan, und die Seite zeigt keinen Fehler.
 */

test.use(ANONYMOUS);

declare global {
  interface Window {
    conditionalRequests: number;
    unknownPasskey: boolean;
  }
}

test.beforeEach(async ({ page }) => {
  // Headless gibt es keinen Passkey; ein abgebrochenes Autofill sieht so aus, wie der Browser es meldet
  await page.addInitScript(() => {
    window.conditionalRequests = 0;
    const get = navigator.credentials.get.bind(navigator.credentials);
    navigator.credentials.get = (options) => {
      if (options?.mediation !== "conditional") return get(options);
      window.conditionalRequests++;
      if (window.unknownPasskey) {
        // Ein Passkey, den der Server nicht kennt, z. B. in den Einstellungen schon entfernt
        const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
        const response = { authenticatorData: bytes, clientDataJSON: bytes, signature: bytes, userHandle: null };
        const credential = { id: "AQIDBA", rawId: bytes, type: "public-key", response, authenticatorAttachment: "platform" };
        return Promise.resolve({ ...credential, getClientExtensionResults: () => ({}) } as unknown as Credential);
      }
      return Promise.reject(new DOMException("Abgebrochen", "NotAllowedError"));
    };
  });
  await gehe(page, "/login");
});

test("Beim Öffnen steht kein Fehler auf der Seite", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Mit Passkey anmelden" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("Ohne HABEN_BETREIBER_* steht nichts vom Betreiber auf der Seite (#949)", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Mit Passkey anmelden" })).toBeVisible();
  await expect(page.getByText("Betrieben von")).toHaveCount(0);
  await expect(page.locator(".betreiber-anmeldung")).toHaveCount(0);
});

test("Das Passwort-Formular bietet das Autofill an, ein Abbruch bleibt ohne Fehler", async ({ page }) => {
  await page.getByRole("button", { name: "Passwort verwenden" }).click();
  await expect(page.getByLabel("E-Mail")).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.conditionalRequests)).toBe(1);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("Leer abgeschickt: Fehler an beiden Feldern statt der Blase des Browsers, Fokus auf dem ersten (#2105)", async ({ page }) => {
  await page.getByRole("button", { name: "Passwort verwenden" }).click();
  await page.getByRole("button", { name: "Mit Passwort anmelden" }).click();
  await expect(page.getByLabel("E-Mail")).toBeFocused();
  await expect(page.getByLabel("E-Mail")).toHaveAccessibleDescription("Gib deine E-Mail-Adresse ein.");
  await expect(page.getByLabel("Passwort")).toHaveAccessibleDescription("Gib dein Passwort ein.");
  for (const feld of ["E-Mail", "Passwort"]) await expect(page.getByLabel(feld)).toHaveAttribute("aria-invalid", "true");
  // Was stimmt, verliert den Fehler sofort; das Fehlende hält den Fokus
  await page.getByLabel("E-Mail").fill(USER.email);
  await expect(page.getByLabel("E-Mail")).not.toHaveAttribute("aria-invalid");
  await page.getByRole("button", { name: "Mit Passwort anmelden" }).click();
  await expect(page.getByLabel("Passwort")).toBeFocused();
  await expect(page).toHaveURL(/\/login$/);
});

test("Ein falsches Passwort zeigt weiter einen Fehler", async ({ page }) => {
  await page.getByRole("button", { name: "Passwort verwenden" }).click();
  await page.getByLabel("E-Mail").fill(USER.email);
  await page.getByLabel("Passwort").fill("falsches-passwort");
  await page.getByRole("button", { name: "Mit Passwort anmelden" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
});

test("Wählt man im Autofill einen Passkey, den der Server ablehnt, zeigt die Seite einen Fehler", async ({ page }) => {
  await page.evaluate(() => {
    window.unknownPasskey = true;
  });
  const verify = page.waitForResponse((r) => r.url().endsWith("/passkey/verify-authentication"));
  await page.getByRole("button", { name: "Passwort verwenden" }).click();
  expect((await verify).ok()).toBe(false);
  await expect(page.getByRole("alert")).toHaveText("Diesen Passkey kennt Haben nicht. Nimm einen anderen oder melde dich mit Passwort an.");
});
