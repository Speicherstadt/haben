import type { ElsterClient } from "@haben/elster";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { EricGeprueftClient } from "../../test-eric.ts";
import { beimSendenBeendet } from "../elster/test-abbruch.ts";
import { klaeren } from "../finanzamt/test-klaeren.ts";

/*
 * Dauerfristverlängerung mit Beginn im Lauf des Jahres (#2788). Der Antrag gilt ab der Voranmeldung, deren gesetzlicher Termin
 * am Tag der Übermittlung noch nicht verstrichen ist (§ 48 Abs. 1 Satz 1 UStDV); die Sondervorauszahlung ist im ersten Jahr mit
 * dem Antrag anzumelden und zu zahlen (Satz 4 und 5). Beispiel des Issues: monatlich, Antrag am 02.07.2026, Beginn Juni 2026.
 */
describe.skipIf(!testDatabaseUrl)("Dauerfristverlängerung ab einem Zeitraum im Jahr (Postgres, #2788)", () => {
  let dauerfrist: typeof import("./dauerfrist.ts");
  let vat: typeof import("./vat.ts");
  let vermerk: typeof import("./vermerk.ts");
  let zahlung: typeof import("./zahlung.ts");
  let zahllast: typeof import("./zahllast.ts");
  let zeitraum: typeof import("./zeitraum.ts");
  let suche: typeof import("./search.ts");
  let fristen: typeof import("../finanzamt/fristen.ts");
  let liquiditaet: typeof import("../liquiditaet/index.ts");
  let vorpruefung: typeof import("../auswertungen/vorpruefung.ts");
  let crypto: typeof import("../../crypto.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const ANTRAGSTAG = "2026-07-02";

  beforeAll(async () => {
    sql = await setupTestDb();
    dauerfrist = await import("./dauerfrist.ts");
    vat = await import("./vat.ts");
    vermerk = await import("./vermerk.ts");
    zahlung = await import("./zahlung.ts");
    zahllast = await import("./zahllast.ts");
    zeitraum = await import("./zeitraum.ts");
    suche = await import("./search.ts");
    fristen = await import("../finanzamt/fristen.ts");
    liquiditaet = await import("../liquiditaet/index.ts");
    vorpruefung = await import("../auswertungen/vorpruefung.ts");
    crypto = await import("../../crypto.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  /** Firma mit Buchungen seit 2024: Die Voranmeldungen vor dem Antrag gab es schon */
  async function firma(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll", foundedOn: string | null = null) {
    await leeren(sql)`truncate vat_extension_submissions, vat_extensions, vat_frequencies, vat_return_filings, vat_return_submissions, vat_returns,
      elster_jobs, elster_certificates, annual_submissions, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries,
      company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, steuernummer, bundesland, versteuerung, kontenrahmen, founded_on)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', '198/113/10010', 'BY', ${versteuerung}, ${kontenrahmen}, ${foundedOn})`;
    await sql`insert into elster_certificates (filename, ciphertext) values ('test.pfx', ${crypto.encrypt(Buffer.from("pfx"))})`;
    const [bank, einlage] = kontenrahmen === "SKR03" ? ["1200", "1890"] : ["1800", "2180"];
    await buchen("2024-01-02", kontenrahmen, [bank!, einlage!], 100);
  }

  /** Soll an Haben, festgeschrieben */
  async function buchen(date: string, kontenrahmen: "SKR03" | "SKR04", [soll, haben]: [string, string], betrag: number) {
    await sql.begin(async (tx) => {
      const [e] = await tx`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
        values (${date}, 'Test', 'manuell', gen_random_uuid(), ${kontenrahmen}) returning id`;
      await tx`insert into journal_lines (entry_id, account, debit, credit) values (${e!.id}, ${soll}, ${betrag}, 0), (${e!.id}, ${haben}, 0, ${betrag})`;
      await tx`update journal_entries set locked_at = now() where id = ${e!.id}`;
    });
  }

  /** Wie ERiC: kein simulierter Client, damit die Echtübermittlung durchgeht */
  const eric = (): ElsterClient => {
    const fake = new EricGeprueftClient();
    return { validate: (xml) => fake.validate(xml), send: (...args) => fake.send(...args), fetchPostfach: (...args) => fake.fetchPostfach(...args) };
  };
  const antrag = (
    tag: string,
    sondervorauszahlung: number | null,
    angaben: { year?: number; berichtigt?: boolean; kind?: "send" | "validate"; gezeigterBeginn?: number } = {},
  ) =>
    dauerfrist.submitDauerfrist(
      actor,
      eric(),
      { kind: "send", year: 2026, berichtigt: false, pin: "1234", herstellerId: "12345", ...angaben, sondervorauszahlung },
      tag,
    );
  const vonHand = (fromMonth: number | null, sondervorauszahlung: number | null, year = 2026) =>
    dauerfrist.saveDauerfrist(actor, { year, active: true, sondervorauszahlung, fromMonth });
  const beenden = (year = 2026) => dauerfrist.saveDauerfrist(actor, { year, active: false, sondervorauszahlung: null, fromMonth: null });
  const eintrag = async (year = 2026) => (await dauerfrist.loadDauerfrist()).find((s) => s.year === year);
  const uebersicht = async (year: number, tag: string) =>
    dauerfrist.dauerfristOverview(year, await zeitraum.loadFrequencies(), { bundesland: "BY", foundedOn: null }, tag);
  /** Sondervorauszahlungen in der Liquiditätsvorschau */
  const vorschau = async (tag: string, dauer: "4w" | "6m" = "6m") =>
    (await liquiditaet.liquiditaetsvorschau(tag, dauer)).vorschau.zeitraeume
      .flatMap((z) => z.posten)
      .filter((p) => p.quelle.art === "sondervorauszahlung")
      .map((p) => [p.text, p.datum, p.betrag, p.sicherheit]);
  const frist = async (id: string, tag: string) => (await fristen.listFristen(tag)).find((f) => f.id === id);
  /** Voranmeldung mit 190 € Zahllast, außerhalb von Haben abgegeben und vermerkt */
  const abgegeben = async (month: number, filedOn: string) => {
    const draft = await vat.saveDraft(actor, { year: 2026, month }, { mode: "manuell", kz81: 100_000, kz86: 0, kz66: 0, reason: "Werte laut Steuerberatung" });
    const file = { bytes: new TextEncoder().encode("%PDF-1.4\n% Protokoll\n%%EOF\n"), filename: "protokoll.pdf" };
    await vermerk.vermerkeAbgabe(actor, draft.id, { filedOn, transferTicket: `etTEST2026${month}`, kz83: 19_000, file, paidInPreviousBooks: false }, filedOn);
    return draft.id;
  };

  for (const [kontenrahmen, versteuerung] of [
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const) {
    describe(`${kontenrahmen}, ${versteuerung === "ist" ? "Ist" : "Soll"}`, () => {
      it("Antrag am 02.07.2026: gilt ab Juni, Sondervorauszahlung bis 10.07., Mai ohne und Juni mit Verlängerung", async () => {
        await firma(kontenrahmen, versteuerung);
        // Schon vor dem Senden nennt die Karte den Beginn und den Termin
        expect(await uebersicht(2026, ANTRAGSTAG)).toMatchObject({
          active: false,
          beginn: { year: 2026, month: 6 },
          termin: { zeitraum: { year: 2026, month: 6 }, datum: "2026-07-10" },
        });
        const gesendet = await antrag(ANTRAGSTAG, 240_000);
        expect(gesendet.ok, gesendet.message).toBe(true);
        expect(await eintrag()).toEqual({ year: 2026, active: true, sondervorauszahlung: 240_000, fromMonth: 6 });
        expect((await uebersicht(2026, "2026-09-15")).termin?.datum).toBe("2026-07-10");

        expect(await dauerfrist.dauerfristFor({ year: 2026, month: 5 })).toBe(false);
        expect(await dauerfrist.dauerfristFor({ year: 2026, month: 6 })).toBe(true);
        expect(await frist("svz-2026", ANTRAGSTAG)).toMatchObject({ datum: "2026-07-10", link: "/umsatzsteuer/2026-06" });
        expect(await frist("ustva-2026-05", ANTRAGSTAG)).toMatchObject({ datum: "2026-06-10" });
        expect(await frist("ustva-2026-06", ANTRAGSTAG)).toMatchObject({ datum: "2026-08-10" });
        // Kz 39 bleibt in der letzten Voranmeldung des Jahres
        expect(await dauerfrist.kz39For({ year: 2026, month: 12 })).toBe(240_000);
        expect(await dauerfrist.kz39For({ year: 2026, month: 6 })).toBe(0);
      }, 60_000);

      it("Fälligkeit beim offenen Posten, in der Übersicht, der Suche und der Monatsprüfung", async () => {
        await firma(kontenrahmen, versteuerung);
        await vonHand(6, 240_000);
        const mai = await abgegeben(5, "2026-06-08");
        const juni = await abgegeben(6, "2026-08-05");
        const faellig = new Map((await zahlung.ustvaPosten()).posten.map((p) => [p.vatReturnId, p.faellig]));
        expect([faellig.get(mai), faellig.get(juni)]).toEqual(["2026-06-10", "2026-08-10"]);
        const treffer = new Map((await suche.searchUmsatzsteuer("2026", ["vatReturns"], 20)).vatReturns?.hits.map((h) => [h.month, h.dueDate]));
        expect([treffer.get(5), treffer.get(6)]).toEqual(["2026-06-10", "2026-08-10"]);
        const pruefung = async (month: number) => (await vorpruefung.monatsVorpruefung({ year: 2026, month }, "2026-08-15")).voranmeldung?.faellig;
        expect([await pruefung(5), await pruefung(6)]).toEqual(["2026-06-10", "2026-08-10"]);
        const offen = (await zahllast.ladeZahllast("2026-09-15")).fruehere;
        expect(offen.find((p) => p.year === 2026 && p.month === 4)?.faellig).toBe("2026-05-11");
        expect(offen.find((p) => p.year === 2026 && p.month === 7)?.faellig).toBe("2026-09-10");
      }, 60_000);

      it("Liquiditätsvorschau: Sondervorauszahlung am 10.07.2026, im Folgejahr am 10.02.2027", async () => {
        await firma(kontenrahmen, versteuerung);
        await vonHand(6, 240_000);
        expect(await vorschau(ANTRAGSTAG, "4w")).toEqual([["Sondervorauszahlung 2026", "2026-07-10", 240_000, "fest"]]);
        expect(await vorschau("2026-11-20")).toEqual([["Sondervorauszahlung 2027", "2027-02-10", 240_000, "geschaetzt"]]);
      }, 60_000);

      // § 48 Abs. 1 Satz 1, 4 und 5 UStDV: Die Voranmeldung für Dezember ist ohne Verlängerung am 11.01.2027 fällig (der 10. ist ein Sonntag)
      describe("Antrag am 05.01.2027 für 2026: Beginn Dezember, Sondervorauszahlung erst im Folgejahr fällig", () => {
        const zahlen = (date: string, betrag: number) => buchen(date, kontenrahmen, kontenrahmen === "SKR03" ? ["1781", "1200"] : ["3830", "1800"], betrag);
        const SVZ_2026 = ["Sondervorauszahlung 2026", "2027-01-11", 240_000, "fest"];
        const SVZ_2027 = ["Sondervorauszahlung 2027", "2027-02-10", 240_000, "geschaetzt"];

        it("Karte, Fristen und Liquiditätsvorschau nennen den 11.01.2027", async () => {
          await firma(kontenrahmen, versteuerung);
          await antrag("2027-01-05", 240_000);
          expect(await eintrag()).toMatchObject({ fromMonth: 12 });
          expect((await uebersicht(2026, "2027-01-05")).termin?.datum).toBe("2027-01-11");
          expect(await frist("svz-2026", "2027-01-05")).toMatchObject({ datum: "2027-01-11" });
          expect(await vorschau("2027-01-05")).toEqual([SVZ_2026, SVZ_2027]);
        }, 60_000);

        it("die Zahlung im Januar oder schon im Dezember gilt für 2026, erst die nächste für 2027", async () => {
          for (const tag of ["2027-01-08", "2026-12-29"]) {
            await firma(kontenrahmen, versteuerung);
            await vonHand(12, 240_000);
            await zahlen(tag, 240_000);
            expect(await vorschau("2027-01-09")).toEqual([SVZ_2027]);
            await zahlen("2027-01-20", 240_000);
            expect(await vorschau("2027-01-21")).toEqual([]);
          }
        }, 60_000);

        it("nach der Zahlung im Januar lässt sich 2026 nicht mehr beenden, 2027 schon", async () => {
          await firma(kontenrahmen, versteuerung);
          await vonHand(12, 240_000);
          await vonHand(null, 240_000, 2027);
          await zahlen("2027-01-08", 240_000);
          await expect(beenden(2026)).rejects.toThrow("Für 2026 ist eine Sondervorauszahlung angemeldet");
          expect(await dauerfrist.kz39For({ year: 2026, month: 12 })).toBe(240_000);
          await beenden(2027);
          expect(await eintrag(2027)).toMatchObject({ active: false });
        }, 60_000);
      });
    });
  }

  it("2027 ohne eigenen Eintrag: ganzes Jahr verlängert, Sondervorauszahlung bis 10.02.2027", async () => {
    await firma("SKR03", "ist");
    await antrag(ANTRAGSTAG, 240_000);
    expect(await dauerfrist.dauerfristFor({ year: 2027, month: 1 })).toBe(true);
    expect((await uebersicht(2027, "2027-01-05")).termin?.datum).toBe("2027-02-10");
    expect(await frist("svz-2027", "2027-01-05")).toMatchObject({ datum: "2027-02-10", status: "offen" });
    // Verspätet angemeldet: Die Verlängerung bestand schon, der Tag der Anmeldung ist kein neuer Beginn
    await antrag("2027-04-20", 260_000, { year: 2027 });
    expect(await eintrag(2027)).toEqual({ year: 2027, active: true, sondervorauszahlung: 260_000, fromMonth: null });
  }, 60_000);

  it("berichtigte Anmeldung im November: Der Beginn bleibt Juni", async () => {
    await firma("SKR04", "soll");
    await antrag(ANTRAGSTAG, 240_000);
    await antrag("2026-11-03", 250_000, { berichtigt: true });
    expect(await eintrag()).toEqual({ year: 2026, active: true, sondervorauszahlung: 250_000, fromMonth: 6 });
  }, 60_000);

  it("ohne Antwort gesendet und erst im Herbst geklärt: Es zählt der Tag des Sendens", async () => {
    await firma("SKR03", "soll");
    const angaben = { kind: "send" as const, year: 2026, sondervorauszahlung: 240_000, berichtigt: false, pin: "1234", herstellerId: "12345" };
    const { id } = await beimSendenBeendet(sql, (client) => dauerfrist.submitDauerfrist(actor, client, angaben, ANTRAGSTAG));
    // Die Abfrage des Stands erkennt den verwaisten Auftrag als unklar
    expect(await (await import("../elster/index.ts")).auftragStand(id)).toMatchObject({ status: "unklar" });
    expect(await dauerfrist.loadDauerfrist()).toEqual([]);
    await klaeren(id, "angekommen");
    expect(await eintrag()).toEqual({ year: 2026, active: true, sondervorauszahlung: 240_000, fromMonth: 6 });
  }, 60_000);

  it("ein Auftrag aus einer Version ohne Beginn wird als ganzes Jahr eingetragen, wie bisher", async () => {
    await firma("SKR04", "ist");
    const { withActor } = await import("../../db/actor.ts");
    const result = { ok: true, code: 0, message: "ok", responseXml: "<x/>", serverResponseXml: "<x/>" };
    const daten = { year: 2026, sondervorauszahlung: 240_000, berichtigt: false };
    await withActor(actor, (tx) => dauerfrist.dauerfristAbgabe.protokollieren(tx, { vorgang: "send", result, xml: "<x/>", daten, am: new Date() }));
    expect(await eintrag()).toMatchObject({ active: true, sondervorauszahlung: 240_000, fromMonth: null });
  }, 60_000);

  it("Antrag bis zum 10. Februar oder im Zeitraum der Gründung: ganzes Jahr, ohne Beginn", async () => {
    await firma("SKR03", "soll");
    await antrag("2026-02-10", 240_000);
    expect(await eintrag()).toMatchObject({ fromMonth: null });
    await firma("SKR03", "soll", "2026-06-15");
    await antrag(ANTRAGSTAG, 240_000);
    expect(await eintrag()).toMatchObject({ fromMonth: null });
    expect(await dauerfrist.dauerfristFor({ year: 2026, month: 6 })).toBe(true);
  }, 60_000);

  it("vierteljährlich ab dem 3. Quartal: 1. und 2. Quartal ohne Verlängerung, keine Sondervorauszahlung", async () => {
    await firma("SKR04", "ist");
    await zeitraum.saveFrequency(actor, { year: 2026, fromMonth: 1, frequency: "vierteljaehrlich" });
    await antrag("2026-08-20", null);
    expect(await eintrag()).toEqual({ year: 2026, active: true, sondervorauszahlung: null, fromMonth: 7 });
    const termine = await Promise.all([1, 2, 3].map(async (q) => (await frist(`ustva-2026-Q${q}`, "2026-08-20"))?.datum));
    expect(termine).toEqual(["2026-04-10", "2026-07-10", "2026-11-10"]);
    expect(await frist("svz-2026", "2026-08-20")).toBeUndefined();
    expect((await uebersicht(2026, "2026-08-20")).termin).toBeNull();
  }, 60_000);

  it("monatlich, ab Juli vierteljährlich, Antrag im August: ohne Sondervorauszahlung", async () => {
    await firma("SKR03", "ist");
    await zeitraum.saveFrequency(actor, { year: 2026, fromMonth: 1, frequency: "monatlich" });
    await zeitraum.saveFrequency(actor, { year: 2026, fromMonth: 7, frequency: "vierteljaehrlich" });
    await expect(antrag("2026-08-20", 240_000, { kind: "validate" })).rejects.toThrow("Bei vierteljährlicher Abgabe gibt es keine Sondervorauszahlung");
    await antrag("2026-08-20", null);
    expect(await eintrag()).toMatchObject({ sondervorauszahlung: null, fromMonth: 7 });
  }, 60_000);

  // § 18 Abs. 1 Satz 1 mit § 19 Abs. 1 UStG: Für Juni gibt es keine Voranmeldung, die erste ist die für Juli
  it("Kleinunternehmer bis Juni, Antrag am 03.07.: gilt ab Juli, Sondervorauszahlung bis 10.08.", async () => {
    await firma("SKR04", "soll");
    await leeren(sql)`truncate kleinunternehmer_changes`;
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`insert into kleinunternehmer_changes (id, effective_date, kleinunternehmer, explicit_date, source)
        values (1, '2025-03-01', true, false, 'setting'), (2, '2026-07-01', false, true, 'setting')`;
    });
    expect(await frist("ustva-2026-06", "2026-07-03")).toBeUndefined();
    expect(await uebersicht(2026, "2026-07-03")).toMatchObject({ beginn: { year: 2026, month: 7 }, termin: { datum: "2026-08-10" } });
    await antrag("2026-07-03", 240_000);
    expect(await eintrag()).toMatchObject({ fromMonth: 7 });
    expect(await frist("svz-2026", "2026-07-03")).toMatchObject({ datum: "2026-08-10" });
    await leeren(sql)`truncate kleinunternehmer_changes`;
  }, 60_000);

  // Wer das ganze Jahr Kleinunternehmer ist, gibt keine Voranmeldung ab: Der Antrag ist nicht „zu spät“, der Beginn folgt den Terminen
  it("das ganze Jahr Kleinunternehmer: Der Beginn richtet sich nach dem Tag, wie bei allen anderen", async () => {
    await firma("SKR03", "ist");
    await leeren(sql)`truncate kleinunternehmer_changes`;
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`insert into kleinunternehmer_changes (id, effective_date, kleinunternehmer, explicit_date, source) values (1, '2025-01-01', true, false, 'setting')`;
    });
    expect((await uebersicht(2026, ANTRAGSTAG)).beginn).toEqual({ year: 2026, month: 6 });
    await leeren(sql)`truncate kleinunternehmer_changes`;
  }, 60_000);

  // Die Rückfrage vor dem Senden nennt den Beginn vom Laden der Seite; über Nacht kann sein Termin verstreichen
  it("gilt der Antrag inzwischen ab einem anderen Zeitraum als angezeigt, geht er nicht raus", async () => {
    await firma("SKR03", "ist");
    for (const kind of ["validate", "send"] as const) {
      await expect(antrag("2026-07-11", 240_000, { kind, gezeigterBeginn: 6 })).rejects.toThrow(
        "Der Antrag gilt inzwischen ab der Voranmeldung für Juli 2026. Lade die Seite neu und prüfe die Angaben.",
      );
    }
    expect((await uebersicht(2026, "2026-07-11")).submissions).toEqual([]);
    expect(await dauerfrist.loadDauerfrist()).toEqual([]);
    expect((await antrag("2026-07-10", 240_000, { gezeigterBeginn: 6 })).ok).toBe(true);
    expect(await eintrag()).toMatchObject({ fromMonth: 6 });
  }, 60_000);

  it("nach dem letzten Termin des Jahres kein Antrag mehr, mit Weg für eine schon bestehende Verlängerung", async () => {
    await firma("SKR03", "ist");
    expect((await uebersicht(2026, "2027-01-12")).beginn).toBeNull();
    await expect(antrag("2027-01-12", 240_000)).rejects.toThrow(/Für 2026 ist es für den Antrag zu spät.*Außerhalb von Haben/);
    expect(await dauerfrist.loadDauerfrist()).toEqual([]);
  }, 60_000);

  describe("von Hand eingetragen", () => {
    it("der erste Zeitraum des Jahres wird ohne Beginn gespeichert, das Protokoll nennt den Beginn", async () => {
      await firma("SKR03", "ist");
      await vonHand(1, 240_000);
      expect(await eintrag()).toMatchObject({ fromMonth: null });
      await vonHand(6, 240_000);
      expect(await eintrag()).toMatchObject({ fromMonth: 6 });
      const [log] = await sql`select new_value from audit_log where table_name = 'vat_extensions' order by seq desc limit 1`;
      expect(log!.new_value).toMatchObject({ year: 2026, from_month: 6 });
    });

    it("nur ein Zeitraum, für den eine Voranmeldung abzugeben ist", async () => {
      await firma("SKR03", "ist");
      await zeitraum.saveFrequency(actor, { year: 2026, fromMonth: 1, frequency: "vierteljaehrlich" });
      await expect(vonHand(6, null)).rejects.toThrow("Im Juni 2026 beginnt kein Voranmeldungszeitraum");
      await vonHand(7, null);
      await expect(vonHand(7, 240_000)).rejects.toThrow("Bei vierteljährlicher Abgabe gibt es keine Sondervorauszahlung");
    });

    it("beendet: ohne Beginn", async () => {
      await firma("SKR03", "ist");
      await dauerfrist.saveDauerfrist(actor, { year: 2026, active: false, sondervorauszahlung: null, fromMonth: 6 });
      expect(await eintrag()).toEqual({ year: 2026, active: false, sondervorauszahlung: null, fromMonth: null });
    });

    it("eine angemeldete Sondervorauszahlung fällt nicht durch einen späteren Beginn weg", async () => {
      await firma("SKR03", "ist");
      await zeitraum.saveFrequency(actor, { year: 2026, fromMonth: 1, frequency: "monatlich" });
      await zeitraum.saveFrequency(actor, { year: 2026, fromMonth: 7, frequency: "vierteljaehrlich" });
      await antrag("2026-03-02", 240_000);
      await expect(vonHand(7, null)).rejects.toThrow("Für 2026 ist eine Sondervorauszahlung angemeldet");
      expect(await eintrag()).toMatchObject({ sondervorauszahlung: 240_000, fromMonth: 2 });
      // Innerhalb der monatlichen Zeiträume lässt sich der Beginn berichtigen
      await vonHand(3, 240_000);
      expect(await eintrag()).toMatchObject({ sondervorauszahlung: 240_000, fromMonth: 3 });
    });

    it("auch nicht, wenn das ganze Jahr danach auf vierteljährlich steht", async () => {
      await firma("SKR04", "soll");
      await antrag("2026-01-15", 240_000);
      await zeitraum.saveFrequency(actor, { year: 2026, fromMonth: 1, frequency: "vierteljaehrlich" });
      await expect(vonHand(null, null)).rejects.toThrow("Für 2026 ist eine Sondervorauszahlung angemeldet");
      expect(await dauerfrist.kz39For({ year: 2026, month: 44 })).toBe(240_000);
    }, 60_000);
  });
});
