import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { EricGeprueftClient } from "../../test-eric.ts";
import { pdfText } from "../rechnungen/test-pdf-text.ts";

/*
 * Eröffnungsbilanz einer GmbH oder UG prüfen, senden und vermerken (§ 5b Abs. 1 Satz 4 EStG), getrennt von der E-Bilanz des
 * Jahres; mit und ohne Gründungsbuchung. Alle Angaben erfunden, gesendet wird nur an Testclients.
 */
const TAG = "2026-03-02";
const VOLL = { stammkapital: 2_500_000, eingefordert: 2_500_000 };
const HALB = { ...VOLL, eingefordert: 1_250_000 };

describe.skipIf(!testDatabaseUrl)("Eröffnungsbilanz übermitteln (Postgres)", () => {
  let sql: postgres.Sql;
  let eb: typeof import("./eroeffnungsbilanz.ts");
  let ebilanz: typeof import("./ebilanz.ts");
  let vermerke: typeof import("./abschluss-vermerke.ts");
  let buchhaltung: typeof import("../buchhaltung/index.ts");
  let crypto: typeof import("../../crypto.ts");
  const actor = "test-user";
  const today = "2026-04-10";

  beforeAll(async () => {
    sql = await setupTestDb();
    eb = await import("./eroeffnungsbilanz.ts");
    ebilanz = await import("./ebilanz.ts");
    vermerke = await import("./abschluss-vermerke.ts");
    buchhaltung = await import("../buchhaltung/index.ts");
    crypto = await import("../../crypto.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate journal_lines, journal_entries, annual_submissions, abschluss_vermerke, year_closings, elster_certificates, company cascade`;
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04", rechtsform: "gmbh" | "ug" | "einzelunternehmen" = "gmbh", foundedOn: string | null = TAG) {
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, rechtsform, founded_on)
      values (1, 'Nordlicht GmbH', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', ${kontenrahmen}, ${rechtsform}, ${foundedOn})`;
  }
  const KONTEN = {
    SKR03: { gesellschafter: "0730", gezeichnet: "0800", nicht: "0820", waren: "3980", bank: "1200" },
    SKR04: { gesellschafter: "3510", gezeichnet: "2900", nicht: "2910", waren: "1140", bank: "1800" },
  } as const;
  const buche = (soll: [string, number][], haben: string) =>
    buchhaltung.createManualEntry(
      actor,
      {
        date: TAG,
        description: "Stammkapital",
        lines: [
          ...soll.filter(([, debit]) => debit > 0).map(([account, debit]) => ({ account, debit, credit: 0 })),
          { account: haben, debit: 0, credit: soll.reduce((sum, [, debit]) => sum + debit, 0) },
        ],
      },
      today,
    );
  const gruenden = (kr: "SKR03" | "SKR04", { stammkapital, eingefordert }: typeof VOLL) => {
    const k = KONTEN[kr];
    return buche(
      [
        [k.gesellschafter, eingefordert],
        [k.nicht, stammkapital - eingefordert],
      ],
      k.gezeichnet,
    );
  };
  /** Ohne `isFake`, damit das Gateway eine Echtsendung bis zum Testclient durchlässt */
  const echt = () => {
    const client = new EricGeprueftClient();
    return { validate: client.validate.bind(client), send: client.send.bind(client), fetchPostfach: client.fetchPostfach.bind(client) };
  };
  const zertifikat = () => sql`insert into elster_certificates (filename, ciphertext) values ('test.pfx', ${crypto.encrypt(new Uint8Array([1, 2, 3]))})`;
  const senden = (gruendung?: typeof VOLL) =>
    eb.submitEroeffnungsbilanz(actor, 2026, echt(), { kind: "send", pin: "1234", herstellerId: "12345", today, gruendung });
  const pruefen = (gruendung?: typeof VOLL) => eb.submitEroeffnungsbilanz(actor, 2026, new EricGeprueftClient(), { kind: "validate", today, gruendung });

  describe.each(["SKR03", "SKR04"] as const)("%s", (kr) => {
    const k = KONTEN[kr];

    it.each([
      ["voll", VOLL],
      ["halb", HALB],
    ] as const)("%s eingefordert, gebucht: prüft mit den Konten der Buchung, eine andere Angabe gilt nicht", async (_, gruendung) => {
      await firma(kr);
      await gruenden(kr, gruendung);
      expect(await eb.eroeffnungsbilanzStand(2026)).toMatchObject({
        stichtag: TAG,
        gebucht: true,
        vorschlag: gruendung,
        issues: [],
        sent: null,
        vermerk: null,
      });
      expect((await pruefen({ stammkapital: 9_000_000, eingefordert: 9_000_000 })).ok).toBe(true);
      const [row] = await sql`select form, year, kind, request_xml, figures from annual_submissions`;
      expect(row).toMatchObject({ form: "eroeffnungsbilanz", year: 2026, kind: "validate", figures: { gruendung } });
      expect(row!.request_xml).toContain("statementType.EB ");
      expect(row!.request_xml).toContain(`accountNumber contextRef="D-AKTJAHR">${k.gezeichnet}<`);
      expect(row!.request_xml.includes(`>${k.nicht}<`)).toBe(gruendung === HALB);
    });

    it("bucht der Import das Stammkapital erst bei Einzahlung, genügen die Angaben, ohne Buchung und auch nach dem Abschluss", async () => {
      await firma(kr);
      const { withActor } = await import("../../db/actor.ts");
      const { openBooks, post } = await import("../buchhaltung/ledger.ts");
      await withActor(actor, async (tx) =>
        post(tx, await openBooks(tx), {
          date: "2026-03-20",
          description: "Einzahlung Stammkapital",
          sourceType: "import",
          sourceId: globalThis.crypto.randomUUID(),
          lines: [
            { account: k.bank, debit: 2_500_000, credit: 0, taxCode: null },
            { account: k.gezeichnet, debit: 0, credit: 2_500_000, taxCode: null },
          ],
        }),
      );
      await sql`insert into year_closings (year) values (2026)`;
      expect(await eb.eroeffnungsbilanzStand(2026)).toMatchObject({ gebucht: false, vorschlag: VOLL });
      await expect(eb.eroeffnungsbilanzPdf(today)).rejects.toThrow("Gib das Stammkapital");
      await expect(pruefen()).rejects.toThrow("Gib das Stammkapital");
      await expect(pruefen({ ...VOLL, eingefordert: 1_000_000 })).rejects.toThrow("mindestens");

      expect((await pruefen(HALB)).ok).toBe(true);
      const text = (await pdfText((await eb.eroeffnungsbilanzPdf(today, HALB)).pdf))!.replace(/\s+/g, " ");
      expect(text).toContain("Eröffnungsbilanz zum 02.03.2026");
      expect(text).toMatch(/Summe Aktiva 12\.500,00/);
      expect(await sql`select id from journal_entries`).toHaveLength(1);
      // Ohne Beleg im Journal kein Konto im Nachweis; beim nächsten Öffnen stehen die zuletzt geprüften Angaben da
      const [row] = await sql`select request_xml from annual_submissions`;
      expect(row!.request_xml).not.toMatch(/accountNumber [^>]*>\d/);
      expect((await eb.eroeffnungsbilanzStand(2026))?.vorschlag).toEqual(HALB);
    });

    it("eine Sacheinlage am Gründungstag: kein Abschnitt statt einer Bilanz nur mit dem Baranteil", async () => {
      await firma(kr);
      await buche([[k.gesellschafter, 1_250_000]], k.gezeichnet);
      await buche([[k.waren, 1_250_000]], k.gezeichnet);
      expect(await eb.eroeffnungsbilanzStand(2026)).toBeNull();
      await expect(pruefen(VOLL)).rejects.toThrow("Sacheinlage");
    });

    it("zählt getrennt vom Jahresabschluss: keine Sendung und kein Vermerk erledigt die andere Bilanz", async () => {
      await firma(kr);
      await gruenden(kr, HALB);
      await zertifikat();
      // Echt schon vor dem Abschluss des Jahres, aber nur einmal
      expect((await senden()).ok).toBe(true);
      await expect(senden()).rejects.toThrow("schon übermittelt");
      expect((await eb.eroeffnungsbilanzStand(2026))?.sent).toMatchObject({ kind: "send", ok: true });
      // Die Zahlen des Jahres sind damit nicht gemeldet (gemeldet.ts), Buchungen bleiben möglich
      expect(await buchhaltung.periodReported((await import("../../db/index.ts")).db, "2026-06-01")).toBe(false);
      const uebersicht = await ebilanz.ebilanzOverview(2026, "2027-02-10");
      expect(uebersicht).toMatchObject({ sent: null, history: [], vermerk: null, iabBerichtigung: false });

      await sql`insert into year_closings (year) values (2026)`;
      await vermerke.vermerkeAbschluss(actor, 2026, "ebilanz", { datum: "2027-02-01" }, "2027-02-10");
      expect((await eb.eroeffnungsbilanzStand(2026))?.vermerk).toBeNull();
      await expect(vermerke.vermerkeAbschluss(actor, 2026, "eroeffnungsbilanz", { datum: "2026-04-01" }, today)).rejects.toThrow(
        "schon über Haben übermittelt",
      );
      expect(await sql`select corrects_id from annual_submissions where corrects_id is not null`).toHaveLength(0);
    });
  });

  it("eine gesendete E-Bilanz des Jahres sperrt die Eröffnungsbilanz nicht", async () => {
    await firma("SKR03");
    await gruenden("SKR03", VOLL);
    await zertifikat();
    await sql`insert into annual_submissions (form, year, kind, ok, code, message, transfer_ticket, figures, request_xml, response_xml, server_response_xml)
      values ('ebilanz', 2026, 'send', true, 0, 'OK', 'EBI123456789', '{}', '', '', '')`;
    expect((await senden()).ok).toBe(true);
  });

  it("Vermerk für außerhalb übermittelte: ohne Abschluss, nach dem Gründungstag, danach sendet Haben nicht", async () => {
    await firma("SKR04");
    await zertifikat();
    const vermerken = (datum: string, year = 2026) => vermerke.vermerkeAbschluss(actor, year, "eroeffnungsbilanz", { datum }, today);
    await expect(vermerken(TAG)).rejects.toThrow("nach dem Gründungstag");
    await expect(vermerken("2026-04-01", 2025)).rejects.toThrow("nur im Jahr der Gründung");
    await vermerken("2026-04-01");
    expect((await eb.eroeffnungsbilanzStand(2026))?.vermerk).toMatchObject({ datum: "2026-04-01" });
    await expect(senden(VOLL)).rejects.toThrow("außerhalb von Haben übermittelt");
    await vermerke.nimmAbschlussVermerkZurueck(actor, 2026, "eroeffnungsbilanz");
    expect((await senden(VOLL)).ok).toBe(true);
  });

  it("nur im Jahr der Gründung einer GmbH oder UG, die UG ganz eingezahlt", async () => {
    await firma("SKR03", "ug");
    expect(await eb.eroeffnungsbilanzStand(2025)).toBeNull();
    expect(await eb.eroeffnungsbilanzStand(2026)).toMatchObject({ rechtsform: "ug", vorschlag: null });
    await expect(pruefen({ stammkapital: 100_000, eingefordert: 50_000 })).rejects.toThrow("ganz einzuzahlen");
    expect((await pruefen({ stammkapital: 100_000, eingefordert: 100_000 })).ok).toBe(true);
    await sql`update company set founded_on = null`;
    expect(await eb.eroeffnungsbilanzStand(2026)).toBeNull();
    await expect(pruefen(VOLL)).rejects.toThrow("Gründungsdatum");
  });

  it("frühestens am Tag nach der Gründung, mit vollständigen Firmendaten", async () => {
    await firma("SKR03", "gmbh", today);
    await zertifikat();
    await expect(senden(VOLL)).rejects.toThrow("ab dem Tag nach der Gründung");
    await sql`update company set steuernummer = '', founded_on = ${TAG}`;
    expect((await eb.eroeffnungsbilanzStand(2026))?.issues).toMatchObject([{ tone: "fehler", companyData: true }]);
    await expect(pruefen(VOLL)).rejects.toThrow("Steuernummer");
  });
});
