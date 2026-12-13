import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { MONTHS } from "@haben/core";
import { currentDay } from "./daten.ts";
import { databaseUrlFuer } from "./durchlaeufe.ts";
import { bestaetigen, einrichten, faktenZeigen } from "./einrichtung.ts";
import { gehe } from "./warten.ts";

const axe = async (page: Page) => (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze()).violations;

// Lohn im laufenden Monat wie in gmbh.spec.ts: Jahreswerte gibt es nur ab dem laufenden Jahr
const [jahr, monat] = currentDay().split("-").map(Number) as [number, number];
const mm = String(monat).padStart(2, "0");
const monatsname = `${MONTHS[monat - 1]} ${jahr}`;

test("Externe Lohnmonate und der Vermerk „kein Lohn in Haben“ erscheinen als Hinweis statt als Sperre; die Abrechnung der Kanzlei buchen und stornieren (#2159)", async ({
  page,
}) => {
  await einrichten(page);
  const firma = page.getByRole("form", { name: "Firmendaten" });
  await firma.getByLabel("Rechtsform").selectOption("gmbh");
  await firma.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Firmendaten gespeichert.")).toBeVisible();
  const sql = testClient(databaseUrlFuer("abschlusskontrollen"), { max: 1 });
  let erikaId = "";
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e-abschluss', true)`;
      await tx`insert into employees (personalnummer, vorname, nachname, geburtsdatum, steuer_id, steuerklasse, art, monatsgehalt,
        krankenversicherung, statusfeststellung, eintritt, austritt)
        values (1, 'Max', 'Beispiel', '1985-03-27', '86095742719', 1, 'ggf', 10000, 'privat', 'versicherungsfrei', '2025-12-01', '2025-12-31')`;
      const [erika] = await tx`insert into employees (personalnummer, vorname, nachname, geburtsdatum, steuer_id, steuerklasse, art, monatsgehalt,
        krankenversicherung, statusfeststellung, eintritt, austritt, strasse, plz, ort)
        values (2, 'Erika', 'Kanzlei', '1980-04-12', '86095742719', 1, 'ggf', 10000, 'privat', 'versicherungsfrei', ${`${jahr}-${mm}-01`}, null,
          'Lindenweg 1', '93047', 'Regensburg') returning id`;
      erikaId = erika!.id;
    });
  } finally {
    await sql.end();
  }
  await gehe(page, "/abschluss/2025");
  const offen = page.getByRole("region", { name: "Offene Punkte" });
  await expect(offen).toContainText("Max Beispiel: Lohn 2025 für Monat 12 gilt als extern; die externe Abrechnung ist hier nicht geprüft.");
  await expect(page.getByRole("button", { name: "2025 abschließen", exact: true })).toBeEnabled();
  expect(await axe(page)).toEqual([]);
  await page.getByRole("button", { name: "2025 abschließen", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Jahr 2025 endgültig abschließen?" });
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "2025 abschließen", exact: true }).click();
  await expect(page.getByText("Das Jahr 2025 ist abgeschlossen.", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Jahr abschließen" })).toContainText("Die Buchungen sind seitdem unverändert.");

  /*
   * Entscheidung des Maintainers zu #2100: Erikas Lohn rechnet ab diesem Monat die Kanzlei ab. Haben hatte ihn schon
   * festgeschrieben und storniert; ohne Ersatz sperrt der Monat, bis der Vermerk „kein Lohn in Haben“ ihn als extern nennt.
   */
  await gehe(page, `/lohn?jahr=${jahr}&monat=${monat}`);
  const lauf = page.getByRole("form", { name: `${monatsname} abrechnen` });
  await lauf.getByLabel("Zahltag").fill(`${jahr}-${mm}-28`);
  await lauf.getByRole("button", { name: "Monat abrechnen" }).click();
  await expect(page.getByText("Ein Entwurf angelegt.")).toBeVisible();
  const erika = page.getByRole("region", { name: "Erika Kanzlei" });
  const abrechnung = erika.getByRole("region", { name: /^1\. Abrechnung/ });
  await abrechnung.getByRole("button", { name: "Festschreiben" }).click();
  await bestaetigen(page, "Festschreiben");
  await expect(abrechnung.getByText("Festgeschrieben und gebucht", { exact: true })).toBeVisible();
  await abrechnung.getByRole("button", { name: "Stornieren" }).click();
  await page.getByRole("dialog").getByLabel("Grund des Stornos").fill("Abrechnung übernimmt die Kanzlei");
  await bestaetigen(page, "Stornieren");
  await expect(erika.getByText(/^Storniert am/)).toBeVisible();
  await erika.getByRole("button", { name: "Entwurf löschen" }).click();
  await bestaetigen(page, "Entwurf löschen");
  await expect(erika.getByRole("button", { name: "Entwurf löschen" })).toHaveCount(0);

  await gehe(page, `/abschluss/${jahr}`);
  await expect(offen).toContainText(`Erika Kanzlei: Lohn ${jahr} fehlt oder ist noch nicht endgültig für Monat ${mm}`);

  await gehe(page, `/lohn/mitarbeiter/${erikaId}`);
  const vermerke = page.getByRole("form", { name: "Kein Lohn in Haben" });
  await vermerke.getByRole("button", { name: "Zeitraum hinzufügen" }).click();
  await vermerke.getByLabel("Grund").selectOption({ label: "Extern abgerechnet" });
  await expect(vermerke.getByRole("checkbox", { name: "Ohne Ende" })).toBeChecked();
  await vermerke.getByLabel("Von").click();
  await page.getByRole("dialog", { name: "Monat wählen" }).getByRole("button", { name: monatsname }).click();
  await vermerke.getByRole("button", { name: "Vermerke speichern" }).click();
  await expect(page.getByText("Vermerke gespeichert.")).toBeVisible();
  expect(await axe(page), "/lohn/mitarbeiter mit Vermerk").toEqual([]);

  await gehe(page, `/abschluss/${jahr}`);
  await expect(offen).toContainText(new RegExp(`Erika Kanzlei: Lohn ${jahr} für Monat ${mm}.* laut Vermerk extern abgerechnet \\(ab ${monatsname}\\)`));
  await expect(offen).not.toContainText(`Erika Kanzlei: Lohn ${jahr} fehlt`);

  // #2159: Die Abrechnung der Kanzlei für den Monat buchen, mit der Datei als Beleg; danach ist der Monat erledigt
  await gehe(page, `/lohn/mitarbeiter/${erikaId}`);
  const extern = page.getByRole("region", { name: "Extern abgerechnet" });
  await expect(extern).toContainText("Noch keine externe Abrechnung.");
  await extern.getByRole("button", { name: "Externe Abrechnung buchen" }).click();
  const buchen = page.getByRole("dialog", { name: "Externe Abrechnung buchen" });
  // Ohne Angaben: Meldungen an den Feldern, nichts gebucht
  await buchen.getByRole("button", { name: "Buchen", exact: true }).click();
  await expect(buchen.getByText("Wähle den Monat der Abrechnung.")).toBeVisible();
  await expect(buchen.getByText("Brutto fehlt.")).toBeVisible();
  await expect(buchen.getByText("Wähle die Abrechnung als PDF oder Bild.")).toBeVisible();
  // Gesellschafter-Geschäftsführer: keine Felder zur Sozialversicherung, keine Pauschsteuer
  await expect(buchen.getByLabel(/Sozialversicherung/)).toHaveCount(0);
  await expect(buchen.getByLabel(/Pauschsteuer/)).toHaveCount(0);
  await buchen.getByLabel("Monat", { exact: true }).click();
  await page.getByRole("dialog", { name: "Monat wählen" }).getByRole("button", { name: monatsname }).click();
  await buchen.getByLabel("Brutto in Euro").fill("10.000,00");
  // #3052: Dienstwagen, der Sachbezug ist Teil des Bruttos und geht von der Auszahlung ab
  await buchen.getByLabel("Davon Sachbezug Dienstwagen in Euro").fill("500,00");
  await buchen.getByLabel("Lohnsteuer in Euro").fill("2.000,00");
  await buchen.getByLabel("Solidaritätszuschlag in Euro").fill("110,00");
  await buchen.getByLabel("Auszahlung in Euro").fill("7.900,00");
  await buchen.getByLabel("Abrechnung", { exact: true }).setInputFiles({
    name: "Lohnjournal Kanzlei.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"),
  });
  // Passen die Beträge nicht zur Auszahlung, steht das an der Auszahlung
  await buchen.getByRole("button", { name: "Buchen", exact: true }).click();
  await expect(buchen.getByText(/und Sachbezug Dienstwagen ergibt 7\.390,00\s€, die Auszahlung ist 7\.900,00\s€/)).toBeVisible();
  await buchen.getByLabel("Auszahlung in Euro").fill("7.390,00");
  await buchen.getByRole("button", { name: "Buchen", exact: true }).click();
  const frage = page.getByRole("dialog", { name: "Externe Abrechnung buchen?" });
  await expect(frage.locator("dt")).toContainText(["Person", "Monat", "Brutto", "Davon Sachbezug Dienstwagen", "Auszahlung"]);
  await expect(frage).toContainText("7.390,00");
  await expect(frage).toContainText("Der Sachbezug ist ein Umsatz");
  await frage.getByRole("button", { name: "Buchen", exact: true }).click();
  await expect(buchen).toHaveCount(0);
  const zeile = extern.getByRole("row", { name: new RegExp(monatsname) });
  await expect(zeile).toContainText("Gebucht");
  await expect(zeile).toContainText("10.000,00");
  await expect(zeile).toContainText("davon Sachbezug 500,00");
  const datei = await page.request.get((await zeile.getByRole("link", { name: "Lohnjournal Kanzlei.pdf" }).getAttribute("href"))!);
  expect(datei.headers()["content-type"]).toBe("application/pdf");
  expect((await datei.body()).subarray(0, 5).toString("latin1")).toBe("%PDF-");
  expect(await axe(page), "/lohn/mitarbeiter mit externer Abrechnung").toEqual([]);

  await gehe(page, `/abschluss/${jahr}`);
  await expect(offen).toContainText(`Erika Kanzlei: Lohn ${jahr} für Monat ${mm} extern abgerechnet und gebucht.`);
  await expect(offen).not.toContainText(`Erika Kanzlei: Lohn ${jahr} fehlt`);

  // Monat abrechnen lässt den extern gebuchten Monat aus; die Übersicht nennt die Buchung
  await gehe(page, `/lohn?jahr=${jahr}&monat=${monat}`);
  await expect(page.getByRole("region", { name: "Erika Kanzlei" })).toContainText("Extern abgerechnet und gebucht: 10.000,00");
  await page
    .getByRole("form", { name: `${monatsname} abrechnen` })
    .getByRole("button", { name: "Monat abrechnen" })
    .click();
  await expect(page.getByText("0 Entwürfe angelegt.")).toBeVisible();

  // Storno mit Rückfrage; die Abrechnung bleibt mit dem Vermerk stehen
  await gehe(page, `/lohn/mitarbeiter/${erikaId}`);
  await zeile.getByRole("button", { name: "Stornieren" }).click();
  await faktenZeigen(page, "Person", "Monat", "Brutto", "Davon Sachbezug Dienstwagen", "Auszahlung");
  await expect(page.getByRole("dialog", { name: /stornieren\?/ })).toContainText("Umsatzsteuer auf den Sachbezug");
  await bestaetigen(page, "Stornieren");
  await expect(zeile).toContainText("Storniert");
  await expect(zeile.getByRole("button", { name: "Stornieren" })).toHaveCount(0);
});
