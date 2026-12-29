import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Vermerke zum Jahresabschluss (#2174): E-Bilanz außerhalb von Haben übermittelt und Bilanz hinterlegt, je mit Tag, nur
 * nach dem Abschluss, zurücknehmbar, jede Änderung im Audit-Log. Keine Buchung hängt daran.
 */
describe.skipIf(!testDatabaseUrl)("Vermerke zum Jahresabschluss (Postgres)", () => {
  let sql: postgres.Sql;
  let vermerke: typeof import("./abschluss-vermerke.ts");
  const actor = "test-user";
  const heute = "2026-11-29";

  beforeAll(async () => {
    sql = await setupTestDb();
    vermerke = await import("./abschluss-vermerke.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate abschluss_vermerke, annual_submissions, year_closings, company cascade`;
  });

  async function firma(rechtsform: "gmbh" | "ug" | "einzelunternehmen", kontenrahmen: "SKR03" | "SKR04") {
    await sql`insert into company (id, name, strasse, plz, ort, steuernummer, bundesland, kontenrahmen, rechtsform)
      values (1, 'Nordlicht GmbH', 'Hafenallee 3', '28217', 'Bremen', '60/145/12345', 'HB', ${kontenrahmen}, ${rechtsform})`;
  }
  const abschliessen = (year: number) => sql`insert into year_closings (year) values (${year})`;

  it.each([
    ["gmbh", "SKR04"],
    ["ug", "SKR03"],
  ] as const)("%s, %s: E-Bilanz und Hinterlegung vermerken, lesen und zurücknehmen, mit Audit-Log", async (rechtsform, kontenrahmen) => {
    await firma(rechtsform, kontenrahmen);
    const [vorher] = await sql`select coalesce(max(id), 0) as bis from audit_log`;
    await expect(vermerke.vermerkeAbschluss(actor, 2025, "ebilanz", { datum: "2026-07-20" }, heute)).rejects.toThrow(
      "Das Jahr 2025 ist noch nicht abgeschlossen.",
    );
    await abschliessen(2025);

    const ebilanz = await vermerke.vermerkeAbschluss(actor, 2025, "ebilanz", { datum: "2026-07-20", note: "  Steuerberatung über DATEV " }, heute);
    expect(ebilanz).toMatchObject({ datum: "2026-07-20", note: "Steuerberatung über DATEV" });
    await vermerke.vermerkeAbschluss(actor, 2025, "hinterlegung", { datum: "2026-08-03", note: "" }, heute);
    expect(await vermerke.abschlussVermerke(2025)).toMatchObject({
      ebilanz: { datum: "2026-07-20", note: "Steuerberatung über DATEV" },
      hinterlegung: { datum: "2026-08-03", note: null },
    });
    expect(await vermerke.abschlussVermerke(2024)).toEqual({ ebilanz: null, hinterlegung: null, eroeffnungsbilanz: null });
    await expect(vermerke.vermerkeAbschluss(actor, 2025, "hinterlegung", { datum: "2026-08-04" }, heute)).rejects.toThrow(
      "Die Hinterlegung 2025 ist schon vermerkt.",
    );

    await vermerke.nimmAbschlussVermerkZurueck(actor, 2025, "ebilanz");
    expect(await vermerke.abschlussVermerke(2025)).toMatchObject({ ebilanz: null, hinterlegung: { datum: "2026-08-03" } });
    await expect(vermerke.nimmAbschlussVermerkZurueck(actor, 2025, "ebilanz")).rejects.toThrow("ist nicht vermerkt");
    // Nach dem Rückzug lässt sich wieder vermerken
    await vermerke.vermerkeAbschluss(actor, 2025, "ebilanz", { datum: "2026-07-21" }, heute);

    const protokoll = await sql`select actor, action, old_value ->> 'art' as alt, new_value ->> 'art' as neu from audit_log
      where table_name = 'abschluss_vermerke' and id > ${vorher!.bis} order by id`;
    expect(protokoll.map((p) => [p.actor, p.action, p.alt ?? p.neu])).toEqual([
      [actor, "INSERT", "ebilanz"],
      [actor, "INSERT", "hinterlegung"],
      [actor, "DELETE", "ebilanz"],
      [actor, "INSERT", "ebilanz"],
    ]);
  });

  it("prüft den Tag: nicht vor dem Ende des Geschäftsjahres, nicht in der Zukunft", async () => {
    await firma("gmbh", "SKR03");
    await abschliessen(2025);
    await expect(vermerke.vermerkeAbschluss(actor, 2025, "hinterlegung", { datum: "2025-12-31" }, heute)).rejects.toThrow(
      "vor dem Ende des Geschäftsjahres 2025",
    );
    await expect(vermerke.vermerkeAbschluss(actor, 2025, "hinterlegung", { datum: "2026-11-30" }, heute)).rejects.toThrow("in der Zukunft");
    await expect(vermerke.vermerkeAbschluss(actor, 2025, "hinterlegung", { datum: "kein Datum" }, heute)).rejects.toThrow("Bitte den Tag angeben.");
    expect(await vermerke.abschlussVermerke(2025)).toEqual({ ebilanz: null, hinterlegung: null, eroeffnungsbilanz: null });
  });

  it("lehnt den Vermerk ab, wenn Haben die E-Bilanz schon gesendet hat", async () => {
    await firma("gmbh", "SKR04");
    await abschliessen(2025);
    await sql`insert into annual_submissions (form, year, kind, ok, code, message, transfer_ticket, figures, request_xml, response_xml, server_response_xml)
      values ('ebilanz', 2025, 'send', true, 0, 'OK', 'EBI123456789', '{}', '', '', '')`;
    await expect(vermerke.vermerkeAbschluss(actor, 2025, "ebilanz", { datum: "2026-07-20" }, heute)).rejects.toThrow("schon über Haben übermittelt");
    // Die Hinterlegung hängt nicht daran
    await vermerke.vermerkeAbschluss(actor, 2025, "hinterlegung", { datum: "2026-08-03" }, heute);
  });

  it("wartet auf eine laufende Übermittlung der E-Bilanz und lehnt danach ab", async () => {
    await firma("gmbh", "SKR03");
    await abschliessen(2025);
    let vermerk: Promise<string> | undefined;
    // Eine Übermittlung hält die Sendesperre der E-Bilanz (submitEbilanz, uebermitteln) und protokolliert, bevor sie die Sperre
    // freigibt. Alles über tx: Der Testclient hat nur eine Verbindung.
    await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext('haben.jahreserklaerung.ebilanz.2025'))`;
      vermerk = vermerke.vermerkeAbschluss(actor, 2025, "ebilanz", { datum: "2026-07-20" }, heute).then(
        () => "vermerkt",
        (error: Error) => error.message,
      );
      // Wartet eine Anfrage dieser Datenbank auf eine Sperre? pg_locks gilt für den ganzen Server, daher mit der Datenbank
      const wartetAufSperre = async () => {
        for (let i = 0; i < 60; i++) {
          const [w] = await tx`select 1 from pg_locks where locktype = 'advisory' and not granted
            and database = (select oid from pg_database where datname = current_database())`;
          if (w) return "wartet";
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        return "keine Sperre";
      };
      expect(await Promise.race([vermerk.then(() => "fertig"), wartetAufSperre()])).toBe("wartet");
      await tx`insert into annual_submissions (form, year, kind, ok, code, message, transfer_ticket, figures, request_xml, response_xml, server_response_xml)
        values ('ebilanz', 2025, 'send', true, 0, 'OK', 'EBI123456789', '{}', '', '', '')`;
    });
    expect(await vermerk).toContain("schon über Haben übermittelt");
    expect((await vermerke.abschlussVermerke(2025)).ebilanz).toBeNull();
  });

  it("gibt es im Einzelunternehmen nicht", async () => {
    await firma("einzelunternehmen", "SKR03");
    await abschliessen(2025);
    await expect(vermerke.vermerkeAbschluss(actor, 2025, "ebilanz", { datum: "2026-07-20" }, heute)).rejects.toThrow("nur für GmbH und UG");
  });
});
