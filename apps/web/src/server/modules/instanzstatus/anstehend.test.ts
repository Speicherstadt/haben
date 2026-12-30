import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { Frist, FristArt } from "../finanzamt/fristen.ts";
import { naechsteFrist } from "./naechste-frist.ts";

/*
 * Überfällige Rechnungen und nächste Frist in `haben status --json` für das Firmenportal (#4220): nur Anzahl, Name und Tag,
 * nie Beträge, Kunden, Rechnungsnummern oder andere Namen aus der Buchhaltung.
 */

const CLI = fileURLToPath(new URL("./status-cli.ts", import.meta.url));

const frist = (art: FristArt, datum: string, titel: string, status: Frist["status"] = "offen"): Frist => ({
  id: `${art}-${datum}`,
  art,
  datum,
  titel,
  detail: "Einzelheiten",
  status,
  link: "/fristen",
});

describe("Name der nächsten Frist", () => {
  it("nimmt die früheste offene, auch eine überfällige; Erledigtes, Hinweise und Kündigungstage zählen nicht", () => {
    const fristen = [
      frist("ustva", "2026-10-12", "Umsatzsteuer-Voranmeldung August 2026", "erledigt"),
      frist("vorauszahlung", "2026-10-13", "Einkommensteuer-Vorauszahlung 3/2026", "hinweis"),
      frist("vertrag", "2026-10-14", "Letzter Kündigungstag für Büromiete"),
      frist("ustva", "2026-10-15", "Umsatzsteuer-Voranmeldung September 2026"),
      frist("zm", "2026-10-26", "Zusammenfassende Meldung September 2026"),
    ];
    expect(naechsteFrist(fristen)).toEqual({ name: "Umsatzsteuer-Voranmeldung September 2026", tag: "2026-10-15" });
    expect(naechsteFrist(fristen.slice(0, 3))).toBeNull();
    expect(naechsteFrist([])).toBeNull();
  });

  it.each([
    ["einspruch", "Einspruchsfrist: Bescheid für Erika Beispiel.pdf", "Einspruch gegen einen Bescheid"],
    ["sv", "Beitragsnachweis November 2026 · Beispielkasse", "Meldung zur Sozialversicherung"],
    ["zugang", "Freigabe für Beispielbank erneuern", "Freigabe für den Abruf der Umsätze erneuern"],
  ] as const)("nennt bei %s einen festen Namen statt des Titels mit Namen oder Dateinamen", (art, titel, name) => {
    expect(naechsteFrist([frist(art, "2026-11-10", titel)])).toEqual({ name, tag: "2026-11-10" });
  });
});

describe.skipIf(!testDatabaseUrl)("Anstehendes einer Instanz (Postgres)", () => {
  let sql: postgres.Sql;
  let modul: typeof import("./index.ts");
  let rechnungen: typeof import("../rechnungen/index.ts");
  let stammdaten: typeof import("../stammdaten/index.ts");
  let kleinunternehmerStand: typeof import("../auswertungen/test-umsatz-stand.ts").kleinunternehmerStand;
  const actor = "test-user";
  /** Nichts davon darf in der Ausgabe stehen */
  const GEHEIM = /Rheinpixel|Hafenstraße|20\d\d-\d{3}|1190|119,00|10000|Bescheid_Erika/;

  beforeAll(async () => {
    sql = await setupTestDb();
    modul = await import("./index.ts");
    rechnungen = await import("../rechnungen/index.ts");
    stammdaten = await import("../stammdaten/index.ts");
    ({ kleinunternehmerStand } = await import("../auswertungen/test-umsatz-stand.ts"));
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate postfach_documents, postfach_requests, journal_lines, journal_entries, invoice_lines, invoice_taxes, invoices,
      invoice_number_counters, contact_versions, contacts, letterhead_profiles, company cascade`;
  }, 30_000);

  const firma = () => sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
    values (1, 'Praxis Beispiel', 'Musterstraße 1', '93047', 'Regensburg', 'praxis@example.com', '198/113/10010', 'DE123456789', 'BY',
      'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;

  /** Rechnungen über 119,00 € mit 14 Tagen Zahlungsziel; die letzte bleibt Entwurf */
  async function rechnungenAnlegen(daten: string[], entwurf: string) {
    const adresse = { strasse: "Hafenstraße 5", plz: "20457", ort: "Hamburg", land: "DE", email: "rechnung@rheinpixel.example" };
    const leer = { ustId: "", iban: "", leitwegId: "", defaultFormat: null };
    const kunde = await stammdaten.createContact(actor, { kundennummer: "10001", name: "Rheinpixel GmbH", ...adresse, ...leer });
    const anlegen = (issueDate: string) =>
      rechnungen.createDraft(actor, {
        contactId: kunde.id,
        issueDate,
        serviceFrom: null,
        serviceTo: null,
        paymentTermDays: 14,
        format: "zugferd",
        note: "",
        lines: [{ description: "Beratung", quantity: 1000, unit: "Psch.", unitPrice: 10_000, taxRate: 1900 }],
      });
    for (const datum of daten) await rechnungen.finalizeInvoice(actor, (await anlegen(datum)).id, kleinunternehmerStand);
    await anlegen(entwurf);
  }

  /** Bescheid aus dem Postfach, dessen Bezeichnung einen Namen trägt */
  async function bescheid(datum: string) {
    const [anfrage] = await sql`
      insert into postfach_requests (art, test, ok, code, message, bereitstellung_ids, fehler, request_xml, response_xml, server_response_xml)
      values ('anfrage', false, true, 0, '', '{}'::text[], '[]'::jsonb, '', '', '') returning id`;
    await sql`insert into postfach_documents (referenz_id, bereitstellung_id, datenart, veranlagungszeitraum, steuernummer, bescheiddatum,
        dateibezeichnung, mime_type, filename, sha256, size, test, request_id)
      values ('R1', 'B1', 'DivaBescheidESt', '2025', '000/000/00000', ${datum}, 'Bescheid_Erika_Beispiel', 'application/pdf',
        'Bescheid_Erika.pdf', 'abc', 5, false, ${anfrage!.id})`;
  }

  it("ist ohne Firma leer und legt auch keine an", async () => {
    expect(await modul.anstehend(new Date("2026-11-01T09:30:00Z"))).toBeNull();
    expect(await sql`select id from company`).toHaveLength(0);
  });

  it("zählt festgeschriebene Rechnungen ab dem Tag nach dem Zahlungsziel, nach deutscher Zeit", async () => {
    await firma();
    // Fällig am 15.09. und 28.10.2026, einem Mittwoch
    await rechnungenAnlegen(["2026-09-01", "2026-10-14"], "2026-09-01");
    const anzahl = async (zeit: string) => (await modul.anstehend(new Date(zeit)))?.ueberfaelligeRechnungen;
    expect(await anzahl("2026-09-15T12:00:00Z")).toBe(0);
    expect(await anzahl("2026-10-28T22:30:00Z")).toBe(1);
    // In Deutschland hat der 29. Oktober schon begonnen
    expect(await anzahl("2026-10-28T23:30:00Z")).toBe(2);
  }, 30_000);

  it("nennt die nächste offene Frist wie die Seite Fristen, dazu Zeit und Anzahl und sonst nichts", async () => {
    await firma();
    await rechnungenAnlegen(["2026-09-01"], "2026-09-02");
    expect(await modul.anstehend(new Date("2026-10-01T09:30:00Z"))).toEqual({
      stand: "2026-10-01T09:30:00.000Z",
      ueberfaelligeRechnungen: 1,
      naechsteFrist: { name: "Umsatzsteuer-Voranmeldung September 2026", tag: "2026-10-12" },
    });
  }, 30_000);

  it("nennt einen Bescheid mit offener Einspruchsfrist ohne den Namen seiner Datei", async () => {
    await firma();
    await rechnungenAnlegen(["2026-09-01"], "2026-09-02");
    await bescheid("2026-08-31");
    const angaben = await modul.anstehend(new Date("2026-10-01T09:30:00Z"));
    expect(angaben?.naechsteFrist).toEqual({ name: "Einspruch gegen einen Bescheid", tag: "2026-10-05" });
    expect(JSON.stringify(angaben)).not.toMatch(GEHEIM);
  }, 30_000);

  it("haben status --json enthält die Angaben neben dem Stand, ohne Beträge, Kunden und Rechnungsnummern", async () => {
    await firma();
    await rechnungenAnlegen(["2025-09-01"], "2025-09-02");
    const r = spawnSync(process.execPath, [CLI, "status", "--json"], { encoding: "utf8", timeout: 30_000 });
    expect(r.status, r.stderr).toBe(0);
    const { anstehend, ...rest } = JSON.parse(r.stdout);
    expect(rest).toMatchObject({ schema: 1, zeichen: { farbe: null, logo: null } });
    expect(Object.keys(anstehend)).toEqual(["stand", "ueberfaelligeRechnungen", "naechsteFrist"]);
    expect(Object.keys(anstehend.naechsteFrist)).toEqual(["name", "tag"]);
    expect(anstehend.ueberfaelligeRechnungen).toBe(1);
    expect(Math.abs(Date.now() - Date.parse(anstehend.stand))).toBeLessThan(60_000);
    expect(JSON.stringify(anstehend)).not.toMatch(GEHEIM);
    expect(r.stderr).toBe("");
  }, 60_000);

  it("scheitern die Angaben, steht der übrige Stand trotzdem da; der Grund auf stderr nennt keine Einzelheiten", async () => {
    await firma();
    await sql`alter table postfach_documents rename to postfach_weg`;
    try {
      const r = spawnSync(process.execPath, [CLI, "status", "--json"], { encoding: "utf8", timeout: 30_000 });
      expect(r.status, r.stderr).toBe(0);
      expect(JSON.parse(r.stdout)).toMatchObject({ schema: 1, version: expect.any(String), anstehend: null });
      expect(r.stderr.trim()).toBe("Überfällige Rechnungen und nächste Frist konnten nicht gelesen werden (42P01)");
    } finally {
      await sql`alter table postfach_weg rename to postfach_documents`;
    }
  }, 60_000);

  it("ohne --json rechnet der Befehl die Angaben nicht und zeigt sie nicht", async () => {
    await firma();
    const r = spawnSync(process.execPath, [CLI, "status"], { encoding: "utf8", timeout: 30_000 });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.split("\n").map((zeile) => zeile.split(":")[0])).toEqual(["Version", "ERiC", "Letzte Sicherung", "Speicher", ""]);
  }, 60_000);
});
