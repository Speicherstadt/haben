import { expect, type Page, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { TEST_PIN, testZertifikatsdatei } from "../src/test-fixtures/elster-zertifikat.ts";
import { databaseUrlFuer } from "./durchlaeufe.ts";
import { durchlaufSeite, einrichten } from "./einrichtung.ts";
import { ericSenden } from "./elster-senden.ts";
import { gehe } from "./warten.ts";

/**
 * Übermittlung an ELSTER im Hintergrund (#1300), in eigener Datenbank (Projekt „elster-hintergrund“). Der simulierte
 * Client dieses Servers braucht für jede Antwort ELSTER_SIMULIERT_DAUER_MS (playwright.config.ts), wie ein langsames
 * ERiC. Keine Anfrage an den Server wartet darauf; ein zweiter Tab mit derselben Nachricht sendet nicht ein zweites Mal;
 * wer den Tab schließt, findet die Übermittlung danach trotzdem vor.
 */

const DURCHLAUF = "elster-hintergrund";
/** Muss zu ELSTER_SIMULIERT_DAUER_MS in playwright.config.ts passen */
const ERIC_DAUER_MS = 4_000;
/** Länger wartet keine Anfrage; ein ERiC-Lauf dauert hier doppelt so lange */
const HOECHSTENS_MS = 2_000;

test.describe.configure({ mode: "serial" });

let page: Page;
let pageErrors: string[] = [];
test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser));
});

test.afterAll(async () => {
  await page.context().close();
});

/** Dauer jeder Server-Funktion, die die Seite aufruft, in Millisekunden */
function serverFunktionen(seite: Page): number[] {
  const dauer: number[] = [];
  const start = new Map<unknown, number>();
  seite.on("request", (anfrage) => {
    if (new URL(anfrage.url()).pathname.startsWith("/_serverFn/")) start.set(anfrage, Date.now());
  });
  seite.on("requestfinished", (anfrage) => {
    const beginn = start.get(anfrage);
    if (beginn !== undefined) dauer.push(Date.now() - beginn);
  });
  return dauer;
}

async function nachrichten(): Promise<{ kind: string; betreff: string }[]> {
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1, onnotice: () => {} });
  try {
    return await sql<{ kind: string; betreff: string }[]>`select kind, betreff from elster_messages order by created_at`;
  } finally {
    await sql.end();
  }
}

/** Freie Nachricht mit `betreff` ausfüllen und das Sendeformular aufklappen */
async function nachrichtAusfuellen(seite: Page, betreff: string) {
  await gehe(seite, "/finanzamt");
  await seite.getByRole("radio", { name: "Freie Nachricht" }).check();
  await seite.getByRole("textbox", { name: "Betreff" }).fill(betreff);
  await seite.getByRole("textbox", { name: "Text" }).fill("Bitte um Rückruf.");
  const formular = await ericSenden(seite, "Über ELSTER senden");
  await formular.getByLabel("Zertifikats-PIN").fill(TEST_PIN);
  return formular;
}

test("Einrichtung mit Zertifikat", async () => {
  await einrichten(page);
  await gehe(page, "/einstellungen?bereich=elster");
  const cert = page.getByRole("form", { name: "ELSTER-Zertifikat" });
  await cert
    .getByLabel("Zertifikatsdatei")
    .setInputFiles({ name: "test.pfx", mimeType: "application/x-pkcs12", buffer: Buffer.from(testZertifikatsdatei("rc2-40")) });
  await cert.getByRole("button", { name: "Hochladen" }).click();
  await expect(cert.getByRole("status")).toContainText("Zertifikat verschlüsselt gespeichert");
});

test("ERiC antwortet langsam: keine Anfrage wartet darauf, das Ergebnis kommt trotzdem", async () => {
  const dauer = serverFunktionen(page);
  const formular = await nachrichtAusfuellen(page, "Langsames ERiC");
  dauer.length = 0;
  const gestartet = Date.now();
  await formular.getByRole("button", { name: "Prüfen und testweise senden" }).click();
  await expect(formular.getByRole("button", { name: "Läuft …" })).toBeDisabled();
  await expect(page.getByText(/Testübermittlung erfolgreich\. Transfer-Ticket fake-/)).toBeVisible();
  // Der Lauf hat so lange gedauert wie ERiC, jede einzelne Anfrage nicht
  expect(Date.now() - gestartet).toBeGreaterThanOrEqual(ERIC_DAUER_MS);
  expect(dauer.length).toBeGreaterThan(1);
  expect(Math.max(...dauer)).toBeLessThan(HOECHSTENS_MS);
  expect(await nachrichten()).toEqual([{ kind: "test", betreff: "Langsames ERiC" }]);
});

test("ein zweiter Tab mit derselben Nachricht sendet nicht ein zweites Mal", async () => {
  const zweite = await page.context().newPage();
  try {
    const [eins, zwei] = await Promise.all([nachrichtAusfuellen(page, "Doppelklick"), nachrichtAusfuellen(zweite, "Doppelklick")]);
    await eins.getByRole("button", { name: "Prüfen und testweise senden" }).click();
    await expect(eins.getByRole("button", { name: "Läuft …" })).toBeVisible();
    await zwei.getByRole("button", { name: "Prüfen und testweise senden" }).click();
    // Beide Tabs zeigen das Ergebnis derselben Übermittlung
    await expect(page.getByText(/Testübermittlung erfolgreich/)).toBeVisible();
    await expect(zweite.getByText(/Testübermittlung erfolgreich/)).toBeVisible();
    expect((await nachrichten()).filter((n) => n.betreff === "Doppelklick")).toHaveLength(1);
  } finally {
    await zweite.close();
  }
});

test("wer den Tab während der Übermittlung schließt, findet sie danach vor", async () => {
  const kurz = await page.context().newPage();
  const formular = await nachrichtAusfuellen(kurz, "Tab zu");
  const angelegt = kurz.waitForResponse((antwort) => antwort.request().method() === "POST" && new URL(antwort.url()).pathname.startsWith("/_serverFn/"));
  await formular.getByRole("button", { name: "Prüfen und testweise senden" }).click();
  await angelegt;
  await kurz.close();
  expect((await nachrichten()).filter((n) => n.betreff === "Tab zu")).toHaveLength(0);
  await expect
    .poll(async () => (await nachrichten()).filter((n) => n.betreff === "Tab zu"), { timeout: ERIC_DAUER_MS * 3 })
    .toEqual([{ kind: "test", betreff: "Tab zu" }]);
});
