import { planAnsicht, type PlanExport } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { planExportAdresse, type PlanSuche } from "../../../lib/plan-auswahl.ts";
import type { LeseAnfrage } from "../../lese-route.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { PlanEingabe } from "./plan-speicher.ts";

/*
 * Export der Planung (#1611): derselbe Plan oder Vorschlag wie auf der Seite, als Einzelunternehmen (Form 43, SKR03, Ist) und
 * GmbH (Form 01, SKR04, Soll), und die Route für Inhaber und Steuerberatung. Alle Daten sind erfunden.
 */

const stand = vi.hoisted(() => ({ heute: "2027-02-15", rolle: "inhaber" }));
vi.mock("../../today.ts", () => ({ today: () => stand.heute }));
vi.mock("../../rollen.ts", () => ({ pruefeZugriff: async () => ({ id: "test-user", name: "Test", email: "t@example.de", role: stand.rolle }) }));

const actor = "test-user";
const BASIS = { von: "2026-01-01", bis: "2026-12-31" };
const VORGABEN = { verteilung: "saisonal", regler: 0 } as const;
/** Gegenkonto ohne Bank: im Einzelunternehmen das Privatkonto, in der GmbH eine sonstige Verbindlichkeit */
const KONTEN = {
  SKR03: { miete: "4210", kurs: "2150", privat: "1890", schuld: "1700" },
  SKR04: { miete: "6310", kurs: "6880", privat: "2180", schuld: "3500" },
} as const;
type Rahmen = keyof typeof KONTEN;

describe.skipIf(!testDatabaseUrl)("Export der Planung (Postgres, #1611)", () => {
  let sql: postgres.Sql;
  let auswertungen: typeof import("./index.ts");
  let abruf: (args: LeseAnfrage<"format">) => Promise<Response>;

  beforeAll(async () => {
    sql = await setupTestDb();
    auswertungen = await import("./index.ts");
    const { Route } = await import("../../../routes/api/auswertungen/planung.$format.ts");
    abruf = (Route.options.server!.handlers as unknown as { GET: typeof abruf }).GET;
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(rechtsform: string, rahmen: Rahmen, versteuerung: string, beginn = 1) {
    await leeren(sql)`truncate business_plan_values, business_plans, journal_lines, journal_entries, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen, rechtsform, wirtschaftsjahr_beginn)
      values (1, 'Hafen & Söhne', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', ${versteuerung}, ${rahmen}, ${rechtsform}, ${beginn})`;
  }

  /** Miete 1.000 € im Januar und 3.000 € im Juli, dazu ein Kursverlust von 120 €, den der Vorschlag nicht einplant */
  async function buchen(rahmen: Rahmen, gegenkonto: "privat" | "schuld" = "privat") {
    const { createManualEntry } = await import("../buchhaltung/manual.ts");
    const { miete, kurs, [gegenkonto]: gegen } = KONTEN[rahmen];
    for (const [date, description, account, betrag] of [
      ["2026-01-10", "Miete", miete, 100_000],
      ["2026-07-10", "Miete", miete, 300_000],
      ["2026-05-10", "Kursverlust", kurs, 12_000],
    ] as const) {
      const lines = [
        { account, debit: betrag, credit: 0 },
        { account: gegen, debit: 0, credit: betrag },
      ];
      await createManualEntry(actor, { date, description, lines }, stand.heute);
    }
  }

  const KURSVERLUST = "neutralAufwand|vorjahr|";
  const exportieren = (jahr: number, suche: PlanSuche = {}, rolle = "inhaber") => {
    const { regler = 0, verteilung = "saisonal", uebernommen = [] } = suche;
    return auswertungen.planExport({ jahr, vorgaben: { regler, verteilung }, uebernommen }, stand.heute, rolle);
  };
  const tabelle = ({ form, zeilen, monate }: Pick<PlanExport, "form" | "zeilen" | "monate">) => planAnsicht(form, zeilen, monate);
  const eingabe = (teil: Partial<PlanEingabe> = {}): PlanEingabe => ({ ...VORGABEN, reglerJeKostenart: {}, basis: BASIS, zeilen: [], ...teil });
  const hole = (format: string, adresse: string) => abruf({ request: new Request(`http://localhost${adresse}`), params: { format } });

  beforeEach(async () => {
    Object.assign(stand, { heute: "2027-02-15", rolle: "inhaber" });
    await firma("einzelunternehmen", "SKR03", "ist");
  });

  it.each([
    ["einzelunternehmen", "SKR03", "ist", "form43", "sonstigeAufwendungen"],
    ["gmbh", "SKR04", "soll", "form01", "neutralAufwand"],
  ] as const)("%s, %s, %s: Vorschlag wie auf der Seite, danach angelegt dieselbe Tabelle", async (rechtsform, rahmen, versteuerung, form, neutral) => {
    await firma(rechtsform, rahmen, versteuerung);
    await buchen(rahmen, rechtsform === "gmbh" ? "schuld" : "privat");
    const suche = { regler: 500, verteilung: "gleichmaessig", uebernommen: [KURSVERLUST] } as const;
    const vorschlag = (await exportieren(2027, { ...suche, uebernommen: [...suche.uebernommen] }))!;
    expect(vorschlag).toMatchObject({ art: "vorschlag", form, firma: "Hafen & Söhne", jahr: "2027", stand: "2027-02-15", regler: 500 });
    // 4.000 € Miete und 120 € Kursverlust, beide + 5 %
    const jahr = (key: string) => tabelle(vorschlag).find((z) => z.key === key)?.jahr;
    expect([jahr("raum"), jahr(neutral)]).toEqual([420_000, 12_600]);
    // Ohne Übernommenes zählt der Kursverlust nicht und steht unter „Nicht eingeplant“
    expect(tabelle((await exportieren(2027, { regler: 500 }))!).some((z) => z.key === neutral)).toBe(false);

    await auswertungen.planAnlegen(actor, 2027, eingabe({ regler: 500, verteilung: "gleichmaessig", zeilen: [...vorschlag.zeilen] }));
    // Gibt es den Plan, zählen die Vorgaben der Adresse nicht mehr
    const plan = (await exportieren(2027, { regler: -5_000 }))!;
    expect(plan).toMatchObject({
      art: "plan",
      form,
      jahr: "2027",
      regler: 500,
      verteilung: "gleichmaessig",
      zeitraum: { von: "2027-01-01", bis: "2027-12-31" },
    });
    expect(tabelle(plan)).toEqual(tabelle(vorschlag));
    const seite = await auswertungen.planSeite(2027, { ...VORGABEN, reglerJeKostenart: {} }, true);
    expect(tabelle(plan)).toEqual(tabelle({ form: seite.form, zeilen: seite.plan!.zeilen, monate: seite.plan!.monate }));
  });

  it("abweichendes Wirtschaftsjahr: seine Monate ab Oktober, im Dateinamen ohne Schrägstrich", async () => {
    await firma("gmbh", "SKR03", "soll", 10);
    await buchen("SKR03", "schuld");
    const e = (await exportieren(2027))!;
    expect(e).toMatchObject({ jahr: "2026/27", zeitraum: { von: "2026-10-01", bis: "2027-09-30" } });
    expect([e.monate[0], e.monate.length]).toEqual(["2026-10-01", 12]);
    const datei = await auswertungen.planDatei({ jahr: 2027, vorgaben: VORGABEN, uebernommen: [] }, "csv", stand.heute, "inhaber");
    expect(datei?.filename).toBe("Planung-Vorschlag-2026-27-Hafen-&-Söhne.csv");
  });

  it("nennt ein nach dem Anlegen geändertes Wirtschaftsjahr", async () => {
    await auswertungen.planAnlegen(actor, 2027, eingabe({ reglerJeKostenart: { raum: 1_000 } }));
    await sql`update company set wirtschaftsjahr_beginn = 7`;
    expect(await exportieren(2027)).toMatchObject({
      art: "plan",
      reglerJeKostenart: { raum: 1_000 },
      zeitraumGeaendert: true,
      zeitraum: { von: "2027-01-01", bis: "2027-12-31" },
    });
  });

  it("ohne Plan und ohne vollen gebuchten Monat oder in einem Jahr, das sich nicht planen lässt, gibt es keine Datei", async () => {
    expect(await exportieren(2027)).toBeNull();
    await buchen("SKR03");
    expect(await exportieren(2024)).toBeNull();
  });

  it("Route: Der Inhaber lädt den Vorschlag mit den Vorgaben der Adresse, die Steuerberatung erst den Plan", async () => {
    await buchen("SKR03");
    const adresse = planExportAdresse("csv", 2027, { regler: 1_000, uebernommen: [KURSVERLUST] });
    const vorschlag = await hole("csv", adresse);
    expect(vorschlag.status).toBe(200);
    expect(vorschlag.headers.get("content-disposition")).toContain("Planung-Vorschlag-2027-Hafen");
    const text = await vorschlag.text();
    expect(text).toContain("Vorschlag 2027");
    expect(text).toContain("Veränderung;gesamt +10,0\u00a0%");
    expect(text).toMatch(/\r\nRaumkosten;4400,00;1100,00;0,00;/);

    stand.rolle = "steuerberatung";
    const gesperrt = await hole("csv", adresse);
    expect([gesperrt.status, await gesperrt.text()]).toEqual([404, "Nicht gefunden"]);

    await auswertungen.planAnlegen(actor, 2027, eingabe());
    const plan = await hole("pdf", planExportAdresse("pdf", 2027, {}));
    expect([plan.status, plan.headers.get("content-type")]).toEqual([200, "application/pdf"]);
    expect(plan.headers.get("content-disposition")).toContain("Planung-2027-Hafen");
    expect(new TextDecoder("latin1").decode((await plan.arrayBuffer()).slice(0, 5))).toBe("%PDF-");
  });

  it.each([
    ["ohne Jahr", "csv", ""],
    ["fremdes Format", "xlsx", "?jahr=2027"],
    ["fremder Schlüssel", "csv", "?jahr=2027&uebernommen=notar"],
  ])("Route, %s: 404", async (_, format, abfrage) => {
    await auswertungen.planAnlegen(actor, 2027, eingabe());
    expect((await hole(format, `/api/auswertungen/planung/${format}${abfrage}`)).status).toBe(404);
  });
});
