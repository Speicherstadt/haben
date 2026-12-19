import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { kuerzeKorrektur } from "../rechnungen/test-korrektur.ts";

describe.skipIf(!testDatabaseUrl)("Projekte mit Budget (PostgreSQL)", () => {
  let sql: postgres.Sql;
  let m: typeof import("./index.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  const actor = "test-projekte";
  const heute = "2026-12-19";
  let kunde: string;
  let andererKunde: string;

  /** Rechnung über `netto` Cent zu 19 % */
  const entwurf = (netto: number, extra: Record<string, unknown> = {}) => ({
    contactId: kunde,
    issueDate: "2026-11-02",
    serviceFrom: null,
    serviceTo: null,
    paymentTermDays: 14,
    format: "zugferd" as const,
    note: "",
    lines: [{ description: "Entwicklung", quantity: 1000, unit: "Std." as const, unitPrice: netto, taxRate: 1900 as const }],
    ...extra,
  });

  const festschreiben = async (netto: number, projectId: string | null, extra: Record<string, unknown> = {}) =>
    invoices.finalizeInvoice(actor, (await invoices.createDraft(actor, entwurf(netto, { projectId, ...extra }))).id, kleinunternehmerStand);

  const stand = async (projectId: string) => (await m.listProjects(heute, { contactId: kunde })).find((p) => p.id === projectId)!;

  const neuerKunde = async (name: string, kundennummer: string) =>
    (
      await contacts.createContact(actor, {
        kundennummer,
        name,
        strasse: "Hafenstraße 5",
        plz: "20457",
        ort: "Hamburg",
        land: "DE",
        email: "buchhaltung@example.com",
        ustId: "",
        iban: "",
        leitwegId: "",
        defaultFormat: null,
      })
    ).id;

  beforeAll(async () => {
    sql = await setupTestDb();
    m = await import("./index.ts");
    invoices = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate audit_log, invoice_projects, projects, journal_lines, journal_entries, invoice_lines, invoices,
      invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
    kunde = await neuerKunde("Nordwerk Software GmbH", "10001");
    andererKunde = await neuerKunde("Südhafen AG", "10002");
  });

  describe("Anlegen, Ändern, Archivieren, Löschen", () => {
    it("legt Projekte je Kunde mit eindeutigem Namen an, ohne Rücksicht auf Groß- und Kleinschreibung", async () => {
      const id = await m.createProject(actor, kunde, { name: " Relaunch ", budgetCents: 1_000_000, endsOn: "2026-12-31" });
      await expect(m.createProject(actor, kunde, { name: "RELAUNCH", budgetCents: null, endsOn: null })).rejects.toThrow(/gibt es bei diesem Kunden schon/);
      // Beim anderen Kunden darf derselbe Name stehen
      await m.createProject(actor, andererKunde, { name: "Relaunch", budgetCents: null, endsOn: null });
      expect(await m.listProjects(heute, { contactId: kunde })).toMatchObject([
        { id, name: "Relaunch", budgetCents: 1_000_000, endsOn: "2026-12-31", archived: false, used: 0, planned: 0, customer: "Nordwerk Software GmbH" },
      ]);
    });

    it("lehnt leere Namen, negatives Budget und Lieferanten ab", async () => {
      await expect(m.createProject(actor, kunde, { name: "  ", budgetCents: null, endsOn: null })).rejects.toThrow(/1 bis 120 Zeichen/);
      await expect(m.createProject(actor, kunde, { name: "X", budgetCents: -1, endsOn: null })).rejects.toThrow(/nicht negativ/);
      await sql`update contacts set is_customer = false, is_supplier = true where id = ${andererKunde}`;
      await expect(m.createProject(actor, andererKunde, { name: "X", budgetCents: null, endsOn: null })).rejects.toThrow(/kein Kunde/);
    });

    it("löscht nur ohne Rechnungen und hält jede Änderung im Audit-Log fest", async () => {
      const frei = await m.createProject(actor, kunde, { name: "Frei", budgetCents: null, endsOn: null });
      const belegt = await m.createProject(actor, kunde, { name: "Belegt", budgetCents: 500_000, endsOn: null });
      await invoices.createDraft(actor, entwurf(10_000, { projectId: belegt }));
      await m.updateProject(actor, frei, { name: "Frei", budgetCents: 100, endsOn: "2027-01-31" });
      await m.deleteProject(actor, frei);
      await expect(m.deleteProject(actor, belegt)).rejects.toThrow(/Archiviere es/);
      await m.setProjectArchived(actor, belegt, true);
      expect(await m.listProjects(heute, { contactId: kunde, archived: false })).toEqual([]);
      const log = await sql`select table_name, action from audit_log where table_name in ('projects', 'invoice_projects') order by id`;
      expect(log.map((r) => `${r.table_name} ${r.action}`)).toEqual([
        "projects INSERT",
        "projects INSERT",
        "invoice_projects INSERT",
        "projects UPDATE",
        "projects DELETE",
        "projects UPDATE",
      ]);
    });
  });

  describe("Verbrauch aus den Rechnungen", () => {
    it("zählt festgeschriebene Rechnungen als verbraucht und Entwürfe als geplant, netto", async () => {
      const p = await m.createProject(actor, kunde, { name: "Relaunch", budgetCents: 1_000_000, endsOn: null });
      await festschreiben(300_000, p);
      await invoices.createDraft(actor, entwurf(200_000, { projectId: p }));
      // Ohne Projekt zählt nichts
      await festschreiben(999_000, null);
      expect(await stand(p)).toMatchObject({
        used: 300_000,
        planned: 200_000,
        invoiceCount: 1,
        figures: { rest: 700_000, restAfterPlanned: 500_000, usedBp: 3000, overrun: false },
      });
    });

    it("gibt das Budget mit dem Storno zurück, auch für eine Korrektur samt deren Storno", async () => {
      const p = await m.createProject(actor, kunde, { name: "Relaunch", budgetCents: 1_000_000, endsOn: null });
      const rechnung = await festschreiben(400_000, p);
      const korrektur = await invoices.createCorrection(actor, rechnung.id, "2026-11-10");
      await kuerzeKorrektur(invoices, actor, korrektur.id);
      expect(await stand(p)).toMatchObject({ used: 400_000, planned: -200_000 });
      await invoices.finalizeInvoice(actor, korrektur.id, kleinunternehmerStand);
      expect(await stand(p)).toMatchObject({ used: 200_000, planned: 0, invoiceCount: 1 });
      // Storno der Rechnung storniert auch die Korrektur (Storno → Korrektur → Rechnung)
      await invoices.cancelInvoice(actor, rechnung.id, "2026-11-20");
      expect(await stand(p)).toMatchObject({ used: 0, invoiceCount: 1 });
      expect(await m.projectOfInvoice((await sql`select id from invoices where kind = 'storno' limit 1`)[0]!.id)).toMatchObject({ id: p });
    });

    it("zählt Abschlag und Schlussrechnung zusammen einmal als Leistung", async () => {
      const p = await m.createProject(actor, kunde, { name: "Relaunch", budgetCents: 1_000_000, endsOn: null });
      const abschlag = await festschreiben(300_000, p, { variant: "abschlag" });
      await festschreiben(800_000, p, { variant: "schluss", deducts: [abschlag.id] });
      expect(await stand(p)).toMatchObject({ used: 800_000, invoiceCount: 2, figures: { rest: 200_000 } });
    });
  });

  describe("Zuordnung", () => {
    it("ordnet nur Projekte des Kunden zu und lässt Storno und Korrektur beim Projekt der Rechnung", async () => {
      const fremd = await m.createProject(actor, andererKunde, { name: "Fremd", budgetCents: null, endsOn: null });
      await expect(invoices.createDraft(actor, entwurf(1_000, { projectId: fremd }))).rejects.toThrow(/anderen Kunden/);
      const p = await m.createProject(actor, kunde, { name: "Eigen", budgetCents: null, endsOn: null });
      const rechnung = await festschreiben(1_000, p);
      const korrektur = await invoices.createCorrection(actor, rechnung.id, "2026-11-10");
      await expect(m.setInvoiceProject(actor, korrektur.id, p)).rejects.toThrow(/zählen zum Projekt der Rechnung/);
      expect(await m.projectOfInvoice(korrektur.id)).toMatchObject({ id: p, name: "Eigen" });
    });

    it("bietet kein archiviertes Projekt an, behält es aber an der Rechnung", async () => {
      const p = await m.createProject(actor, kunde, { name: "Alt", budgetCents: null, endsOn: null });
      const draft = await invoices.createDraft(actor, entwurf(1_000, { projectId: p }));
      await m.setProjectArchived(actor, p, true);
      expect((await m.projectChoices(null)).map((c) => c.id)).toEqual([]);
      expect(await m.projectChoices(draft.id)).toMatchObject([{ id: p, contactId: kunde, archived: true, used: 0, planned: 0 }]);
      // Speichern mit demselben Projekt geht, ein neuer Entwurf damit nicht
      await invoices.updateDraft(actor, draft.id, entwurf(2_000, { projectId: p }));
      await expect(invoices.createDraft(actor, entwurf(1_000, { projectId: p }))).rejects.toThrow(/archiviert/);
    });

    it("ändert das Projekt einer festgeschriebenen Rechnung, ohne das Siegel zu berühren", async () => {
      const a = await m.createProject(actor, kunde, { name: "A", budgetCents: 100_000, endsOn: null });
      const b = await m.createProject(actor, kunde, { name: "B", budgetCents: 100_000, endsOn: null });
      const rechnung = await festschreiben(50_000, a);
      await m.setInvoiceProject(actor, rechnung.id, b);
      expect([(await stand(a)).used, (await stand(b)).used]).toEqual([0, 50_000]);
      await m.setInvoiceProject(actor, rechnung.id, null);
      expect(await m.projectOfInvoice(rechnung.id)).toBeNull();
    });

    it("lässt das Projekt beim Speichern ohne Angabe (REST-API), bis der Kunde wechselt", async () => {
      const p = await m.createProject(actor, kunde, { name: "Eigen", budgetCents: null, endsOn: null });
      const draft = await invoices.createDraft(actor, entwurf(1_000, { projectId: p }));
      await invoices.updateDraft(actor, draft.id, entwurf(2_000));
      expect(await m.projectOfInvoice(draft.id)).toMatchObject({ id: p });
      await invoices.updateDraft(actor, draft.id, entwurf(2_000, { contactId: andererKunde }));
      expect(await m.projectOfInvoice(draft.id)).toBeNull();
    });

    it("übernimmt das Projekt in Kopie und Ersatz, ein archiviertes nicht", async () => {
      const p = await m.createProject(actor, kunde, { name: "Eigen", budgetCents: null, endsOn: null });
      const rechnung = await festschreiben(1_000, p);
      const kopie = await invoices.copyInvoice(actor, rechnung.id, heute);
      await invoices.cancelInvoice(actor, rechnung.id, "2026-11-20");
      const ersatz = await invoices.copyInvoice(actor, rechnung.id, heute, { replacement: true });
      expect([await m.projectOfInvoice(kopie.id), await m.projectOfInvoice(ersatz.id)]).toMatchObject([{ id: p }, { id: p }]);
      await m.setProjectArchived(actor, p, true);
      expect(await m.projectOfInvoice((await invoices.copyInvoice(actor, rechnung.id, heute)).id)).toBeNull();
    });
  });

  describe("Rückfrage beim Festschreiben", () => {
    const rueckfrage = async (id: string, bestaetigt: string | null = null) =>
      invoices.finalizeInvoice(actor, id, kleinunternehmerStand, undefined, undefined, { bestaetigt });

    it("fragt bei überschrittenem Budget nach und schreibt mit dem bestätigten Stand fest", async () => {
      const p = await m.createProject(actor, kunde, { name: "Relaunch", budgetCents: 500_000, endsOn: null });
      await festschreiben(400_000, p);
      const draft = await invoices.createDraft(actor, entwurf(200_000, { projectId: p }));
      const fehler = await rueckfrage(draft.id).catch((e: unknown) => e);
      expect(fehler).toBeInstanceOf(invoices.ProjektRueckfrageError);
      const { key, warnings, projectName } = fehler as InstanceType<typeof invoices.ProjektRueckfrageError>;
      expect({ projectName, warnings }).toEqual({ projectName: "Relaunch", warnings: [{ kind: "budget", rest: 100_000, net: 200_000 }] });
      // Ein anderer Stand gilt nicht als bestätigt; ohne Nummer bleibt der Entwurf
      await expect(rueckfrage(draft.id, `${key}x`)).rejects.toBeInstanceOf(invoices.ProjektRueckfrageError);
      expect((await sql`select status, number from invoices where id = ${draft.id}`)[0]).toEqual({ status: "draft", number: null });
      expect(await rueckfrage(draft.id, key)).toMatchObject({ status: "final" });
      expect(await stand(p)).toMatchObject({ used: 600_000, figures: { rest: -100_000, overrun: true } });
    });

    it("fragt bei einer Leistung nach dem Enddatum nach, nicht bei einer, die ins Budget passt", async () => {
      const p = await m.createProject(actor, kunde, { name: "Relaunch", budgetCents: 500_000, endsOn: "2026-10-31" });
      const passt = await invoices.createDraft(actor, entwurf(100_000, { projectId: p, serviceFrom: "2026-10-01", serviceTo: "2026-10-31" }));
      expect(await rueckfrage(passt.id)).toMatchObject({ status: "final" });
      const spaet = await invoices.createDraft(actor, entwurf(100_000, { projectId: p, serviceFrom: "2026-11-01", serviceTo: "2026-11-02" }));
      await expect(rueckfrage(spaet.id)).rejects.toMatchObject({ warnings: [{ kind: "endDate", endsOn: "2026-10-31", serviceDate: "2026-11-02" }] });
    });

    it("schreibt ohne Rückfrage fest, wo niemand gefragt werden kann (Vorlage, REST-API)", async () => {
      const p = await m.createProject(actor, kunde, { name: "Klein", budgetCents: 1_000, endsOn: "2026-01-01" });
      expect(await festschreiben(500_000, p)).toMatchObject({ status: "final" });
    });
  });
});
