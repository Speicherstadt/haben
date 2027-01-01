import { createServer, type Server } from "node:http";
import { expect, type Page, test } from "@playwright/test";
import { VIVID_PORT } from "./durchlaeufe.ts";
import { axeVerstoesse, bankVerbinden, bestaetigen, durchlaufSeite, einrichten } from "./einrichtung.ts";
import { gehe } from "./warten.ts";

/**
 * Kontoabruf über die Vivid Business API (#1393) an den Zeilen der Konten (#2478) in eigener, leerer Datenbank (Projekt „vivid-abruf“,
 * e2e/durchlaeufe.ts). Die API baut ein kleiner Server auf VIVID_PORT nach, mit den Routen und Fehlern aus der
 * OpenAPI-Beschreibung von Vivid (api.json); der Server von Haben spricht über VIVID_API_URL mit ihm.
 */

test.describe.configure({ mode: "serial" });

const SCHLUESSEL = "vivid_sk_v1_e2e";
const NEUER_SCHLUESSEL = "vivid_sk_v1_e2e_neu";
const HAUPTKONTO = "Vivid Hauptkonto …3000";
const RUECKLAGE = "Vivid Rücklage …2051";

/** Zeitpunkt vor heute um 10 Uhr UTC, nie vor dem 1. Januar und nie vor den 90 Tagen, die Vivid herausgibt */
function zeit(offset: number): string {
  const heute = new Date();
  const datum = Date.UTC(heute.getFullYear(), heute.getMonth(), heute.getDate() + offset, 10);
  return new Date(Math.max(datum, Date.UTC(heute.getFullYear(), 0, 1, 10))).toISOString();
}

const umsatz = (id: string, offset: number, amount: string, over: Record<string, unknown> = {}) => ({
  id,
  account_id: "konto-haupt",
  type: "card_payment",
  state: "completed",
  amount,
  currency: "EUR",
  show_at: zeit(offset),
  created_at: zeit(offset),
  merchant: { name: "Kaffee Beispiel", city: "Leipzig", country: "DE" },
  card: { last_4: "4242" },
  ...over,
});

const konto = (id: string, name: string, iban: string) => ({ id, name, currency: "EUR", state: "active", account_details: [{ iban, type: "local" }] });

const api = {
  /** Vivid nimmt nur diesen Schlüssel an */
  schluessel: SCHLUESSEL,
  /** Vivid antwortet auf jede Anfrage mit einer Störung */
  gestoert: false,
  /** Die Umsätze der Rücklage gibt Vivid gerade nicht heraus */
  ruecklageGesperrt: false,
  anfragen: [] as { path: string; key: string | undefined }[],
  umsaetze: [
    umsatz("u-1", -3, "-12.50"),
    umsatz("u-2", -1, "-8.00", { state: "pending" }),
    umsatz("u-3", -2, "1190.00", { type: "transfer", merchant: null, card: null }),
  ],
};

let page: Page;
let pageErrors: string[] = [];
let server: Server;

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser));
  server = createServer(async (request, response) => {
    const send = (status: number, body: unknown) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    const path = (request.url ?? "").replace(/^\/sme-integration/, "");
    api.anfragen.push({ path, key: request.headers.authorization });
    if (api.gestoert) return send(503, { trace_id: "t", errors: [{ code: "service_unavailable", message: "maintenance" }] });
    if (request.headers.authorization !== api.schluessel) return send(401, { trace_id: "t", errors: [{ code: "invalid_key", message: "unknown key" }] });
    if (path === "/api/v1/ping") return send(200, {});
    if (path === "/api/v1/accounts/current/list")
      return send(200, {
        accounts: [konto("konto-haupt", "Hauptkonto", "DE89370400440532013000"), konto("konto-ruecklage", "Rücklage", "DE02120300000000202051")],
      });
    if (path === "/api/v1/transactions/list") {
      const { account_ids } = JSON.parse(Buffer.concat(await request.toArray()).toString("utf8")) as { account_ids: string[] };
      if (account_ids.includes("konto-haupt")) return send(200, { transactions: api.umsaetze, next_cursor: null });
      if (api.ruecklageGesperrt) return send(404, { trace_id: "t", errors: [{ code: "not_found", message: "no such account" }] });
      return send(200, { transactions: [], next_cursor: null });
    }
    return send(404, { trace_id: "t", errors: [{ code: "not_found", message: "no such route" }] });
  });
  await new Promise<void>((resolve) => server.listen(VIVID_PORT, "127.0.0.1", resolve));
});

test.afterAll(async () => {
  await page.context().close();
  await new Promise((resolve) => server?.close(resolve));
});

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

const banken = () => page.getByRole("region", { name: "Banken", exact: true });
const zeile = (name: string) => banken().getByRole("row").filter({ hasText: name });
/** „Jetzt abrufen“ als Symbol am Ende der Zeile */
const abrufKnopf = (name: string) => zeile(name).getByRole("button", { name: `${name} jetzt abrufen`, exact: true });
const meldungen = () => page.getByRole("region", { name: "Automatischer Abruf" });
const dialog = (name = "Vivid Business verbinden") => page.getByRole("dialog", { name });
/** Einen Punkt im Menü `⋯` an der Zeile eines Kontos */
async function menuepunkt(name: string, punkt: string): Promise<void> {
  await zeile(name)
    .getByRole("button", { name: `Weitere Aktionen für ${name}` })
    .click();
  await page.getByRole("menuitem", { name: punkt, exact: true }).click();
}

test("Einrichtung", async () => {
  await einrichten(page);
});

test("ohne Verbindung zeigt die Seite nichts von Vivid; „Bank hinzufügen“ öffnet den Dialog, „Abbrechen“ verbindet nichts", async () => {
  await gehe(page, "/einstellungen?bereich=bank");
  await expect(page.getByText("Noch keine Verbindungen.", { exact: false })).toBeVisible();
  await expect(banken()).toHaveCount(0);
  await expect(page.getByText("Vivid")).toHaveCount(0);
  await bankVerbinden(page, "Vivid Business");
  await expect(dialog().getByLabel("API-Schlüssel")).toBeVisible();
  expect(await axeVerstoesse(page)).toEqual([]);
  await dialog().getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog()).toHaveCount(0);
  await expect(page.getByText("Vivid")).toHaveCount(0);
});

test("verlangt den Schlüssel, bevor Haben Vivid fragt, und meldet einen, den Vivid nicht annimmt", async () => {
  await bankVerbinden(page, "Vivid Business");
  await dialog().getByRole("button", { name: "Verbinden" }).click();
  await expect(dialog().getByText("Der API-Schlüssel fehlt.")).toBeVisible();
  await expect(dialog().getByLabel("API-Schlüssel")).toBeFocused();
  expect(api.anfragen).toHaveLength(0);
  await dialog().getByLabel("API-Schlüssel").fill("vivid_sk_v1_falsch");
  await dialog().getByRole("button", { name: "Verbinden" }).click();
  // Am Feld statt unter dem Formular: Dort verdeckte ihn auf kleinen Bildschirmen die Knopfzeile
  const schluesselFeld = dialog().getByLabel("API-Schlüssel");
  await expect(schluesselFeld).toHaveAccessibleDescription(/^Vivid hat den Schlüssel nicht angenommen: Der API-Schlüssel ist ungültig\./);
  await expect(schluesselFeld).toBeFocused();
  await schluesselFeld.fill("Bearer vivid_sk_v1_e2e");
  await expect(dialog().getByText("Vivid hat den Schlüssel nicht angenommen", { exact: false })).toHaveCount(0);
  const bisher = api.anfragen.length;
  await dialog().getByRole("button", { name: "Verbinden" }).click();
  await expect(schluesselFeld).toHaveAccessibleDescription(/^Trag den API-Schlüssel ohne „Bearer“ und ohne Leerzeichen ein\./);
  expect(api.anfragen).toHaveLength(bisher);
});

test("verbindet, legt je Konto eine Zeile an und holt die gebuchten Umsätze ohne die vorgemerkte Zahlung", async () => {
  await dialog().getByLabel("API-Schlüssel").fill(SCHLUESSEL);
  await dialog().getByRole("button", { name: "Verbinden" }).click();
  await expect(dialog()).toHaveCount(0);
  await expect(meldungen().getByText("Vivid verbunden: 2 neue Umsätze.")).toBeVisible();
  await expect(meldungen().getByText(`Neu angelegt: ${HAUPTKONTO}, ${RUECKLAGE}.`, { exact: false })).toBeVisible();
  await expect(zeile(HAUPTKONTO)).toContainText("Vivid Business · API · DE89 …3000");
  await expect(zeile(HAUPTKONTO)).toContainText("Aktiv");
  await expect(zeile(RUECKLAGE)).toContainText("Aktiv");
  await gehe(page, "/bank");
  const konten = page.getByRole("navigation", { name: "Konten" });
  await expect(konten.getByRole("link", { name: new RegExp(HAUPTKONTO) })).toBeVisible();
  await expect(page.getByText("Kaffee Beispiel").first()).toBeVisible();
  // Den Schlüssel schickt Haben unverändert, ohne „Bearer“
  expect(api.anfragen.at(-1)?.key).toBe(SCHLUESSEL);
});

test("„Jetzt abrufen“ an der Zeile übernimmt die inzwischen gebuchte Zahlung einmal, „Alle abrufen“ holt Vivid mit", async () => {
  await gehe(page, "/einstellungen?bereich=bank");
  api.umsaetze = api.umsaetze.map((u) => (u.id === "u-2" ? { ...u, state: "completed", amount: "-8.40" } : u));
  await abrufKnopf(HAUPTKONTO).click();
  await expect(meldungen().getByText("Vivid: 1 neuer Umsatz.")).toBeVisible();
  await page.getByRole("button", { name: "Alle abrufen", exact: true }).click();
  await expect(meldungen().getByText("Vivid: 0 neue Umsätze.")).toBeVisible();
});

test("ein Fehler steht nur an der Zeile seines Kontos", async () => {
  api.ruecklageGesperrt = true;
  await abrufKnopf(HAUPTKONTO).click();
  await expect(zeile(RUECKLAGE)).toContainText("Fehlgeschlagen");
  await expect(zeile(RUECKLAGE)).toContainText("Vivid hat die Anfrage abgelehnt (HTTP 404, not_found).");
  await expect(zeile(HAUPTKONTO)).toContainText("Aktiv");
  api.ruecklageGesperrt = false;
  await abrufKnopf(RUECKLAGE).click();
  await expect(zeile(RUECKLAGE)).toContainText("Aktiv");
});

test("fällt Vivid nach einem Konflikt aus, bleibt „Klären“ an seiner Zeile; an der anderen ruft „Jetzt abrufen“ neu ab", async () => {
  const bisher = api.umsaetze;
  api.umsaetze = bisher.map((u) => (u.id === "u-1" ? { ...u, amount: "-13.00" } : u));
  await abrufKnopf(HAUPTKONTO).click();
  await expect(zeile(HAUPTKONTO).locator(".spalte-status")).toHaveText(/^Konflikt/);
  api.gestoert = true;
  await abrufKnopf(HAUPTKONTO).click();
  await expect(zeile(RUECKLAGE).locator(".spalte-status")).toHaveText(/^Fehlgeschlagen.*Störung \(HTTP 503, service_unavailable\)/);
  await expect(zeile(HAUPTKONTO).locator(".spalte-status")).toHaveText(/^Konflikt/);

  api.gestoert = false;
  api.umsaetze = bisher;
  await zeile(RUECKLAGE).getByRole("button", { name: "Jetzt abrufen", exact: true }).click();
  await expect(zeile(RUECKLAGE).locator(".spalte-status")).toHaveText("Aktiv");
  // Der Knopf am Status ist weg, der Fokus steht auf der Meldung
  await expect(meldungen().getByText("Vivid: 0 neue Umsätze.")).toBeFocused();

  await zeile(HAUPTKONTO).getByRole("button", { name: "Klären", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Klären", exact: true }).click();
  await expect(zeile(HAUPTKONTO).locator(".spalte-status")).toHaveText("Aktiv");
});

test("ein abgelaufener Schlüssel steht an beiden Zeilen; „Zugang ändern“ ersetzt ihn, ohne Umsätze doppelt zu holen", async () => {
  api.schluessel = NEUER_SCHLUESSEL;
  await abrufKnopf(HAUPTKONTO).click();
  await expect(zeile(HAUPTKONTO)).toContainText("Fehlgeschlagen");
  await expect(zeile(RUECKLAGE)).toContainText("Fehlgeschlagen");
  await zeile(RUECKLAGE).getByRole("button", { name: "Zugang ändern", exact: true }).click();
  const aendern = dialog("Zugang zu Vivid Business ändern");
  // Auch wenn beide Konten schon abgerufen sind: Ein neuer Schlüssel kann weitere freigeben
  await expect(aendern.getByLabel("Umsätze abrufen ab")).toBeVisible();
  await aendern.getByLabel("API-Schlüssel").fill(NEUER_SCHLUESSEL);
  await aendern.getByRole("button", { name: "Zugang ändern" }).click();
  await expect(aendern).toHaveCount(0);
  await expect(zeile(HAUPTKONTO)).toContainText("Aktiv");
  await expect(zeile(RUECKLAGE)).toContainText("Aktiv");
  // Der Knopf an der Zeile ist mit dem Fehler weg, deshalb steht der Fokus auf der Meldung
  await expect(meldungen().getByText("Vivid-Zugang geändert: 0 neue Umsätze.")).toBeFocused();
});

test("„Zugang ändern“ aus dem Menü gibt den Fokus an das Menü zurück", async () => {
  await menuepunkt(HAUPTKONTO, "Zugang ändern");
  const aendern = dialog("Zugang zu Vivid Business ändern");
  await aendern.getByLabel("API-Schlüssel").fill(NEUER_SCHLUESSEL);
  await aendern.getByRole("button", { name: "Zugang ändern" }).click();
  await expect(aendern).toHaveCount(0);
  await expect(meldungen().getByText("Vivid-Zugang geändert: 0 neue Umsätze.")).toBeVisible();
  await expect(zeile(HAUPTKONTO).getByRole("button", { name: `Weitere Aktionen für ${HAUPTKONTO}` })).toBeFocused();
});

test("„Trennen“ nennt alle Konten des Schlüssels; Konten und Umsätze bleiben", async () => {
  await menuepunkt(HAUPTKONTO, "Trennen");
  await expect(page.getByRole("dialog")).toContainText(`Haben ruft dann ${HAUPTKONTO} und ${RUECKLAGE} nicht mehr ab.`);
  await bestaetigen(page, "Trennen");
  await expect(zeile(HAUPTKONTO)).not.toContainText("API");
  await expect(abrufKnopf(RUECKLAGE)).toHaveCount(0);
  await gehe(page, "/bank");
  await expect(page.getByText("Kaffee Beispiel").first()).toBeVisible();
});
