import nodemailer from "nodemailer";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

describe.skipIf(!testDatabaseUrl)("Monatliche Voranmeldung zum Jahreswechsel (#4344, Postgres)", () => {
  let sql: postgres.Sql;
  let ust: typeof import("../umsatzsteuer/index.ts");
  let mail: typeof import("../mail/mail.ts");
  let erinnerung: typeof import("./fristen-mail.ts");
  const gesendet: { subject: string; text: string; html: string }[] = [];

  beforeAll(async () => {
    sql = await setupTestDb();
    ust = await import("../umsatzsteuer/index.ts");
    mail = await import("../mail/mail.ts");
    erinnerung = await import("./fristen-mail.ts");
    mail.setMailTransportForTests(() => {
      const transport = nodemailer.createTransport({ jsonTransport: true });
      return {
        sendMail: async (nachricht: (typeof gesendet)[number]) => {
          gesendet.push(nachricht);
          return transport.sendMail(nachricht);
        },
      } as unknown as ReturnType<typeof nodemailer.createTransport>;
    });
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    gesendet.length = 0;
    await leeren(
      sql,
    )`truncate journal_lines, journal_entries, vat_frequencies, vat_extensions, mail_log, mail_settings, kleinunternehmer_changes, company cascade`;
  });

  // 47.367 € zu 19 % und 4 € zu 7 % ergeben 8.999,73 € + 0,28 €. Genau auf der Grenze: 8.999,16 € + 0,84 €.
  async function vorjahr(rahmen: "SKR03" | "SKR04", grenzfall = false) {
    const skr03 = rahmen === "SKR03";
    await sql`insert into company (id, name, bundesland, founded_on, versteuerung, kontenrahmen, erste_voranmeldung)
      values (1, 'Testfirma', 'BY', '2020-01-01', ${skr03 ? "ist" : "soll"}, ${rahmen}, '2027-01')`;
    await sql`insert into vat_frequencies (year, frequency) values (2026, 'vierteljaehrlich')`;
    const { withActor } = await import("../../db/actor.ts");
    const { openBooks, post } = await import("../buchhaltung/index.ts");
    const [normal, ermaessigt, ust19, ust7] = grenzfall ? ([4_736_400, 1200, 899_916, 84] as const) : ([4_736_700, 400, 899_973, 28] as const);
    await withActor("test", async (tx) =>
      post(tx, await openBooks(tx), {
        date: "2026-01-15",
        description: "Erlöse",
        sourceType: "manuell",
        sourceId: crypto.randomUUID(),
        lines: [
          { account: skr03 ? "1200" : "1800", debit: normal + ermaessigt + ust19 + ust7, credit: 0, taxCode: null },
          { account: skr03 ? "8400" : "4400", debit: 0, credit: normal, taxCode: "USt19" },
          { account: skr03 ? "8300" : "4300", debit: 0, credit: ermaessigt, taxCode: "USt7" },
          { account: skr03 ? "1776" : "3806", debit: 0, credit: ust19, taxCode: "USt19" },
          { account: skr03 ? "1771" : "3801", debit: 0, credit: ust7, taxCode: "USt7" },
        ],
      }),
    );
  }

  it("bei genau 9.000 € kein Hinweis", async () => {
    await vorjahr("SKR03", true);
    expect((await ust.frequencyOverview(2027, "2020-01-01")).previousYearTax).toBe(900_000);
    expect(await ust.monatswechselHinweis("2027-01-01")).toBeNull();
  });

  it("ab Januar bei 9.000,01 € bis zum Speichern, auch wenn das Quartal bleibt", async () => {
    await vorjahr("SKR04");
    expect(await ust.monatswechselHinweis("2026-12-31")).toBeNull();
    const hinweis = await ust.monatswechselHinweis("2027-01-01");
    expect(hinweis).toMatchObject({ datum: "2027-02-10", link: "/umsatzsteuer/2027-01#ust-fristen" });
    expect(hinweis?.detail).toMatch(/9\.000,01\s€.*9\.000\s€.*10\.02\.2027/);
    expect(hinweis?.detail).not.toContain("Sondervorauszahlung");
    await ust.saveFrequency("test", { year: 2027, fromMonth: 1, frequency: "vierteljaehrlich" });
    expect(await ust.monatswechselHinweis("2027-01-02")).toBeNull();
  });

  it("erinnert erst im eigenen Abgabejahr und nur ab der ersten Voranmeldung aus Haben (#3662)", async () => {
    await vorjahr("SKR03");
    await sql`update company set erste_voranmeldung = '2028-01'`;
    expect(await ust.monatswechselHinweis("2027-01-01")).toBeNull();
    await sql`update company set erste_voranmeldung = '2027-07'`;
    await sql`insert into vat_extensions (year, active) values (2026, true)`;
    const hinweis = await ust.monatswechselHinweis("2027-01-01");
    expect(hinweis).toMatchObject({ datum: "2027-09-10", link: "/umsatzsteuer/2027-07#ust-fristen" });
    expect(hinweis?.detail).toContain("Juli bis 10.09.2027");
    expect(hinweis?.detail).not.toContain("Sondervorauszahlung");
  });

  it("fordert nach einer Korrektur des Vorjahres nicht zur erneuten Anmeldung der Sondervorauszahlung auf", async () => {
    await vorjahr("SKR03");
    await ust.saveFrequency("test", { year: 2026, fromMonth: 1, frequency: "monatlich" });
    await ust.saveDauerfrist("test", { year: 2027, active: true, sondervorauszahlung: 81_800, fromMonth: null });
    await ust.saveFrequency("test", { year: 2026, fromMonth: 1, frequency: "vierteljaehrlich" });
    const hinweis = await ust.monatswechselHinweis("2027-01-02");
    expect(hinweis?.detail).toMatch(/Sondervorauszahlung.*10\.02\.2027.*eingetragen/);
    expect(hinweis?.detail).not.toContain("anmelden und zahlen");
    expect(hinweis?.datum).toBe("2027-03-10");
  });

  it("bei Befreiung nur mit Monatsvorschlag, nie bei übernommenem Monat", async () => {
    await vorjahr("SKR03");
    await sql`update vat_frequencies set frequency = 'keine'`;
    expect(await ust.monatswechselHinweis("2027-01-01")).not.toBeNull();
    await sql`update vat_frequencies set frequency = 'monatlich'`;
    expect(await ust.monatswechselHinweis("2027-01-01")).toBeNull();
  });

  it("Kleinunternehmer ohne Monatsvorschlag bekommen keine Aufgabe, trotz übernommener Befreiung", async () => {
    await sql`insert into company (id, name, founded_on, kleinunternehmer) values (1, 'Testfirma', '2026-01-01', true)`;
    await sql`insert into vat_frequencies (year, frequency) values (2026, 'keine')`;
    expect((await ust.frequencyOverview(2027, "2026-01-01")).kleinunternehmer).toBe(true);
    expect(await ust.monatswechselHinweis("2027-01-01")).toBeNull();
  });

  it("erinnert auch allein einmal per Mail, die Sondervorauszahlung vor der verlängerten Januarfrist", async () => {
    await vorjahr("SKR03");
    await sql`insert into vat_extensions (year, active) values (2026, true)`;
    await mail.saveMailSettings("test", {
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "test",
      password: "test",
      fromAddress: "test@example.com",
      reminderTo: "test@example.com",
      remindersEnabled: true,
      reminderDays: [1],
    });
    const hinweis = await ust.monatswechselHinweis("2027-01-01");
    expect(hinweis?.datum).toBe("2027-02-10");
    for (const tag of ["2027-01-01", "2027-01-02"]) await erinnerung.runDueFristenMails(tag, new Date(`${tag}T07:00:00Z`));
    expect(gesendet).toHaveLength(1);
    expect(gesendet[0]!.subject).toContain("monatlich");
    for (const teil of [gesendet[0]!.text, gesendet[0]!.html]) {
      expect(teil).toContain("/umsatzsteuer/2027-01#ust-fristen");
      expect(teil).toMatch(/Sondervorauszahlung.*10\.02\.2027/);
      expect(teil).toContain("10.03.2027");
      expect(teil).toMatch(/9\.000,01\s€/);
    }
  });
});
