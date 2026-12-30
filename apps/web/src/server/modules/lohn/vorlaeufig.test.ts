import { lohnsteuerVorlaeufig } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { pdfTextLines } from "../belege/pdf-text.ts";
import { ACTOR, AUSHILFE, firma, GGF } from "../liquiditaet/test-liquiditaet.ts";

/*
 * Lohnsteuer 2027 nach der Übergangsregel des BMF (#2327) mit Postgres: Der Vermerk steht an der gespeicherten Abrechnung
 * und im PDF, im Entwurf wie festgeschrieben; beim Minijob nicht.
 */

const VERMERK = lohnsteuerVorlaeufig(2027)!;

describe.skipIf(!testDatabaseUrl)("Lohnsteuer 2027 vorläufig (Postgres)", () => {
  let lohn: typeof import("./index.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    lohn = await import("./index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate payslip_cancellations, payslips, payroll_runs, employees cascade`;
    await firma(sql, { rechtsform: "gmbh", kontenrahmen: "SKR04", versteuerung: "soll" });
  });

  /** Rechnet den Monat ab und gibt id und Hinweise der Abrechnung zurück */
  async function abgerechnet(mitarbeiter: typeof GGF, year: number, month: number) {
    await lohn.saveEmployee(ACTOR, null, mitarbeiter);
    expect(await lohn.abrechnen(ACTOR, { year, month, zahltag: `${year}-${String(month).padStart(2, "0")}-28` })).toEqual({ angelegt: 1, fehler: [] });
    const [p] = await sql<{ id: string; hinweise: string[] }[]>`select id, hinweise from payslips`;
    return p!;
  }

  async function pdfText(id: string, heute: string) {
    const datei = await lohn.abrechnungDatei(id, heute);
    return ((await pdfTextLines(datei!.data)) ?? []).map((zeile) => zeile.text).join(" ");
  }

  it("Geschäftsführerin, Januar 2027: Vermerk an der Abrechnung und im PDF, als Entwurf und festgeschrieben", async () => {
    const p = await abgerechnet(GGF, 2027, 1);
    expect(p.hinweise).toEqual([VERMERK]);
    expect(await pdfText(p.id, "2027-01-27")).toContain(VERMERK);
    await lohn.festschreiben(ACTOR, { id: p.id }, "2027-01-27");
    expect(await pdfText(p.id, "2027-01-27")).toContain(VERMERK);
  });

  it.each([
    ["Geschäftsführerin, Dezember 2026", GGF, 2026, 12],
    ["Minijob, Januar 2027", AUSHILFE, 2027, 1],
  ] as const)("%s: kein Vermerk", async (_, mitarbeiter, year, month) => {
    const p = await abgerechnet(mitarbeiter, year, month);
    expect(p.hinweise).toEqual([]);
    const text = await pdfText(p.id, `${year}-12-28`);
    expect(text).toContain("Auszahlungsbetrag");
    expect(text).not.toContain("vorläufig");
  });
});
