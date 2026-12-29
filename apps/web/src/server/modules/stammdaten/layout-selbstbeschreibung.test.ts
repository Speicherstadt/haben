import { buildEInvoice, startvorlage } from "@haben/dokumente";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sampleDocument } from "../../../../../../packages/dokumente/src/samples.ts";
import { schliessePdfLeser } from "../../pdf-leser.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { layoutSeiten } from "./layout-pdf.ts";
import { fakeUniverse, paketArchiv } from "./test-paket.ts";

/* Ein eigenes Layout nennt Optionen und Stellen des Logos selbst (#1472): vom Hochladen bis aufs Blatt */

const FUSS = '(id: "fuss", name: "Fuß", werte: ((id: "unten", name: "Unten"), (id: "seite", name: "Seitlich")))';
const mitAngabe = (angabe: string) => `${startvorlage("beleg")}
#metadata((${angabe})) <haben-layout>
#place(top + left, dx: 5mm, dy: 5mm, text(8pt)[FUSS-#d.look.at("options", default: (:)).at("fuss", default: "ohne") LOGO-#d.look.logoPosition])
`;
const VOLL = mitAngabe(`logo: ("links", "rechts"), optionen: (${FUSS},)`);

describe.skipIf(!testDatabaseUrl)("Layouts, die sich selbst beschreiben (Postgres, #1472)", () => {
  let layouts: typeof import("./layouts.ts");
  let setzen: typeof import("./layout-setzen.ts");
  let liste: typeof import("./layout-liste.ts");
  let letterhead: typeof import("./letterhead.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    layouts = await import("./layouts.ts");
    setzen = await import("./layout-setzen.ts");
    liste = await import("./layout-liste.ts");
    letterhead = await import("./letterhead.ts");
  }, 30_000);

  afterAll(async () => {
    schliessePdfLeser();
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate beleg_layouts, letterhead_profiles cascade`;
  });

  async function anlegen(source: string, name = "Hausstil") {
    const result = await layouts.createLayout(actor, { name, art: "beleg", source });
    if (!("id" in result)) throw new Error("Rückfrage statt Anlegen");
    return result.id;
  }

  const angabe = async (id: string) => (await liste.layoutChoice(id))?.selfDescription ?? null;

  async function blatt() {
    const { pdf } = await setzen.withCustomLayout("rechnung", await letterhead.loadLetterhead(), (lh) => buildEInvoice({ ...sampleDocument(), ...lh }));
    return (await layoutSeiten(pdf)).join("\n");
  }

  it("speichert die Angabe, und Wahl und Stelle kommen aufs Blatt", async () => {
    const id = await anlegen(VOLL);
    expect(await angabe(id)).toMatchObject({ logo: ["links", "rechts"], optionen: [{ id: "fuss", werte: [{ id: "unten" }, { id: "seite" }] }] });
    await layouts.assignLayout(actor, "rechnung", { kind: "eigen", id });
    await letterhead.saveDesign(actor, { logoPosition: "mitte" });
    expect(await blatt()).toContain("FUSS-unten LOGO-links");

    await letterhead.saveDesign(actor, { layoutOptions: { [id]: { fuss: "seite", farbe: "rot" } } });
    expect((await letterhead.loadDesign()).layoutOptions).toEqual({ [id]: { fuss: "seite" } });
    expect(await blatt()).toContain("FUSS-seite LOGO-links");

    // Der neue Quelltext kennt den Wert nicht mehr: Es gilt der erste, die Wahl bleibt gespeichert
    await layouts.replaceLayoutSource(actor, id, VOLL.replace('"seite"', '"rand"'));
    expect(await blatt()).toContain("FUSS-unten");
    expect((await letterhead.loadDesign()).layoutOptions).toEqual({ [id]: { fuss: "seite" } });
  }, 60_000);

  it("setzt je Markenprofil dessen eigene Wahl und nennt dessen Stellen des Logos", async () => {
    const { markenprofilAnlegen } = await import("./markenprofile.ts");
    const jeWert = FUSS.replace('name: "Seitlich"', 'name: "Seitlich", logo: ("rechts",)');
    const id = await anlegen(mitAngabe(`logo: ("links", "rechts"), optionen: (${jeWert},)`));
    const leer = { brand: "", email: "", phone: "", website: "", bankverbindungId: null };
    const studio = await markenprofilAnlegen(actor, { ...leer, name: "Studio" });
    for (const profil of [null, studio]) await layouts.assignLayout(actor, "rechnung", { kind: "eigen", id }, profil);
    await letterhead.saveDesign(actor, { layoutOptions: { [id]: { fuss: "seite" } } }, studio);

    const blattVon = async (profil?: string) => {
      const kopf = await letterhead.loadLetterhead(undefined, profil);
      const { pdf } = await setzen.withCustomLayout("rechnung", kopf, (lh) => buildEInvoice({ ...sampleDocument(), ...lh }));
      return (await layoutSeiten(pdf)).join("\n");
    };
    expect(await blattVon(studio)).toContain("FUSS-seite LOGO-rechts");
    expect(await blattVon()).toContain("FUSS-unten LOGO-rechts");
    expect((await liste.layoutOverview(studio)).hints.logoStellen?.text).toContain("setzt das Logo nur rechts.");
    expect((await liste.layoutOverview()).hints.logoStellen?.text).toContain("setzt das Logo nur links oder rechts.");
  }, 60_000);

  it("lässt ein Layout ohne Angabe, wie es war", async () => {
    const id = await anlegen(VOLL.replace(/#metadata.*\n/, ""));
    expect(await angabe(id)).toBeNull();
    await layouts.assignLayout(actor, "rechnung", { kind: "eigen", id });
    await letterhead.saveDesign(actor, { logoPosition: "mitte", layoutOptions: { [id]: { fuss: "seite" } } });
    expect((await letterhead.loadDesign()).layoutOptions).toEqual({});
    expect(await blatt()).toContain("FUSS-ohne LOGO-mitte");
    expect((await liste.layoutOverview()).hints).toEqual({});
  }, 60_000);

  it("nennt in den Hinweisen die Stellen, die das Layout ausschließt, auch je Option", async () => {
    const jeWert = FUSS.replace('name: "Seitlich"', 'name: "Seitlich", logo: ("rechts",)');
    const id = await anlegen(mitAngabe(`logo: ("links", "rechts"), optionen: (${jeWert},)`));
    await layouts.assignLayout(actor, "rechnung", { kind: "eigen", id });
    expect((await liste.layoutOverview()).hints.logoStellen?.text).toBe(
      "Betrifft Rechnungen: Das Layout „Hausstil“ setzt das Logo nur links oder rechts. Ist „Mitte“ gespeichert, steht es dort links.",
    );
    await letterhead.saveDesign(actor, { layoutOptions: { [id]: { fuss: "seite" } } });
    expect((await liste.layoutOverview()).hints.logoStellen?.text).toContain("setzt das Logo nur rechts.");
  }, 60_000);

  it.each([
    ["eine unbekannte Stelle", 'logo: ("oben",)', /<haben-layout> des Layouts stimmt nicht\. logo\[0\]: Eine Stelle/],
    ["eine leere Liste", "logo: ()", /logo: Die Liste ist leer/],
    ["mehr als drei Optionen", `optionen: (${["a", "b", "c", "d"].map((id) => FUSS.replace('"fuss"', `"${id}"`)).join(", ")})`, /höchstens 3 Optionen/],
    ["doppelte IDs", `optionen: (${FUSS}, ${FUSS})`, /Option „fuss“ gibt es doppelt/],
  ])(
    "lehnt beim Hochladen ab: %s",
    async (_was, roh, meldung) => {
      await expect(anlegen(mitAngabe(roh))).rejects.toThrow(meldung);
      expect(await sql`select 1 from beleg_layouts`).toHaveLength(0);
    },
    60_000,
  );

  it("lehnt eine doppelte Angabe ab", async () => {
    await expect(anlegen(`${VOLL}\n#metadata((logo: "links")) <haben-layout>`)).rejects.toThrow("darf nur einmal vorkommen");
  }, 60_000);

  it("löscht mit dem Layout auch seine gewählten Optionen, die anderen bleiben", async () => {
    const id = await anlegen(VOLL);
    await letterhead.saveDesign(actor, { layoutOptions: { [id]: { fuss: "seite" }, modern: { akzent: "sparsam" } } });
    await layouts.deleteLayout(actor, id);
    expect((await letterhead.loadDesign()).layoutOptions).toEqual({ modern: { akzent: "sparsam" } });
  }, 60_000);

  it("liest die Angabe nach einem Umzug mit „Pakete neu laden“ nach", async () => {
    const fetch = fakeUniverse({ "@preview/demo:0.1.0": paketArchiv("demo", "0.1.0", "#let marke() = []") });
    const source = `#import "@preview/demo:0.1.0": marke\n${VOLL}\n#marke()\n`;
    const input = { name: "Mit Paket", art: "beleg" as const, source, approve: ["@preview/demo:0.1.0"] };
    const { id } = (await layouts.createLayout(actor, input, { fetch })) as { id: string };
    // So steht ein übernommenes Layout mit Paketen in der Datenbank (insertImportedLayout)
    await sql`update beleg_layouts set self_description = null where id = ${id}`;
    await layouts.reloadPackages(actor, id, { fetch });
    expect(await angabe(id)).toMatchObject({ logo: ["links", "rechts"] });
  }, 60_000);
});
