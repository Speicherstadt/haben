import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { testfirma, testkunde, testrechnung } from "../auswertungen/test-automatik.ts";
import { dkbCsv, paypalCsv } from "./test-auszuege.ts";

/*
 * Was für die Zuordnung ohne Klick am Bankkonto und beim Zahlungsdienstleister gleich gilt: Eine schon zurückgeholte
 * Zahlung bezahlt keine Rechnung, und von zwei Zahlungen zählt die erste, auch wenn sie auf einem anderen Konto liegt.
 */

/** Umsatz mit 595,00 €, dem Bruttobetrag von `testrechnung`; negativ als Rückbuchung */
interface Bewegung {
  tag: string;
  text: string;
  name?: string;
  betrag?: string;
  /** Nur am Bankkonto, ein Zahlungsdienstleister nennt keine; ohne Angabe die des Kunden */
  iban?: string;
}

const deutsch = (tag: string) => tag.slice(2).split("-").toReversed().join(".");

const KONTEN = {
  Bankkonto: (zeilen: Bewegung[]) =>
    dkbCsv(zeilen.map(({ tag, text, name = "Erika Beispiel", betrag = "595.00", iban }) => [deutsch(tag), name, text, betrag.replace(".", ","), iban])),
  Zahlungsdienstleister: (zeilen: Bewegung[]) =>
    paypalCsv(
      zeilen.map(({ tag, text, name, betrag = "595.00" }, i) => ({
        tag,
        betreff: text,
        brutto: betrag,
        kennung: `9XY12345AB67890${i}${tag.slice(8)}`,
        ...(name ? { name } : {}),
        ...(betrag.startsWith("-") ? { art: "Payment reversal" } : {}),
      })),
    ),
};

describe.skipIf(!testDatabaseUrl)("Zuordnung ohne Klick, an beiden Kontoarten gleich (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let auto: typeof import("./auto-zuordnung.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    auto = await import("./auto-zuordnung.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(...art: [kontenrahmen?: "SKR03" | "SKR04", versteuerung?: "ist" | "soll"]) {
    await leeren(sql)`truncate import_movements, import_batches, import_sources, bank_transactions, bank_imports, bank_accounts cascade`;
    await testfirma(sql, ...art);
    return testkunde();
  }

  async function konto(art: keyof typeof KONTEN, automatik = true) {
    if (art === "Bankkonto") {
      const [row] = await sql<{ id: string }[]>`
        insert into bank_accounts (name, iban, auto_allocation_enabled) values ('Geschäftskonto', 'DE12120300001234567890', ${automatik}) returning id`;
      return row!.id;
    }
    const { id, name } = await bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal" });
    if (automatik) await bank.updateAccount(actor, { id, name, autoAllocationEnabled: true });
    return id;
  }
  const ueberallEinschalten = () => sql`update bank_accounts set auto_allocation_enabled = true`;
  const umsatzAm = async (tag: string) => (await sql<{ id: string }[]>`select id from bank_transactions where booking_date = ${tag}`)[0]!.id;

  /** Die Zuordnungen mit dem Buchungstag ihres Umsatzes */
  const gebucht = async () =>
    (
      await sql<{ tag: string; invoice_id: string }[]>`
        select t.booking_date::text as tag, a.invoice_id from allocations a join bank_transactions t on t.id = a.transaction_id order by a.created_at`
    ).map((z) => [z.tag, z.invoice_id]);

  describe.each(["Bankkonto", "Zahlungsdienstleister"] as const)("%s", (art) => {
    it.each<[string, Omit<Bewegung, "tag">]>([
      ["mit der Rechnungsnummer", { text: "Rücklastschrift Rechnung NUMMER", name: "Musterbank", iban: "" }],
      ["mit dem Namen des Zahlers", { text: "Rückgabe mangels Deckung", name: "erika beispiel", iban: "" }],
    ])("eine Zahlung, die das Konto schon zurückgebucht hat, bezahlt die Rechnung nicht: %s", async (_fall, abgang) => {
      const r = await testrechnung(await firma());
      const kontoId = await konto(art);
      await bank.importStatement(
        actor,
        KONTEN[art]([
          { tag: "2026-10-06", text: `Rechnung ${r.number}` },
          { ...abgang, tag: "2026-10-07", text: abgang.text.replace("NUMMER", r.number!), betrag: "-595.00" },
        ]),
        kontoId,
      );
      expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [] });
      expect(await gebucht()).toEqual([]);
    });

    it("ein Abgang über denselben Betrag ohne Bezug hält die Zuordnung nicht auf", async () => {
      const r = await testrechnung(await firma());
      await bank.importStatement(
        actor,
        KONTEN[art]([
          { tag: "2026-10-06", text: `Rechnung ${r.number}` },
          { tag: "2026-10-07", text: "Rechnung 4711-2026", name: "Bruno Muster", betrag: "-595.00", iban: "DE75512108001245126199" },
        ]),
        await konto(art),
      );
      expect(await gebucht()).toEqual([["2026-10-06", r.id]]);
    });

    it("nach der Rückbuchung bezahlt die nächste Zahlung die Rechnung", async () => {
      const r = await testrechnung(await firma());
      const text = `Rechnung ${r.number}`;
      await bank.importStatement(
        actor,
        KONTEN[art]([
          { tag: "2026-10-05", text },
          { tag: "2026-10-06", text, betrag: "-595.00" },
          { tag: "2026-10-07", text },
        ]),
        await konto(art),
      );
      expect(await gebucht()).toEqual([["2026-10-07", r.id]]);
    });

    it("von zwei Zahlungen derselben Rechnung zählt die erste, die Umsatzsteuer bei Ist also in ihrem Monat", async () => {
      const r = await testrechnung(await firma("SKR03", "ist"));
      const text = `Rechnung ${r.number}`;
      await bank.importStatement(
        actor,
        KONTEN[art]([
          { tag: "2026-09-30", text },
          { tag: "2026-10-07", text },
        ]),
        await konto(art),
      );
      expect(await gebucht()).toEqual([["2026-09-30", r.id]]);
    });

    it("liegt die erste Zahlung in einem gemeldeten Monat, bezahlt auch die doppelte die Rechnung nicht", async () => {
      const r = await testrechnung(await firma());
      await sql`insert into vat_returns (year, month, status, kz81, kz86, kz66, kz83, sent_at) values (2026, 9, 'sent', 0, 0, 0, 0, now())`;
      const kontoId = await konto(art);
      const text = `Rechnung ${r.number}`;
      await bank.importStatement(
        actor,
        KONTEN[art]([
          { tag: "2026-09-30", text },
          { tag: "2026-10-07", text },
        ]),
        kontoId,
      );
      expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [expect.stringContaining("vom 30.09.2026 bleibt ein Vorschlag")] });
      expect(await gebucht()).toEqual([]);
    });
  });

  it("am Bankkonto bucht die Bestellnummer allein nicht", async () => {
    await testrechnung(await firma(), { bestellnummer: "4000123456" });
    const kontoId = await konto("Bankkonto");
    expect((await bank.importStatement(actor, KONTEN.Bankkonto([{ tag: "2026-10-06", text: "Bestellung 4000123456" }]), kontoId)).added).toBe(1);
    expect(await gebucht()).toEqual([]);
  });

  describe("Abgänge am Bankkonto", () => {
    const NORDWERK = "Nordwerk Software GmbH";
    const auszug = async (zeilen: Bewegung[], automatik = true) =>
      bank.importStatement(actor, KONTEN.Bankkonto(zeilen.map((zeile) => ({ name: NORDWERK, ...zeile }))), await konto("Bankkonto", automatik));

    it.each([
      ["nennt die Rechnung", "RUECKLASTSCHRIFT AM04 Rechnung NUMMER ENTGELT 3,00", ""],
      ["nennt nur den Zahler", "RUECKLASTSCHRIFT AM04 ENTGELT 3,00", undefined],
    ])("eine Rücklastschrift mit Entgelt in einer Summe %s: die Rechnung ist nicht bezahlt", async (_fall, text, iban) => {
      const r = await testrechnung(await firma());
      await auszug([
        { tag: "2026-10-06", text: `Rechnung ${r.number}` },
        { tag: "2026-10-07", text: text.replace("NUMMER", r.number!), betrag: "-598.00", name: iban === "" ? "Musterbank" : NORDWERK, iban },
      ]);
      expect(await gebucht()).toEqual([]);
    });

    it("die Rücklastschrift steht nur im Buchungstext der Bank: die Rechnung ist nicht bezahlt", async () => {
      const r = await testrechnung(await firma());
      const zeile = (tag: string, art: string, betrag: string) =>
        `Geschäftskonto;DE12120300001234567890;GENODEF1MUS;VOLKSBANK MUSTERTAL EG;${tag};${tag};${NORDWERK};;;${art};Rechnung ${r.number};${betrag};EUR;;;;;`;
      const kopf =
        "Bezeichnung Auftragskonto;IBAN Auftragskonto;BIC Auftragskonto;Bankname Auftragskonto;Buchungstag;Valutadatum;Name Zahlungsbeteiligter;IBAN Zahlungsbeteiligter;BIC (SWIFT-Code) Zahlungsbeteiligter;Buchungstext;Verwendungszweck;Betrag;Waehrung;Saldo nach Buchung;Bemerkung;Gekennzeichneter Umsatz;Glaeubiger ID;Mandatsreferenz";
      const csv = [kopf, zeile("08.10.2026", "RUECKLASTSCHRIFT", "-598,00"), zeile("06.10.2026", "GUTSCHRIFT", "595,00")].join("\n");
      const datei = { bytes: new TextEncoder().encode(csv), filename: "volksbank.csv" };
      expect((await bank.importStatement(actor, datei, await konto("Bankkonto"))).added).toBe(2);
      expect(await gebucht()).toEqual([]);
    });

    it("eine alte offene Zahlung nennt eine andere Rechnung derselben Rahmenbestellung: die neue wird bezahlt", async () => {
      const r = await testrechnung(await firma(), { bestellnummer: "4500012345" });
      await auszug([
        { tag: "2026-09-01", text: "Rechnung A-117 Bestellung 4500012345" },
        { tag: "2026-10-06", text: `Rechnung ${r.number} Bestellung 4500012345` },
      ]);
      expect(await gebucht()).toEqual([["2026-10-06", r.id]]);
    });

    it("doppelt gezahlt und eine Zahlung zurücküberwiesen: die erste bezahlt die Rechnung", async () => {
      const r = await testrechnung(await firma());
      await auszug([
        { tag: "2026-09-30", text: `Rechnung ${r.number}` },
        { tag: "2026-10-05", text: `Rechnung ${r.number}` },
        { tag: "2026-10-08", text: `Rückzahlung Doppelzahlung ${r.number}`, betrag: "-595.00" },
      ]);
      expect(await gebucht()).toEqual([["2026-09-30", r.id]]);
    });

    it("zwei Zahlungen, dann eine Rücklastschrift: welche geplatzt ist, entscheidet eine Person", async () => {
      const r = await testrechnung(await firma());
      await auszug([
        { tag: "2026-09-30", text: `Rechnung ${r.number}` },
        { tag: "2026-10-05", text: `Rechnung ${r.number}` },
        { tag: "2026-10-08", text: `Rücklastschrift ${r.number}`, betrag: "-595.00" },
      ]);
      expect(await gebucht()).toEqual([]);
    });

    it("die Erstattung einer anderen, genannten Rechnung desselben Kunden hält die Zahlung nicht auf", async () => {
      const kunde = await firma();
      const alt = await testrechnung(kunde);
      await auszug([{ tag: "2026-10-01", text: `Rechnung ${alt.number}` }]);
      const neu = await testrechnung(kunde);
      const [{ id: kontoId }] = await sql<[{ id: string }]>`select id from bank_accounts`;
      await bank.importStatement(
        actor,
        KONTEN.Bankkonto([
          { tag: "2026-10-15", text: `Rechnung ${neu.number}` },
          { tag: "2026-10-16", text: `Erstattung Rechnung ${alt.number}`, betrag: "-595.00" },
        ]),
        kontoId,
      );
      expect(await gebucht()).toEqual([
        ["2026-10-01", alt.id],
        ["2026-10-15", neu.id],
      ]);
    });

    it("ein Abgang an denselben Zahler, den eine Person schon zugeordnet hat, hält die Zahlung nicht mehr auf", async () => {
      const r = await testrechnung(await firma());
      await auszug([
        { tag: "2026-10-06", text: `Rechnung ${r.number}` },
        { tag: "2026-10-07", text: "Wartung Server", betrag: "-595.00" },
      ]);
      expect(await gebucht()).toEqual([]);
      await bank.allocate(actor, { kind: "privat", transactionId: await umsatzAm("2026-10-07"), amount: -59_500 });
      expect(await auto.automatischZuordnen()).toEqual({ gebucht: 1, fehler: [] });
      expect(await gebucht()).toContainEqual(["2026-10-06", r.id]);
    });

    it("ein von einer Person verrechnetes Paar hält die Zahlung nicht auf", async () => {
      const r = await testrechnung(await firma());
      await auszug(
        [
          { tag: "2026-10-05", text: "Fehlbuchung" },
          { tag: "2026-10-07", text: `Storno Fehlbuchung zu ${r.number}`, betrag: "-595.00" },
          { tag: "2026-10-06", text: `Rechnung ${r.number}` },
        ],
        false,
      );
      const [transactionId, counterTransactionId] = [await umsatzAm("2026-10-05"), await umsatzAm("2026-10-07")];
      await bank.neutralizeTransactions(actor, { transactionId, counterTransactionId, note: "Fehlbuchung der Bank" });
      await ueberallEinschalten();
      await auto.automatischZuordnen();
      expect(await gebucht()).toEqual([["2026-10-06", r.id]]);
    });
  });

  describe("derselbe Umsatz kam in zwei Auszügen", () => {
    /** Spielt beide Auszüge am Konto ohne Automatik ein, vermerkt den Umsatz des zweiten als Dublette und schaltet sie ein */
    async function zweiAuszuege(erster: Bewegung[], kopie: Bewegung, original: string) {
      const kontoId = await konto("Bankkonto", false);
      await bank.importStatement(actor, KONTEN.Bankkonto(erster), kontoId);
      await bank.importStatement(actor, KONTEN.Bankkonto([kopie]), kontoId);
      const [doppelt] = await sql<{ id: string }[]>`select id from bank_transactions where purpose = ${kopie.text}`;
      await sql`delete from bank_duplicate_reviews`;
      const [vermerk] = await sql<{ id: string }[]>`
        insert into bank_duplicate_reviews (transaction_id, original_transaction_id) values (${doppelt!.id}, ${await umsatzAm(original)}) returning id`;
      await ueberallEinschalten();
      return vermerk!.id;
    }

    it("eine ältere Zahlung unter Dublettenverdacht hält die andere nicht auf", async () => {
      const r = await testrechnung(await firma());
      await zweiAuszuege([{ tag: "2026-10-07", text: `Rechnung ${r.number}` }], { tag: "2026-10-06", text: `Zahlung Rechnung ${r.number}` }, "2026-10-07");
      await auto.automatischZuordnen();
      expect(await gebucht()).toEqual([["2026-10-07", r.id]]);
    });

    it("eine doppelt gelieferte Erstattung gleicht nur eine von zwei Zahlungen aus", async () => {
      const r = await testrechnung(await firma());
      const text = `Rechnung ${r.number}`;
      const id = await zweiAuszuege(
        [
          { tag: "2026-09-30", text },
          { tag: "2026-10-05", text },
          { tag: "2026-10-08", text: `Überzahlung ${text}`, betrag: "-595.00" },
        ],
        { tag: "2026-10-09", text: `Erstattung ${text}`, betrag: "-595.00" },
        "2026-10-08",
      );
      await bank.decideDuplicate(actor, { id, decision: "duplicate", requestId: crypto.randomUUID() });
      await auto.automatischZuordnen();
      expect(await gebucht()).toEqual([["2026-09-30", r.id]]);
    });
  });

  it.each([
    ["die Erstattung einer anderen Bestellung hält die Zahlung nicht auf", "4000999999", true],
    ["die Erstattung derselben Bestellung schon", "4000123456", false],
  ])("Etsy steht bei jedem Umsatz als Gegenpartei: %s", async (_fall, erstattet, bezahlt) => {
    const r = await testrechnung(await firma(), { bestellnummer: "4000123456" });
    const { id, name } = await bank.createProviderAccount(actor, { name: "Etsy", provider: "etsy" });
    await bank.updateAccount(actor, { id, name, autoAllocationEnabled: true });
    const zeilen = [
      `Date,Type,Title,Info,Currency,Amount,"Fees & Taxes",Net,"Tax Details"`,
      `"October 6, 2026",Sale,"Payment for Order #4000123456",,EUR,€595.00,--,€595.00,--`,
      `"October 8, 2026",Refund,"Refund for Order #${erstattet}",,EUR,-€595.00,--,-€595.00,--`,
    ];
    expect((await bank.importStatement(actor, { bytes: new TextEncoder().encode(zeilen.join("\n")), filename: "etsy.csv" }, id)).added).toBe(2);
    expect(await gebucht()).toEqual(bezahlt ? [["2026-10-06", r.id]] : []);
  });

  describe("die ältere Zahlung liegt auf einem anderen Konto", () => {
    /** Zahlung vom 30.09. am Bankkonto ohne Automatik; danach kommt dieselbe Zahlung noch einmal über PayPal */
    async function aeltereAmBankkonto(...weitere: Bewegung[]) {
      const r = await testrechnung(await firma("SKR03", "ist"));
      const text = `Rechnung ${r.number}`;
      const kontoId = await konto("Bankkonto", false);
      await bank.importStatement(actor, KONTEN.Bankkonto([{ tag: "2026-09-30", text }, ...weitere]), kontoId);
      const spaetere = async () =>
        bank.importStatement(actor, KONTEN.Zahlungsdienstleister([{ tag: "2026-10-07", text }]), await konto("Zahlungsdienstleister"));
      return { r, kontoId, spaetere };
    }

    it("ohne Automatik: die spätere bezahlt die Rechnung nicht", async () => {
      const { spaetere } = await aeltereAmBankkonto();
      await spaetere();
      expect(await gebucht()).toEqual([]);
    });

    it("dort schon zurückgebucht: die spätere bezahlt die Rechnung", async () => {
      const { r, spaetere } = await aeltereAmBankkonto({ tag: "2026-10-02", text: "Rücklastschrift", betrag: "-595.00" });
      await spaetere();
      expect(await gebucht()).toEqual([["2026-10-07", r.id]]);
    });

    it("dort anders zugeordnet: die spätere bezahlt die Rechnung", async () => {
      const { r, spaetere } = await aeltereAmBankkonto();
      await bank.allocate(actor, { kind: "privat", transactionId: await umsatzAm("2026-09-30"), amount: 59_500 });
      await spaetere();
      expect(await gebucht()).toContainEqual(["2026-10-07", r.id]);
    });

    it("das Konto gehört nicht zur Firma: die spätere bezahlt die Rechnung", async () => {
      const { r, kontoId, spaetere } = await aeltereAmBankkonto();
      await bank.excludeAccount(actor, kontoId);
      await spaetere();
      expect(await gebucht()).toEqual([["2026-10-07", r.id]]);
    });

    it("privat gekennzeichnet: die spätere bezahlt die Rechnung", async () => {
      const { r, kontoId, spaetere } = await aeltereAmBankkonto();
      await sql`update bank_accounts set purpose = 'privat' where id = ${kontoId}`;
      await sql`insert into bank_private_marks (transaction_id) values (${await umsatzAm("2026-09-30")})`;
      await spaetere();
      expect(await gebucht()).toEqual([["2026-10-07", r.id]]);
    });

    it("beide mit Automatik, drei Läufe gleichzeitig: die ältere, einmal und ohne Fehler", async () => {
      const { r, spaetere } = await aeltereAmBankkonto();
      await spaetere();
      await ueberallEinschalten();
      const laeufe = await Promise.all([auto.automatischZuordnen(), auto.automatischZuordnen(), auto.automatischZuordnen()]);
      expect(laeufe.flatMap((lauf) => lauf.fehler)).toEqual([]);
      expect(laeufe.reduce((summe, lauf) => summe + lauf.gebucht, 0)).toBe(1);
      expect(await gebucht()).toEqual([["2026-09-30", r.id]]);
    });
  });

  it("die ältere Zahlung nennt am Bankkonto nur die Bestellnummer: die spätere bezahlt die Rechnung nicht", async () => {
    const r = await testrechnung(await firma(), { bestellnummer: "4000123456" });
    await bank.importStatement(
      actor,
      KONTEN.Bankkonto([
        { tag: "2026-09-30", text: "Bestellung 4000123456" },
        { tag: "2026-10-07", text: `Rechnung ${r.number}` },
      ]),
      await konto("Bankkonto"),
    );
    expect(await gebucht()).toEqual([]);
  });

  it("der Abgang des einen Kontos holt die Zahlung des anderen nicht zurück", async () => {
    const kunde = await firma();
    const [a, b] = [await testrechnung(kunde), await testrechnung(kunde, { netto: 10_000 })];
    await bank.importStatement(actor, KONTEN.Bankkonto([{ tag: "2026-10-06", text: `Rechnung ${a.number}` }]), await konto("Bankkonto", false));
    await bank.importStatement(
      actor,
      KONTEN.Zahlungsdienstleister([
        { tag: "2026-10-06", text: `Rechnung ${b.number}`, betrag: "119.00" },
        { tag: "2026-10-08", text: "Zahlung", betrag: "-595.00" },
      ]),
      await konto("Zahlungsdienstleister", false),
    );
    await ueberallEinschalten();
    await auto.automatischZuordnen();
    expect((await gebucht()).map(([, id]) => id).toSorted()).toEqual([a.id, b.id].toSorted());
  });

  it("scheitert die Buchung der ersten Zahlung, bleibt auch die spätere liegen", async () => {
    const r = await testrechnung(await firma());
    const text = `Rechnung ${r.number}`;
    const kontoId = await konto("Bankkonto", false);
    await bank.importStatement(
      actor,
      KONTEN.Bankkonto([
        { tag: "2026-09-30", text },
        { tag: "2026-10-07", text },
      ]),
      kontoId,
    );
    await ueberallEinschalten();
    await sql.unsafe(`create function test_sperre() returns trigger language plpgsql as $$ begin
      if (select booking_date from bank_transactions where id = new.transaction_id) = '2026-09-30' then raise exception 'gestellter Fehler'; end if;
      return new; end $$; create trigger test_sperre before insert on allocations for each row execute function test_sperre()`);
    try {
      expect(await auto.automatischZuordnen()).toMatchObject({ gebucht: 0, fehler: [expect.stringContaining("Automatische Zuordnung")] });
      expect(await gebucht()).toEqual([]);
    } finally {
      await sql.unsafe("drop trigger test_sperre on allocations; drop function test_sperre()");
    }
  });
});
