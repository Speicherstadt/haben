import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Vorschau der Karte „Fußzeile“: Auch die eigenen Spalten zeigen die Werte, die auf dem Blatt stehen, also die Anschrift
 * auf Belegen mit Zusatz (#923) statt der Firmenanschrift. Daten erfunden.
 */
describe.skipIf(!testDatabaseUrl)("Vorschau der Fußzeile (Postgres, #923)", () => {
  let sql: postgres.Sql;
  let vorschau: typeof import("./fuss-vorschau.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    vorschau = await import("./fuss-vorschau.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  const firma = (beleg: { zusatz: string; strasse: string; plz: string; ort: string }) =>
    sql`insert into company(id, name, strasse, plz, ort, postanschrift_adresszusatz, postanschrift_strasse, postanschrift_plz, postanschrift_ort)
      values (1, 'Erika Mustermann', 'Lindenstraße 12', '10969', 'Berlin', ${beleg.zusatz}, ${beleg.strasse}, ${beleg.plz}, ${beleg.ort})
      on conflict (id) do update set name = excluded.name, strasse = excluded.strasse, plz = excluded.plz, ort = excluded.ort,
        postanschrift_adresszusatz = excluded.postanschrift_adresszusatz, postanschrift_strasse = excluded.postanschrift_strasse, postanschrift_plz = excluded.postanschrift_plz,
        postanschrift_ort = excluded.postanschrift_ort`;

  it("füllt die Platzhalter der eigenen Spalten mit der abweichenden Postanschrift", async () => {
    await firma({ zusatz: "c/o Musterbüro#12", strasse: "Hafenweg 3", plz: "20457", ort: "Hamburg" });
    expect((await vorschau.footerPreview()).values).toMatchObject({
      firma: "Erika Mustermann",
      adresszusatz: "c/o Musterbüro#12",
      strasse: "Hafenweg 3",
      plz: "20457",
      ort: "Hamburg",
    });
  });

  it("ohne abweichende Postanschrift mit der Firmenanschrift und ohne Zusatz", async () => {
    await firma({ zusatz: "", strasse: "", plz: "", ort: "" });
    expect((await vorschau.footerPreview()).values).toMatchObject({ adresszusatz: "", strasse: "Lindenstraße 12", plz: "10969", ort: "Berlin" });
  });

  it("zeigt den Namenszusatz automatisch unter dem Namen und füllt {namenszusatz} (#1361)", async () => {
    await firma({ zusatz: "", strasse: "", plz: "", ort: "" });
    await sql`update company set namenszusatz = 'Inh. Max Mustermann'`;
    const { automatic, values } = await vorschau.footerPreview();
    expect(automatic[0]!.slice(0, 2)).toEqual(["Erika Mustermann", "Inh. Max Mustermann"]);
    expect(values.namenszusatz).toBe("Inh. Max Mustermann");
  });
});
