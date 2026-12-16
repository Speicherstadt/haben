import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import accountingFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/accounting-contact.json" with { type: "json" };
import contactFixture from "../../../../../../packages/import/test-fixtures/sevdesk/buchhaltung-1.0/accounting-contact-kontakte.json" with { type: "json" };
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { json, sevdeskFakeFetch } from "./test-sevdesk-api.ts";

// #472: Debitor- und Kreditornummern aus sevDesk an die Kontakte, ohne eine Nummer doppelt zu vergeben
describe.skipIf(!testDatabaseUrl)("sevDesk-Personenkonten (Postgres)", () => {
  const TOKEN = "0123456789abcdef0123456789abcdef";
  let sql: postgres.Sql;
  let sevdesk: typeof import("./sevdesk.ts");
  let status = 200;
  // Zusätzliche Einträge nach der Fixture (je Rolle zählt die erste Nummer eines Kontakts)
  let weitere: object[] = [];
  // Dazu ein Eintrag zu einem Kontakt, den Haben nicht übernimmt (etwa ein Ansprechpartner)
  const ansprechpartner = {
    id: "499",
    objectName: "AccountingContact",
    contact: { id: "999", objectName: "Contact" },
    debitorNumber: "10099",
    creditorNumber: null,
  };
  const eintraege = () => [...accountingFixture.objects, ansprechpartner, ...weitere];
  // In der Fixture heißen alle Kontakte <anon>; der Abruf verknüpft über den Namen, deshalb hier je einer
  const kontakte = contactFixture.objects.map((c) => ({ ...c, name: `Kontakt ${c.id}` }));

  beforeAll(async () => {
    sql = await setupTestDb();
    sevdesk = await import("./sevdesk.ts");
    const importPkg = await import("@haben/import");
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
      'DE123456789', 'BY', 'DE89370400440532013000', 'ist', 'SKR03')`;
    // 10002 gehört in Haben schon einem anderen Kontakt; Kontakt 304 kennt Haben schon mit eigenem Kreditor
    await sql`insert into contacts (name, is_customer, debitor_nr) values ('Bestandskunde', true, 10002)`;
    await sql`insert into contacts (name, is_supplier, sevdesk_id, kreditor_nr) values ('Kontakt 304', true, '304', 70009)`;
    sevdesk.setSevdeskClientFactory(
      (o) =>
        new importPkg.SevdeskClient({
          ...o,
          minIntervalMs: 0,
          maxRetries: 0,
          sleep: async () => {},
          fetch: sevdeskFakeFetch(({ path, method, list }) => {
            expect(method).toBe("GET");
            if (path === "/Contact") return list(kontakte);
            if (path === "/AccountingContact") return status === 200 ? list(eintraege()) : json({ error: { message: "kaputt" } }, status);
          }),
        }),
    );
    await sevdesk.saveSevdeskKey("test-user", TOKEN);
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const nummern = () =>
    sql<{ sevdesk_id: string; debitor_nr: number | null; kreditor_nr: number | null }[]>`
      select sevdesk_id, debitor_nr, kreditor_nr from contacts where sevdesk_id is not null order by sevdesk_id`;

  it("meldet einen fehlgeschlagenen Abruf und übernimmt die Kontakte trotzdem", async () => {
    status = 500;
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    const latest = (await sevdesk.latestSevdeskImport())!;
    expect(latest.status).toBe("fertig");
    expect(latest.progress.failed.map((f) => f.number)).toContain("Debitoren und Kreditoren");
    expect((await nummern()).every((c) => c.debitor_nr === null && (c.kreditor_nr === null || c.sevdesk_id === "304"))).toBe(true);
    status = 200;
  });

  it("übernimmt freie Nummern und lässt belegte und vorhandene stehen, mit Hinweis", async () => {
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    expect(await nummern()).toEqual([
      { sevdesk_id: "301", debitor_nr: 10001, kreditor_nr: null },
      { sevdesk_id: "302", debitor_nr: null, kreditor_nr: null },
      { sevdesk_id: "303", debitor_nr: null, kreditor_nr: 70001 },
      { sevdesk_id: "304", debitor_nr: null, kreditor_nr: 70009 },
    ]);
    const latest = (await sevdesk.latestSevdeskImport())!;
    expect(latest.progress.sevdeskPersonenkonten).toEqual({ uebernommen: 2, vorhanden: 0, abweichend: 2, ohneKontakt: 2, nichtInHaben: 1 });
    expect(latest.progress.failed.find((f) => f.lexofficeId === "personenkonten/geloescht")?.message).toBe(
      "In sevDesk an gelöschten Kontakten, in Haben freigehalten: 70003 (<anon>), 70004 (<anon>).",
    );
    const hinweise = latest.progress.failed.filter((f) => f.lexofficeId.startsWith("personenkonto/")).map((f) => f.message);
    expect(hinweise).toEqual([
      "Debitor 10002 aus sevDesk nicht übernommen: Die Nummer gehört in Haben zu Bestandskunde.",
      "Kreditor 70002 aus sevDesk nicht übernommen: Der Kontakt hat in Haben schon 70009.",
    ]);
  });

  it("zählt bei einem zweiten Abruf übernommene Nummern als vorhanden", async () => {
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    expect((await sevdesk.latestSevdeskImport())!.progress.sevdeskPersonenkonten).toMatchObject({ uebernommen: 0, vorhanden: 2 });
  });

  it("vergibt keine Nummer, die ein anderer Kontakt früher trug", async () => {
    await sql`update contacts set debitor_nr = null where name = 'Bestandskunde'`;
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    const [c] = await sql`select debitor_nr from contacts where sevdesk_id = '302'`;
    expect(c!.debitor_nr).toBeNull();
  });

  it("lässt eine Nummer außerhalb des Bereichs stehen, mit Hinweis, und übernimmt die übrigen", async () => {
    // Kreditor 5000 wäre ein Sachkonto; 10007 für 303 ist frei
    weitere = [
      { id: "491", objectName: "AccountingContact", contact: { id: "301", objectName: "Contact" }, debitorNumber: null, creditorNumber: "5000" },
      { id: "492", objectName: "AccountingContact", contact: { id: "303", objectName: "Contact" }, debitorNumber: "10007", creditorNumber: null },
    ];
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    weitere = [];
    const latest = (await sevdesk.latestSevdeskImport())!;
    const byId = Object.fromEntries((await nummern()).map((c) => [c.sevdesk_id, c]));
    expect(byId["301"]).toMatchObject({ debitor_nr: 10001, kreditor_nr: null });
    expect(byId["303"]).toMatchObject({ debitor_nr: 10007, kreditor_nr: 70001 });
    expect(latest.progress.failed.filter((f) => f.lexofficeId === "personenkonto/301/kreditor").map((f) => f.message)).toEqual([
      "Kreditor 5000 aus sevDesk nicht übernommen: Kreditor: 70000 bis 99999 (fünfstellig, nach DATEV-Kontenrahmen).",
    ]);
  });

  it("wartet auf eine gleichzeitige Vergabe von Hand und überschreibt sie nicht", async () => {
    // Kontakt 301 ohne Nummer; eine zweite Verbindung vergibt 10006, während der Abruf läuft
    const [k] = await sql`select id from contacts where sevdesk_id = '301'`;
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update contacts set debitor_nr = null where id = ${k!.id}`;
    });
    const parallel = await sql.reserve();
    await parallel`begin`;
    await parallel`update contacts set debitor_nr = 10006 where id = ${k!.id}`;
    const lauf = sevdesk.startSevdeskImport("test-user", { wait: true });
    await new Promise((r) => setTimeout(r, 1500));
    await parallel`commit`;
    parallel.release();
    await lauf;
    const [c] = await sql`select debitor_nr from contacts where id = ${k!.id}`;
    expect(c!.debitor_nr).toBe(10006);
    const latest = (await sevdesk.latestSevdeskImport())!;
    expect(latest.progress.failed.map((f) => f.message)).toContain("Debitor 10001 aus sevDesk nicht übernommen: Der Kontakt hat in Haben schon 10006.");
  });
});
