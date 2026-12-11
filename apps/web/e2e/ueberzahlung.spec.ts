import { expect, test } from "@playwright/test";
import { databaseUrlFuer, portFuer } from "./durchlaeufe.ts";
import { einrichten } from "./einrichtung.ts";
import { gehe } from "./warten.ts";

/**
 * Überzahlung eines Kunden (#2333): Der Kunde überweist auf eine Rechnung über 100,00 € insgesamt 120,00 €. Der Rest
 * geht als Überzahlung auf das Verrechnungskonto (durchlaufende Posten), die Rückzahlung von 20,00 € wird genau dieser Überzahlung zugeordnet.
 */

const DURCHLAUF = "ueberzahlung";
const ACTOR = "system:ueberzahlung-e2e";

/** Eine offene Rechnung über 100,00 € an Nordwerk, dann ein Auszug mit dem Eingang über 120,00 € und der Rückzahlung */
async function datenAnlegen(): Promise<{ kontoId: string; nummer: string }> {
  const url = databaseUrlFuer(DURCHLAUF);
  if (!new URL(url).pathname.endsWith("ueberzahlung_e2e")) throw new Error("Eigene E2E-Datenbank fehlt.");
  Object.assign(process.env, {
    DATABASE_URL: url,
    BETTER_AUTH_URL: `http://localhost:${portFuer(DURCHLAUF)}`,
    BETTER_AUTH_SECRET: "e2e-geheimnis-mindestens-zweiunddreissig-zeichen",
    HABEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    DOCUMENTS_DIR: `${process.env.E2E_DOCUMENTS_DIR ?? "test-results/e2e-belege"}-${DURCHLAUF}`,
  });
  const { closeDatabase } = await import("../src/server/db/index.ts");
  try {
    const contacts = await import("../src/server/modules/stammdaten/contacts.ts");
    const invoices = await import("../src/server/modules/rechnungen/index.ts");
    const bank = await import("../src/server/modules/bank/index.ts");
    const { kleinunternehmerStand } = await import("../src/server/modules/auswertungen/test-umsatz-stand.ts");
    const kunde = await contacts.createContact(ACTOR, {
      kundennummer: "",
      name: "Nordwerk Software GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "buchhaltung@nordwerk.example",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    // 84,03 € netto und 15,97 € Umsatzsteuer: 100,00 € brutto
    const entwurf = await invoices.createDraft(ACTOR, {
      contactId: kunde.id,
      issueDate: "2026-10-01",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Wartung September", quantity: 1000, unit: "Psch.", unitPrice: 8_403, taxRate: 1900 }],
    });
    const rechnung = await invoices.finalizeInvoice(ACTOR, entwurf.id, kleinunternehmerStand);
    const nummer = rechnung.number ?? "";
    const kopf = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
    const zeilen = [
      ["05.10.26", "05.10.26", "Gebucht", "Nordwerk Software GmbH", "Mustermann IT", `Rechnung ${nummer}`, "Eingang", "", "120,00", "", "", ""],
      [
        "09.10.26",
        "09.10.26",
        "Gebucht",
        "Mustermann IT",
        "Nordwerk Software GmbH",
        `Rückzahlung zu viel gezahlt ${nummer}`,
        "Ausgang",
        "",
        "-20,00",
        "",
        "",
        "",
      ],
    ];
    const csv = zeilen.map((z) => `${z.map((c) => `"${c}"`).join(";")}\n`).join("");
    const bytes = new TextEncoder().encode(`﻿${kopf}${csv}`);
    const { accountId } = await bank.importStatement(ACTOR, { bytes, filename: "auszug-oktober.csv" }, null);
    return { kontoId: accountId, nummer };
  } finally {
    await closeDatabase();
  }
}

test("Rest einer Zahlung als Überzahlung zuordnen und die Rückzahlung genau dieser Überzahlung", async ({ page }) => {
  await einrichten(page);
  const { kontoId, nummer } = await datenAnlegen();
  const umsaetze = page.getByRole("region", { name: "Umsätze", exact: true });
  const zuordnung = page.getByRole("complementary", { name: "Zuordnung" });

  await test.step("Eingang über 120,00 €: Rechnung voll, Rest als Überzahlung", async () => {
    await gehe(page, `/bank?konto=${kontoId}`);
    await umsaetze.locator(".tx-row", { hasText: "+120,00" }).click();
    const knopf = zuordnung.getByRole("button", { name: "Voll zuordnen, Rest 20,00 € als Überzahlung" });
    await expect(knopf).toBeVisible();
    await knopf.click();
    await expect(zuordnung).toContainText(`Rechnung ${nummer}`);
    await expect(zuordnung).toContainText("Überzahlung");
    await expect(zuordnung.getByRole("button", { name: "Voll zuordnen, Rest 20,00 € als Überzahlung" })).toHaveCount(0);
  });

  await test.step("Ausgang über 20,00 €: Rückzahlung der Überzahlung vom 05.10.2026", async () => {
    await gehe(page, `/bank?konto=${kontoId}`);
    await umsaetze.locator(".tx-row", { hasText: "−20,00" }).click();
    await zuordnung.getByLabel("Buchen als").selectOption({ label: "Rückzahlung einer Überzahlung" });
    await expect(zuordnung.getByLabel("Überzahlung", { exact: true })).toContainText("Nordwerk Software GmbH · 05.10.2026 · offen 20,00 €");
    await zuordnung.getByRole("button", { name: "Buchen", exact: true }).click();
    await expect(zuordnung).toContainText("Rückzahlung Überzahlung vom 05.10.2026");
  });

  await test.step("Danach ist keine Überzahlung mehr offen", async () => {
    await gehe(page, `/bank?konto=${kontoId}&filter=offen`);
    await expect(umsaetze.locator(".tx-row")).toHaveCount(0);
  });
});
