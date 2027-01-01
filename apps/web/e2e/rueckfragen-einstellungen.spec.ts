import { expect, type Locator, type Page, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { currentDay } from "./daten.ts";
import { type Durchlauf, databaseUrlFuer } from "./durchlaeufe.ts";
import { bestaetigen, durchlaufSeite, faktenZeigen, umzugSchritt } from "./einrichtung.ts";
import { sitzungAuffrischen } from "./frische-sitzung.ts";
import { gmbhEinrichten, rueckfragen } from "./rueckfragen.ts";
import { gehe } from "./warten.ts";

/**
 * Rückfragen in den Einstellungen, beim Lohn und beim Umzug (#404), getrennt von rueckfragen.spec.ts, damit beide unter
 * 240 s bleiben (e2e/dauern.ts). Eigene, leere Datenbank; eine GmbH, weil der Lohn einen Geschäftsführer abrechnet.
 */

const DURCHLAUF = "rueckfragen-einstellungen" satisfies Durchlauf;

test.describe.configure({ mode: "serial" });

let page: Page;
let pageErrors: string[] = [];
const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1, onnotice: () => {} });

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser));
  await gmbhEinrichten(page);
});

test.afterAll(async () => {
  await sql.end();
  expect(pageErrors).toEqual([]);
  await page.context().close();
});

const go = (path: string) => gehe(page, path);
const { rueckfrage, abbrechen } = rueckfragen(() => page);

test("ELSTER-Zertifikat entfernen fragt nach", async () => {
  await go("/einstellungen?bereich=elster");
  const zertifikat = page.getByRole("form", { name: "ELSTER-Zertifikat" });
  await zertifikat
    .getByLabel("Zertifikatsdatei")
    .setInputFiles({ name: "test.pfx", mimeType: "application/x-pkcs12", buffer: Buffer.from("kein echtes Zertifikat") });
  await zertifikat.getByRole("button", { name: "Hochladen" }).click();
  const entfernen = zertifikat.getByRole("button", { name: "Entfernen" });
  await expect(entfernen).toBeVisible();

  await entfernen.click();
  await expect(rueckfrage("Zertifikat test.pfx entfernen?")).toContainText(".pfx-Datei");
  await abbrechen("Zertifikat test.pfx entfernen?");
  await expect(entfernen).toBeVisible();

  await entfernen.click();
  await bestaetigen(page, "Zertifikat entfernen");
  await expect(page.getByText("Zertifikat entfernt.")).toBeVisible();
  await expect(entfernen).toHaveCount(0);
});

test("MCP-Token widerrufen fragt nach", async () => {
  await go("/einstellungen?bereich=ki");
  await page.getByRole("checkbox", { name: "Zugang für KI-Assistenten und API einschalten" }).click();
  const tokens = page.getByRole("region", { name: "API-Tokens" });
  await tokens.getByLabel("Name", { exact: true }).fill("Claude am Laptop");
  // Mit alter Sitzung steht die Meldung sichtbar am Formular, und die Eingaben bleiben
  await sql`update session set created_at = now() - interval '10 minutes'`;
  await tokens.getByRole("button", { name: "Token anlegen" }).click();
  await expect(tokens.getByRole("alert").filter({ hasText: "ersten fünf Minuten" })).toBeInViewport();
  await expect(tokens.getByLabel("Name", { exact: true })).toHaveValue("Claude am Laptop");
  await sitzungAuffrischen(DURCHLAUF);
  await tokens.getByRole("button", { name: "Token anlegen" }).click();
  const widerrufen = tokens.getByRole("button", { name: "Widerrufen" });
  await expect(widerrufen).toBeVisible();

  await widerrufen.click();
  await expect(rueckfrage("Token „Claude am Laptop“ widerrufen?")).toContainText("neues Token");
  await abbrechen("Token „Claude am Laptop“ widerrufen?");
  await expect(tokens.getByText("Aktiv", { exact: true })).toBeVisible();

  await widerrufen.click();
  await bestaetigen(page, "Widerrufen");
  await expect(tokens.getByText("Widerrufen", { exact: true })).toBeVisible();
  await expect(widerrufen).toHaveCount(0);
});

test("Passkey entfernen fragt nach", async () => {
  const [konto] = await sql<{ id: string }[]>`select id from "user" limit 1`;
  await sql`insert into passkey (id, name, public_key, user_id, credential_id, counter, device_type, backed_up, created_at)
    values ('e2e-passkey', 'Laptop', 'kein-schluessel', ${konto!.id}, 'e2e-credential', 0, 'singleDevice', false, now())`;
  await go("/einstellungen?bereich=sicherheit");
  const karte = page.getByRole("region", { name: "Passkeys" });
  const entfernen = karte.getByRole("button", { name: "Entfernen" });
  await expect(entfernen).toBeVisible();

  await entfernen.click();
  await expect(rueckfrage("Passkey „Laptop“ entfernen?")).toContainText("Passwort");
  await abbrechen("Passkey „Laptop“ entfernen?");
  await expect(karte.getByText("Laptop")).toBeVisible();

  await entfernen.click();
  await bestaetigen(page, "Entfernen");
  await expect(page.getByText("Passkey entfernt.")).toBeVisible();
  await expect(karte.getByText("Laptop")).toHaveCount(0);
});

/** Fokus auf das letzte Bedienelement vor der Knopfzeile der Karte: von dort führt Tab auf den ersten Knopf der Zeile */
async function fokusVorKnopfzeile(karte: Locator) {
  await karte.evaluate((form) => {
    const zeile = form.querySelector(".actions:has(> .btn-primary)")!;
    const vorher = [...form.querySelectorAll<HTMLElement>("input, select, textarea, button, summary, a[href]")].filter(
      (el) => el.checkVisibility() && zeile.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING,
    );
    vorher.at(-1)!.focus();
  });
}

/** Tab aus dem letzten Feld, dann Enter: Das darf einen gespeicherten Zugang nicht ohne Rückfrage löschen (#394, #404) */
async function tabUndEnterBehaeltZugang(karte: Locator, knopfNurMitZugang: string) {
  await fokusVorKnopfzeile(karte);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  // Die Meldung steht erst da, wenn der Server fertig ist; ein neuer Seitenaufruf zeigt dann, was wirklich gespeichert ist
  await expect(karte.getByRole("status").or(page.getByRole("dialog"))).toBeVisible();
  await page.keyboard.press("Escape");
  await go("/einstellungen?bereich=email");
  await expect(karte.getByRole("button", { name: knopfNurMitZugang })).toBeVisible();
}

test("Belege per E-Mail: Tab aus dem letzten Feld und Enter entfernt das Postfach nicht (#394)", async () => {
  await go("/einstellungen?bereich=email");
  const karte = page.getByRole("form", { name: "Belege per E-Mail" });
  await karte.getByLabel("IMAP-Server").fill("127.0.0.1");
  await karte.getByLabel("Benutzername", { exact: true }).fill("max");
  await karte.getByLabel("Passwort", { exact: true }).fill("geheim");
  await karte.getByRole("button", { name: "Speichern" }).click();
  await expect(karte.getByRole("status")).toHaveText("Postfach gespeichert.");
  await go("/einstellungen?bereich=email");
  await tabUndEnterBehaeltZugang(page.getByRole("form", { name: "Belege per E-Mail" }), "Jetzt abrufen");
});

test("Belege per E-Mail: Umstellen auf „Löschen“ fragt vor dem Speichern nach (#1419)", async () => {
  await go("/einstellungen?bereich=email");
  const karte = page.getByRole("form", { name: "Belege per E-Mail" });
  await karte.getByLabel("IMAP-Server").fill("127.0.0.1");
  await karte.getByLabel("Benutzername", { exact: true }).fill("max");
  await karte.getByLabel("Passwort", { exact: true }).fill("geheim");
  await karte.getByLabel("Mail im Postfach").selectOption("delete");
  await karte.getByRole("button", { name: "Speichern" }).click();
  await expect(rueckfrage("Abgerufene Mails löschen?")).toContainText("Mailtext und Original sind danach weg");
  await abbrechen("Abgerufene Mails löschen?");
  await expect(karte.getByRole("status")).toHaveCount(0);
  await karte.getByRole("button", { name: "Speichern" }).click();
  await bestaetigen(page, "Löschen aktivieren");
  await expect(karte.getByRole("status")).toHaveText("Postfach gespeichert.");
  await go("/einstellungen?bereich=email");
  await expect(karte.getByLabel("Mail im Postfach")).toHaveValue("delete");
  // Schon auf „Löschen“ gestellt: weiteres Speichern fragt nicht erneut
  await karte.getByLabel("Passwort", { exact: true }).fill("geheim");
  await karte.getByRole("button", { name: "Speichern" }).click();
  await expect(karte.getByRole("status")).toHaveText("Postfach gespeichert.");
});

test("E-Mail-Versand: Tab aus dem letzten Feld und Enter entfernt den Zugang nicht (#394)", async () => {
  await go("/einstellungen?bereich=email");
  const karte = page.getByRole("form", { name: "E-Mail-Versand" });
  await karte.getByLabel("SMTP-Server", { exact: true }).fill("127.0.0.1");
  await karte.getByLabel("Port", { exact: true }).fill("1");
  await karte.getByLabel("Benutzername", { exact: true }).fill("max");
  await karte.getByLabel("Passwort", { exact: true }).fill("geheim");
  await karte.getByLabel("Absender", { exact: true }).fill("rechnung@nordlicht.example");
  await karte.getByLabel("Erinnerungen an", { exact: true }).fill("max@nordlicht.example");
  await sitzungAuffrischen(DURCHLAUF);
  await karte.getByRole("button", { name: "Speichern" }).click();
  await expect(karte.getByRole("status")).toHaveText("E-Mail-Zugang gespeichert.");
  await go("/einstellungen?bereich=email");
  await tabUndEnterBehaeltZugang(page.getByRole("form", { name: "E-Mail-Versand" }), "Test-Mail senden");
});

test("Postfach und E-Mail-Zugang entfernen fragen nach (#394, #404)", async () => {
  await go("/einstellungen?bereich=email");
  for (const [form, knopf, titel, meldung] of [
    ["Belege per E-Mail", "Jetzt abrufen", "Postfach entfernen?", "Postfach entfernt."],
    ["E-Mail-Versand", "Test-Mail senden", "E-Mail-Zugang entfernen?", "E-Mail-Zugang entfernt."],
  ] as const) {
    const karte = page.getByRole("form", { name: form });
    const entfernen = karte.getByRole("button", { name: "Entfernen", exact: true });
    await entfernen.click();
    await abbrechen(titel);
    await expect(karte.getByRole("button", { name: knopf })).toBeVisible();
    await entfernen.click();
    await bestaetigen(page, "Entfernen");
    await expect(karte.getByRole("status")).toHaveText(meldung);
    await expect(karte.getByRole("button", { name: knopf })).toHaveCount(0);
  }
});

test("Logo und Briefpapier entfernen fragen nach", async () => {
  await go("/einstellungen?bereich=gestaltung");
  const logo = page.getByRole("region", { name: "Logo und Blatt" });
  await logo.getByLabel("Logodatei").setInputFiles("public/icon-192.png");
  const bild = logo.getByRole("img", { name: "Aktuelles Logo" });
  await expect(bild).toBeVisible();
  const entfernen = logo.getByRole("button", { name: "Entfernen" });

  await entfernen.click();
  await expect(rueckfrage("Logo entfernen?")).toContainText("festgeschriebene Belege behalten");
  await abbrechen("Logo entfernen?");
  await page.reload();
  await expect(bild).toBeVisible();

  await entfernen.click();
  await bestaetigen(page, "Entfernen");
  await expect(logo.getByText("Logo entfernt.")).toBeVisible();
  await expect(logo.getByText("Noch kein Logo.")).toBeVisible();

  const briefpapier = page.getByRole("region", { name: "Briefpapier" });
  await briefpapier.getByLabel("Datei für das Briefpapier").setInputFiles("public/icon-192.png");
  await expect(briefpapier.getByRole("img", { name: "Aktuelles Briefpapier" })).toBeVisible();
  await briefpapier.getByRole("button", { name: "Entfernen" }).click();
  await expect(rueckfrage("Briefpapier entfernen?")).toContainText("Fußzeile");
  await abbrechen("Briefpapier entfernen?");
  await expect(briefpapier.getByRole("img", { name: "Aktuelles Briefpapier" })).toBeVisible();
  await briefpapier.getByRole("button", { name: "Entfernen" }).click();
  await bestaetigen(page, "Entfernen");
  await expect(briefpapier.getByText("Noch kein Briefpapier.")).toBeVisible();
});

test("Lohn: Entwurf löschen fragt mit Person und Beträgen nach", async () => {
  const [jahr, monat] = currentDay().split("-").map(Number) as [number, number];
  const mm = String(monat).padStart(2, "0");
  const monatsname = new Date(jahr, monat - 1, 1).toLocaleString("de-DE", { month: "long" });
  await go("/lohn/mitarbeiter/neu");
  const form = page.getByRole("form", { name: "Stammdaten des Mitarbeiters" });
  await form.getByLabel("Vorname").fill("Erika");
  await form.getByLabel("Nachname").fill("Gesellschafter");
  await form.getByLabel("Straße und Hausnummer").fill("Lindenweg 1");
  await form.getByLabel("PLZ").fill("28195");
  await form.getByLabel("Ort", { exact: true }).fill("Bremen");
  await form.getByLabel("Geburtsdatum").fill("1980-04-12");
  await form.getByLabel("IBAN für die Auszahlung").fill("DE89 3704 0044 0532 0130 00");
  await form.getByLabel("Monatsgehalt brutto in Euro").fill("6.000,00");
  await form.getByLabel("Eintritt", { exact: true }).fill("2024-01-01");
  await form.getByLabel("Statusfeststellung (§ 7a SGB IV)").selectOption("versicherungsfrei");
  await form.getByLabel("Steuer-ID").fill("86095742719");
  await form.getByRole("button", { name: "Mitarbeiter anlegen" }).click();
  await page.waitForURL(/\/lohn$/);

  await go(`/lohn?jahr=${jahr}&monat=${monat}`);
  const abrechnen = page.getByRole("form", { name: `${monatsname} ${jahr} abrechnen` });
  await abrechnen.getByLabel("Zahltag").fill(`${jahr}-${mm}-28`);
  await abrechnen.getByRole("button", { name: "Monat abrechnen" }).click();
  await expect(page.getByText("Ein Entwurf angelegt.")).toBeVisible();
  const erika = page.getByRole("region", { name: "Erika Gesellschafter" });
  const loeschen = erika.getByRole("button", { name: "Entwurf löschen" });
  const titel = `Entwurf mit Zahltag 28.${mm}.${jahr} löschen?`;

  await loeschen.click();
  await faktenZeigen(page, "Person", "Brutto", "Auszahlung");
  await expect(rueckfrage(titel)).toContainText("Erika Gesellschafter");
  await expect(rueckfrage(titel)).toContainText("nichts gebucht");
  await abbrechen(titel);
  await page.reload();
  await expect(loeschen).toBeVisible();

  await loeschen.click();
  await bestaetigen(page, "Entwurf löschen");
  await expect(loeschen).toHaveCount(0);
  await expect(erika.getByRole("region", { name: /Abrechnung/ })).toHaveCount(0);
});

test("Umzug: laufenden Abruf abbrechen und Verbindung entfernen fragen nach", async () => {
  await sql`insert into lexoffice_connection (ciphertext, organization_name) values (${Buffer.from([0])}, 'Testfirma')`;
  const [lauf] = await sql<{ id: string }[]>`insert into lexoffice_imports (source, status, progress)
    values ('lexoffice', 'laeuft', '{"phase":"belege","contacts":0,"contactsLinked":0,"listed":10,"imported":3,"skipped":0,"files":0,"failed":[]}'::jsonb)
    returning id`;
  await go("/einstellungen?bereich=import");
  await page.getByRole("link", { name: "Import starten" }).click();
  await umzugSchritt(page, "Kontakte, Rechnungen und Belege abrufen");

  const abbruch = page.getByRole("button", { name: "Abbrechen", exact: true });
  await abbruch.click();
  await expect(rueckfrage("Abruf abbrechen?")).toContainText("neu starten");
  await expect(rueckfrage("Abruf abbrechen?")).toContainText("Schon Übernommenes bleibt");
  let abgebrochen = false;
  page.on("request", (anfrage) => {
    if (anfrage.method() === "POST" && anfrage.url().includes("_serverFn") && anfrage.postData()?.includes(lauf!.id)) abgebrochen = true;
  });
  await abbrechen("Abruf abbrechen?");
  expect(abgebrochen).toBe(false);

  await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
  const anfrage = page.waitForRequest((r) => r.method() === "POST" && r.url().includes("_serverFn") && (r.postData() ?? "").includes(lauf!.id));
  await bestaetigen(page, "Abruf abbrechen");
  await anfrage;
  await sql`update lexoffice_imports set status = 'abgebrochen', finished_at = now() where id = ${lauf!.id}`;

  await go("/einstellungen?bereich=import");
  await page.getByRole("link", { name: "Import starten" }).click();
  await umzugSchritt(page, "Verbindung zu Lexware Office");
  const entfernen = page.getByRole("button", { name: "Schlüssel entfernen" });
  await entfernen.click();
  await expect(rueckfrage("API-Schlüssel entfernen?")).toContainText("bleiben erhalten");
  await abbrechen("API-Schlüssel entfernen?");
  await expect(entfernen).toBeVisible();

  await entfernen.click();
  await rueckfrage("API-Schlüssel entfernen?").getByRole("button", { name: "Schlüssel entfernen", exact: true }).click();
  await expect(page.getByLabel("API-Schlüssel", { exact: true })).toBeVisible();
  await expect(entfernen).toHaveCount(0);
});

test("Umzug: Die Frage eines inzwischen beendeten Abrufs kommt beim nächsten Abruf nicht von selbst wieder", async () => {
  await sql`insert into lexoffice_connection (ciphertext, organization_name) values (${Buffer.from([0])}, 'Testfirma')`;
  const fortschritt = '{"phase":"belege","contacts":0,"contactsLinked":0,"listed":10,"imported":3,"skipped":0,"files":0,"failed":[]}';
  const [lauf] = await sql<{ id: string }[]>`insert into lexoffice_imports (source, status, progress)
    values ('lexoffice', 'laeuft', ${fortschritt}::jsonb) returning id`;
  await go("/einstellungen?bereich=import");
  await page.getByRole("link", { name: "Import starten" }).click();
  await umzugSchritt(page, "Kontakte, Rechnungen und Belege abrufen");

  await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(rueckfrage("Abruf abbrechen?")).toBeVisible();

  // Der Lauf endet, während die Frage offen steht: Die Frage verschwindet, ohne dass jemand sie beantwortet hat
  const statusAntwort = page.waitForResponse((r) => r.url().includes("_serverFn") && r.request().method() === "GET", { timeout: 10_000 });
  await sql`update lexoffice_imports set status = 'fertig', finished_at = now() where id = ${lauf!.id}`;
  const antwort = await statusAntwort;
  await expect(rueckfrage("Abruf abbrechen?")).toHaveCount(0, { timeout: 10_000 });

  // Später ein neuer Abruf. Der Start-Aufruf bräuchte einen echten Schlüssel; hier legt er nur den Lauf an wie der Server
  const serverFn = (url: URL) => url.pathname.includes("_serverFn");
  await page.route(serverFn, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await sql`insert into lexoffice_imports (source, status, progress) values ('lexoffice', 'laeuft', ${fortschritt}::jsonb)`;
    return route.continue({ url: antwort.url(), method: "GET" });
  });
  await page.getByRole("button", { name: "Erneut abrufen" }).click();
  await expect(page.getByText("Läuft: Belege und Dateien")).toBeVisible({ timeout: 10_000 });

  await expect(rueckfrage("Abruf abbrechen?")).toHaveCount(0);
  // Die Route nur für diesen Test aufheben: sonst fängt sie die Server-Aufrufe der nachfolgenden Tests ab
  await page.unroute(serverFn);
});
