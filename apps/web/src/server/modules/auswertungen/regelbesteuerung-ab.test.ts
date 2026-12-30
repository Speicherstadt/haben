import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "./test-umsatz-stand.ts";

/*
 * Regelbesteuerung ab (#2772). Die Fälle aus dem Issue mit Tagen relativ zum laufenden Jahr: Die Zeitpunkte im Protokoll
 * setzt die Datenbank, die Hash-Kette lässt sie nicht zurückdatieren. „Spät umgestellt“ heißt hier: heute umgestellt,
 * Regelbesteuerung ab dem 1. Januar.
 */
describe.skipIf(!testDatabaseUrl)("Regelbesteuerung ab einem angegebenen Tag (Postgres)", () => {
  let sql: postgres.Sql;
  let company: typeof import("../stammdaten/company.ts");
  let verlauf: typeof import("../stammdaten/kleinunternehmer-verlauf.ts");
  let guard: typeof import("./settings-guard.ts");
  let einrichtung: typeof import("./einrichtung.ts");
  let reports: typeof import("./reports.ts");
  let fristen: typeof import("../finanzamt/fristen.ts");
  let zeitraum: typeof import("../umsatzsteuer/zeitraum.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
  const year = Number(today.slice(0, 4));
  const januar = `${year}-01-01`;
  const actor = "test:regelbesteuerung-ab";
  const ERLOESE_0 = { SKR03: "8200", SKR04: "4200" } as const;
  const BANK = { SKR03: "1200", SKR04: "1800" } as const;

  beforeAll(async () => {
    sql = await setupTestDb();
    company = await import("../stammdaten/company.ts");
    verlauf = await import("../stammdaten/kleinunternehmer-verlauf.ts");
    guard = await import("./settings-guard.ts");
    einrichtung = await import("./einrichtung.ts");
    reports = await import("./reports.ts");
    fristen = await import("../finanzamt/fristen.ts");
    zeitraum = await import("../umsatzsteuer/zeitraum.ts");
    invoices = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate journal_lines, journal_entries, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts,
      vat_return_submissions, vat_returns, annual_submissions, vat_frequencies, einrichtung, company, seals, audit_log, audit_chain cascade`;
  });

  /** Firmendaten als Kleinunternehmer gespeichert; vor dem ersten Eintrag gilt dieser Stand */
  async function alsKleinunternehmer(kontenrahmen: "SKR03" | "SKR04" = "SKR03", versteuerung: "ist" | "soll" = "ist") {
    const initial = await company.loadCompany();
    const input = company.companySchema.parse({ ...initial, name: "Musterbetrieb Test", kleinunternehmer: true, kontenrahmen, versteuerung });
    await guard.saveCompany(actor, input, today);
    return input;
  }

  async function buchen(date: string, kontenrahmen: "SKR03" | "SKR04", betrag = 10_000) {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${actor}, true)`;
      const [entry] = await tx`insert into journal_entries (date, description, source_type, source_id, kontenrahmen)
        values (${date}, 'Erlös Test', 'manuell', gen_random_uuid(), ${kontenrahmen}) returning id`;
      await tx`insert into journal_lines (entry_id, account, debit, credit) values
        (${entry!.id}, ${BANK[kontenrahmen]}, ${betrag}, 0), (${entry!.id}, ${ERLOESE_0[kontenrahmen]}, 0, ${betrag})`;
      await tx`update journal_entries set locked_at = now() where id = ${entry!.id}`;
    });
  }

  const zeile = (e: Awaited<ReturnType<typeof reports.euerForYear>>, key: string) => e.einnahmen.find((z) => z.key === key)?.amount ?? 0;

  it.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const)("spät umgestellt mit „ab 1. Januar“: Voranmeldung, Fristen und EÜR ab Januar regelbesteuert (%s, %s)", async (kontenrahmen, versteuerung) => {
    const input = await alsKleinunternehmer(kontenrahmen, versteuerung);
    await guard.saveCompany(actor, { ...input, kleinunternehmer: false, regelbesteuerungAb: januar }, today);
    await buchen(januar, kontenrahmen);

    expect(await verlauf.kleinunternehmerForMonth(year - 1, 12)).toBe(true);
    expect(await verlauf.kleinunternehmerForMonth(year, 1)).toBe(false);
    // Abgefragt am 1. März: Im Januar ist der erste Zeitraum noch nicht zu Ende
    const maerz = `${year}-03-01`;
    expect(await zeitraum.aeltesterOffenerZeitraum(maerz)).toMatchObject({ year, month: 1 });
    expect((await fristen.listFristen(maerz)).map((f) => f.id)).toContain(`ustva-${year}-01`);
    const euer = await reports.euerForYear(year);
    expect(zeile(euer, "einnahmenSteuerfrei")).toBe(10_000);
    expect(zeile(euer, "einnahmenKleinunternehmer")).toBe(0);
  });

  it.each([
    ["SKR04", "ist"],
    ["SKR03", "soll"],
  ] as const)("ohne Tag bleibt der Zeitpunkt der Umstellung maßgeblich, wie bisher (%s, %s)", async (kontenrahmen, versteuerung) => {
    const input = await alsKleinunternehmer(kontenrahmen, versteuerung);
    await guard.saveCompany(actor, { ...input, kleinunternehmer: false }, today);
    expect(await sql`select regelbesteuerung_ab from company`).toEqual([{ regelbesteuerung_ab: null }]);
    expect(await verlauf.kleinunternehmerHistory().then((am) => am(today))).toBe(false);
    if (today.slice(5, 7) !== "01") {
      await buchen(januar, kontenrahmen);
      expect(await verlauf.kleinunternehmerForMonth(year, 1)).toBe(true);
      expect(zeile(await reports.euerForYear(year), "einnahmenKleinunternehmer")).toBe(10_000);
    }
  });

  it("erst nach dem Wechsel eingerichtet: Dezember Kleinunternehmer, Januar nicht; leer heißt nie", async () => {
    const antworten = {
      selbstaendig: "freiberufler" as const,
      kleinunternehmer: false,
      regelbesteuerungAb: januar,
      versteuerung: "ist" as const,
      voranmeldung: "monatlich" as const,
      ohneVorsteuerabzug: false,
      kontenrahmen: null,
      bereiche: {},
    };
    await einrichtung.einrichtungSpeichern(actor, antworten, today);
    expect(await verlauf.kleinunternehmerForMonth(year - 1, 12)).toBe(true);
    expect(await verlauf.kleinunternehmerForMonth(year, 1)).toBe(false);
    expect((await einrichtung.einrichtungStand(today)).stand.regelbesteuerungAb).toBe(januar);

    await leeren(sql)`truncate einrichtung, company, audit_log, audit_chain cascade`;
    await einrichtung.einrichtungSpeichern(actor, { ...antworten, regelbesteuerungAb: null }, today);
    expect(await verlauf.kleinunternehmerForMonth(year - 1, 12)).toBe(false);
  });

  it("eine Buchung ab dem Tag sperrt ihn, die Meldung nennt den frühesten möglichen", async () => {
    const input = await alsKleinunternehmer();
    await buchen(januar, "SKR03");
    const naechster = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(Date.UTC(year, 0, 2)));
    // Gespeichert am 1. März: Am 1. Januar läge der nächste mögliche Tag noch in der Zukunft
    await expect(guard.saveCompany(actor, { ...input, kleinunternehmer: false, regelbesteuerungAb: januar }, `${year}-03-01`)).rejects.toThrow(
      `Frühestens möglich ist der ${naechster}`,
    );
    expect((await company.loadCompany()).kleinunternehmer).toBe(true);
  });

  it("eine festgeschriebene Rechnung mit Leistung ab dem Tag sperrt ihn, auch mit Rechnungsdatum davor", async () => {
    const input = await alsKleinunternehmer("SKR03", "ist");
    const contact = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Nordwerk Test GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "rechnung@example.test",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    await sql`update company set strasse = 'Musterweg 1', plz = '93047', ort = 'Regensburg', email = 'info@example.test',
      steuernummer = '198/113/10010', iban = 'DE89370400440532013000' where id = 1`;
    const draft = await invoices.createDraft(actor, {
      contactId: contact.id,
      issueDate: `${year - 1}-12-20`,
      serviceFrom: januar,
      serviceTo: januar,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      taxTreatment: "kleinunternehmer",
      lines: [{ description: "Leistung", quantity: 1000, unit: "Psch." as const, unitPrice: 10_000, taxRate: 0 }],
    });
    await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
    // Gebucht ist nur im Dezember: Es sperrt die Leistung im Januar, nicht die Buchung
    expect(await sql`select count(*)::int as n from journal_entries where date >= ${januar}`).toEqual([{ n: 0 }]);
    await expect(guard.saveCompany(actor, { ...(await refreshed(input)), kleinunternehmer: false, regelbesteuerungAb: januar }, today)).rejects.toThrow(
      "eine festgeschriebene Rechnung",
    );
  });

  it("eine gesendete Voranmeldung und ein Tag in der Zukunft sperren ihn", async () => {
    const input = await alsKleinunternehmer();
    const morgen = new Date(Date.UTC(year, Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)) + 1)).toISOString().slice(0, 10);
    await expect(guard.saveCompany(actor, { ...input, kleinunternehmer: false, regelbesteuerungAb: morgen }, today)).rejects.toThrow("liegt in der Zukunft");
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${actor}, true)`;
      await tx`insert into vat_returns (year, month, status) values (${year}, 1, 'sent')`;
    });
    await expect(guard.saveCompany(actor, { ...input, kleinunternehmer: false, regelbesteuerungAb: januar }, today)).rejects.toThrow(
      "eine gesendete Voranmeldung",
    );
  });

  it("vorher Kleinunternehmer bei bisher immer Regelbesteuerung mit Buchungen davor: abgelehnt", async () => {
    const initial = await company.loadCompany();
    const regel = company.companySchema.parse({ ...initial, name: "Musterbetrieb Test", kleinunternehmer: false });
    await guard.saveCompany(actor, regel, today);
    await buchen(`${year - 1}-06-30`, "SKR03");
    await expect(guard.saveCompany(actor, { ...regel, regelbesteuerungAb: januar }, today)).rejects.toThrow(
      "Als Kleinunternehmer lässt sich diese Zeit nicht mehr eintragen",
    );
  });

  it("verschieben nach vorn geht, solange nichts festgehalten ist; ohne Angabe bleibt der Tag", async () => {
    const input = await alsKleinunternehmer();
    const februar = today >= `${year}-02-01` ? `${year}-02-01` : januar;
    await guard.saveCompany(actor, { ...input, kleinunternehmer: false, regelbesteuerungAb: februar }, today);
    await guard.saveCompany(actor, { ...input, kleinunternehmer: false, regelbesteuerungAb: januar }, today);
    expect(await verlauf.kleinunternehmerForMonth(year, 1)).toBe(false);
    await guard.saveCompany(actor, { ...input, kleinunternehmer: false, regelbesteuerungAb: null }, today);
    expect(await sql`select regelbesteuerung_ab::text as ab from company`).toEqual([{ ab: januar }]);
    expect(await sql`select * from haben_integrity_problems(100)`).toEqual([]);
  });

  it("die Datenbank sperrt auch an Haben vorbei: Buchung ab dem Tag, Tag in der Zukunft, Tag als Kleinunternehmer", async () => {
    await alsKleinunternehmer();
    await buchen(januar, "SKR03");
    await expect(ohneApp(`kleinunternehmer = false, regelbesteuerung_ab = '${januar}'`)).rejects.toThrow("schon gebucht");
    await expect(ohneApp(`kleinunternehmer = false, regelbesteuerung_ab = '${year + 1}-01-01'`)).rejects.toThrow("in der Zukunft");
    await expect(ohneApp(`regelbesteuerung_ab = '${januar}'`)).rejects.toThrow("company_regelbesteuerung_ab");
  });

  it("die Datenbank sperrt an Haben vorbei auch die Zeit vor dem Tag, deren Stand sich ändert", async () => {
    // Bisher immer Regelbesteuerung, gebucht im Vorjahr: Ein Tag machte die Zeit davor zum Kleinunternehmer
    const initial = await company.loadCompany();
    const regel = company.companySchema.parse({ ...initial, name: "Musterbetrieb Test", kleinunternehmer: false });
    await guard.saveCompany(actor, regel, today);
    await buchen(`${year - 1}-06-30`, "SKR03");
    await expect(ohneApp(`regelbesteuerung_ab = '${januar}'`)).rejects.toThrow("schon gebucht");
    expect(await verlauf.kleinunternehmerForMonth(year - 1, 6)).toBe(false);
  });

  it("die Datenbank lässt an Haben vorbei durch, was die App erlaubt: Kleinunternehmer mit Buchungen davor, Tag verschoben", async () => {
    await alsKleinunternehmer();
    await buchen(`${year - 1}-06-30`, "SKR03");
    await ohneApp(`kleinunternehmer = false, regelbesteuerung_ab = '${januar}'`);
    // Nach vorn verschieben ändert nur Tage ab dem Tag; die Buchung im Vorjahr bleibt Kleinunternehmer
    if (today >= `${year}-01-02`) await ohneApp(`regelbesteuerung_ab = '${year}-01-02'`);
    await ohneApp(`regelbesteuerung_ab = '${year - 1}-12-01'`);
    expect(await verlauf.kleinunternehmerForMonth(year - 1, 6)).toBe(true);
  });

  it.skipIf(today === januar)("ein Tag vor dem letzten Einschalten wird abgelehnt, in der App und in der Datenbank", async () => {
    const initial = await company.loadCompany();
    const regel = company.companySchema.parse({ ...initial, name: "Musterbetrieb Test", kleinunternehmer: false });
    await guard.saveCompany(actor, regel, today);
    // Heute eingeschaltet (im Jahr ist nichts gebucht), dann gleich wieder aus mit einem Tag davor
    await guard.saveCompany(actor, { ...regel, kleinunternehmer: true }, today);
    const ku = company.companySchema.parse({ ...(await company.loadCompany()), kleinunternehmer: true });
    await expect(guard.saveCompany(actor, { ...ku, kleinunternehmer: false, regelbesteuerungAb: januar }, today)).rejects.toThrow(
      `nach dem letzten Wechsel zum Kleinunternehmer am ${today.slice(8, 10)}.${today.slice(5, 7)}.${year}. Ohne Angabe gilt die Regelbesteuerung ab heute.`,
    );
    await expect(
      sql.begin(async (tx) => {
        await tx`select set_config('haben.actor', ${actor}, true)`;
        await tx`update company set kleinunternehmer = false, regelbesteuerung_ab = ${januar} where id = 1`;
      }),
    ).rejects.toThrow("nach dem letzten Wechsel zum Kleinunternehmer");
    // Am Tag des Einschaltens selbst ebenso; ohne Angabe geht es
    await expect(guard.saveCompany(actor, { ...ku, kleinunternehmer: false, regelbesteuerungAb: today }, today)).rejects.toThrow("nach dem letzten Wechsel");
    await guard.saveCompany(actor, { ...ku, kleinunternehmer: false, regelbesteuerungAb: null }, today);
  });

  it.skipIf(today === januar)("unbestätigte Vorgaben vor dem Einschalten zählen auch in der Datenbank nicht als Regelbesteuerung", async () => {
    // Wie eine Einrichtung mit „Weiß ich nicht“ ohne gespeicherte Firmendaten, dann heute Kleinunternehmer
    await company.loadCompany();
    await ohneApp("name = 'Musterbetrieb Test'");
    await ohneApp("kleinunternehmer = true");
    expect(await verlauf.kleinunternehmerForMonth(year - 1, 12)).toBe(true);
    // An der App vorbei geht der 1. Januar wie in der App; die Transaktion rollt danach zurück
    await expect(
      sql.begin(async (tx) => {
        await tx`select set_config('haben.actor', ${actor}, true)`;
        await tx`update company set kleinunternehmer = false, regelbesteuerung_ab = ${januar} where id = 1`;
        throw new Error("zurückrollen");
      }),
    ).rejects.toThrow("zurückrollen");
    const ku = company.companySchema.parse({ ...(await company.loadCompany()), kleinunternehmer: true });
    await guard.saveCompany(actor, { ...ku, kleinunternehmer: false, regelbesteuerungAb: januar }, today);
    expect(await verlauf.kleinunternehmerForMonth(year - 1, 12)).toBe(true);
    expect(await verlauf.kleinunternehmerForMonth(year, 1)).toBe(false);
  });

  it("vor der Einrichtung Gebuchtes zählt auch in der Datenbank als Regelbesteuerung (Sicherheitsreview)", async () => {
    // Wie kleinunternehmerStand: Wer vor der Einrichtung bucht, hat die Vorgaben (Regelbesteuerung) benutzt
    await company.loadCompany();
    await buchen(`${year - 1}-06-15`, "SKR03");
    await alsKleinunternehmer();
    expect(await verlauf.kleinunternehmerForMonth(year - 1, 6)).toBe(false);
    await expect(ohneApp(`kleinunternehmer = false, regelbesteuerung_ab = '${year - 1}-12-01'`)).rejects.toThrow(
      "nach dem letzten Wechsel zum Kleinunternehmer",
    );
    expect(await verlauf.kleinunternehmerForMonth(year - 1, 6)).toBe(false);
  });

  it("Firmendaten löschen und mit Tag neu anlegen geht an der App vorbei nicht (Sicherheitsreview)", async () => {
    const initial = await company.loadCompany();
    await guard.saveCompany(actor, company.companySchema.parse({ ...initial, name: "Musterbetrieb Test", kleinunternehmer: false }), today);
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${actor}, true)`;
      await tx`insert into vat_returns (year, month, status, sent_at, locked_at) values (${year - 1}, 6, 'sent', now(), now())`;
    });
    await expect(
      sql.begin(async (tx) => {
        await tx`select set_config('haben.actor', ${actor}, true)`;
        await tx`create temp table firma on commit drop as select * from company`;
        await tx`update firma set regelbesteuerung_ab = ${`${year - 1}-12-01`}`;
        await tx`delete from company where id = 1`;
        await tx`insert into company select * from firma`;
      }),
    ).rejects.toThrow("Regelbesteuerung ab");
    expect(await verlauf.kleinunternehmerForMonth(year - 1, 6)).toBe(false);
  });

  it.each([
    ["nach vorn", `${year - 1}-06-01`, `${year - 1}-05-01`],
    ["nach hinten", `${year - 1}-05-01`, `${year - 1}-06-01`],
  ])("ein Tag aus der Einrichtung lässt sich %s verschieben, auch wenn davor als Kleinunternehmer gebucht ist (Review)", async (_, alt, neu) => {
    const initial = await company.loadCompany();
    const regel = company.companySchema.parse({ ...initial, name: "Musterbetrieb Test", kleinunternehmer: false });
    await guard.saveCompany(actor, regel, today);
    // „Bis zum Tag war ich Kleinunternehmer“, dann in dieser Zeit gebucht
    await guard.saveCompany(actor, { ...regel, regelbesteuerungAb: alt }, today);
    await buchen(`${year - 1}-02-10`, "SKR03");
    // Im Februar ändert sich nichts; App und Datenbank lassen die Berichtigung zu
    const jetzt = company.companySchema.parse(await company.loadCompany());
    await guard.saveCompany(actor, { ...jetzt, regelbesteuerungAb: neu }, today);
    expect(await verlauf.kleinunternehmerForMonth(year - 1, 2)).toBe(true);
    expect(await verlauf.kleinunternehmerForMonth(year - 1, 5)).toBe(neu === `${year - 1}-06-01`);
  });

  it.skipIf(today === januar)("neu angelegt ohne Tag und dann ein späterer Tag geht an der App vorbei nicht (Sicherheitsreview Runde 3)", async () => {
    const input = await alsKleinunternehmer();
    await guard.saveCompany(actor, { ...input, kleinunternehmer: false, regelbesteuerungAb: januar }, today);
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${actor}, true)`;
      await tx`insert into vat_returns (year, month, status, sent_at, locked_at) values (${year}, 1, 'sent', now(), now())`;
    });
    // Löschen und ohne Tag neu anlegen ändert den Verlauf nicht; der Wechsel bleibt der 1. Januar
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${actor}, true)`;
      await tx`create temp table firma on commit drop as select * from company`;
      await tx`update firma set regelbesteuerung_ab = null`;
      await tx`delete from company where id = 1`;
      await tx`insert into company select * from firma`;
    });
    expect(await verlauf.kleinunternehmerForMonth(year, 1)).toBe(false);
    await expect(ohneApp(`regelbesteuerung_ab = '${today}'`)).rejects.toThrow("Regelbesteuerung ab");
    expect(await verlauf.kleinunternehmerForMonth(year, 1)).toBe(false);
  });

  it.each(["-infinity", "infinity", `${year + 1}-01-01 BC`])(
    "nur ein Tag nach Christus: %s nimmt die Datenbank auch an Haben vorbei nicht an (Sicherheitsreview Runde 4)",
    async (tag) => {
      await alsKleinunternehmer();
      await expect(ohneApp(`kleinunternehmer = false, regelbesteuerung_ab = '${tag}'`)).rejects.toThrow("Regelbesteuerung ab");
      expect(await verlauf.kleinunternehmerForMonth(year, 1)).toBe(true);
    },
  );

  it("Einrichtung mit „Weiß ich nicht“ beim Kleinunternehmer macht das Vorjahr nicht zum Kleinunternehmer", async () => {
    await einrichtung.einrichtungSpeichern(
      actor,
      {
        selbstaendig: "freiberufler",
        kleinunternehmer: null,
        regelbesteuerungAb: januar,
        versteuerung: null,
        voranmeldung: null,
        ohneVorsteuerabzug: null,
        kontenrahmen: null,
        bereiche: {},
      },
      today,
    );
    expect(await sql`select regelbesteuerung_ab from company`).toEqual([{ regelbesteuerung_ab: null }]);
    expect(await verlauf.kleinunternehmerForMonth(year - 1, 12)).toBe(false);
  });

  it("ein Tag, der ohne bewusstes Speichern nachgetragen wird, zählt im Verlauf", async () => {
    const input = await alsKleinunternehmer();
    await guard.saveCompany(actor, { ...input, kleinunternehmer: false }, today);
    // Wie bei einer Übernahme ohne bestätigte Firmendaten: firmendaten_gespeichert_at bleibt
    await ohneApp(`regelbesteuerung_ab = '${januar}'`);
    expect(await verlauf.kleinunternehmerForMonth(year, 1)).toBe(false);
  });

  it.skipIf(today < `${year}-03-01`)("die Datenbank lehnt das Entfernen eines angegebenen Tags ab, auch an Haben vorbei", async () => {
    const input = await alsKleinunternehmer();
    await guard.saveCompany(actor, { ...input, kleinunternehmer: false, regelbesteuerungAb: januar }, today);
    await buchen(`${year}-02-01`, "SKR03");
    await expect(ohneApp(`regelbesteuerung_ab = '${year}-03-01'`)).rejects.toThrow("schon gebucht");
    // Ohne Tag zählte danach der Tag der Umstellung als Wechsel, und ein späterer Tag ginge über die Buchung hinweg
    await expect(ohneApp("regelbesteuerung_ab = null")).rejects.toThrow("lässt sich nicht entfernen");
    expect(await verlauf.kleinunternehmerForMonth(year, 2)).toBe(false);
  });

  const ohneApp = (set: string) =>
    sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${actor}, true)`;
      await tx.unsafe(`update company set ${set} where id = 1`);
    });

  async function refreshed(input: Awaited<ReturnType<typeof alsKleinunternehmer>>) {
    return company.companySchema.parse({ ...(await company.loadCompany()), kleinunternehmer: input.kleinunternehmer });
  }
});
