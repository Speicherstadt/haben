import { type ImportBatch, type ParsedTransaction, statementFromBatch, transactionHash } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/*
 * Sperrreihenfolge rund um Bankumsätze: erst das Konto, dann alle seine Umsätze nach ID, dann Beleg oder Rechnung, dann das
 * Änderungsprotokoll. Die Fälle lassen zwei Vorgänge so ineinanderlaufen, dass eine andere Reihenfolge einen Deadlock (40P01) ergibt.
 */

const ACTOR = "test-user";
type Vorgang = () => Promise<unknown>;

describe.skipIf(!testDatabaseUrl)("Umsätze vor Beleg und Änderungsprotokoll sperren (Postgres)", { timeout: 30_000 }, () => {
  let sql: postgres.Sql;
  let bank: typeof import("./index.ts");
  let vertrag: typeof import("./import-batch.ts");
  let belege: typeof import("../belege/index.ts");
  let withActor: typeof import("../../db/actor.ts").withActor;
  let nummer = 0;
  let sachkonten = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    vertrag = await import("./import-batch.ts");
    belege = await import("../belege/index.ts");
    ({ withActor } = await import("../../db/actor.ts"));
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010', 'DE123456789', 'BY',
        'DE89370400440532013000', 'ist', 'SKR03')`;
  }, 60_000);

  afterAll(() => sql?.end());

  const zeile = (bookingDate: string, ref: string, amount = 10_00): ParsedTransaction => ({
    bookingDate,
    amount,
    currency: "EUR",
    counterpartyName: "Muster GmbH",
    purpose: `Zahlung ${ref}`,
    bankReference: ref,
    index: 0,
  });

  /** Konto mit Umsätzen von gestern, also älter als jede Quelle eines Abrufs; ihre Kennungen steigen in der Reihenfolge der Zeilen */
  async function kontoMit(format: string, zeilen: ParsedTransaction[], provider: string | null = null) {
    const konto = provider
      ? await sql<{ id: string }[]>`insert into bank_accounts (name, purpose, provider, bank_ledger_index)
          values (${provider}, 'zahlungsdienstleister', ${provider}, ${++sachkonten}) returning id`
      : await sql<{ id: string }[]>`insert into bank_accounts (name, iban) values ('Bank', ${`DE${String(++nummer).padStart(20, "0")}`}) returning id`;
    const kontoId = konto[0]!.id;
    await sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${kontoId}, 'Bestand', ${`bestand-${nummer}`}, ${format}, ${zeilen.length}, 0)`;
    const ids: string[] = [];
    for (const z of zeilen) ids.push(await umsatzIn(kontoId, z));
    return { konto: kontoId, ids };
  }

  async function umsatzIn(konto: string, z: ParsedTransaction) {
    const id = `00000000-0000-4000-8000-${String(++nummer).padStart(12, "0")}`;
    await sql`insert into bank_transactions (id, bank_account_id, import_id, booking_date, amount, counterparty_name, purpose, bank_reference, dedup_hash, created_at)
      select ${id}, ${konto}, i.id, ${z.bookingDate}, ${z.amount}, ${z.counterpartyName}, ${z.purpose}, ${z.bankReference!}, ${transactionHash(z, 0)}, now() - interval '1 day'
        from bank_imports i where i.bank_account_id = ${konto}`;
    return id;
  }

  async function warteAuf(anzahl: () => number, ausser: number) {
    for (let versuch = 0; versuch < 500; versuch++) {
      const wartend = await sql`select pid from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and pid <> ${ausser}`;
      if (wartend.length >= anzahl()) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`Es warten keine ${anzahl()} Vorgänge auf eine Sperre.`);
  }

  /**
   * Hält eine Sperre, startet beide Vorgänge nacheinander, bis jeder wartet, und gibt dann frei. Nur mit `zweiterWartet: false`
   * darf der zweite fertig werden, ohne zu warten. Liefert je gescheitertem Vorgang Code oder Meldung.
   */
  async function gleichzeitig(halten: (halter: postgres.TransactionSql) => Promise<unknown>, erster: Vorgang, zweiter: Vorgang, { zweiterWartet = true } = {}) {
    const verbindung = (await import("postgres")).default(testDatabaseUrl!, { max: 1 });
    const laufend: Promise<unknown>[] = [];
    const fertig: Vorgang[] = [];
    const wartende = () => (zweiterWartet ? laufend.length : Math.max(1, laufend.length - fertig.length));
    try {
      await verbindung.begin(async (halter) => {
        const [session] = await halter<{ pid: number }[]>`select pg_backend_pid() as pid`;
        await halten(halter);
        for (const vorgang of [erster, zweiter]) {
          const ergebnis = vorgang();
          const merken = () => fertig.push(vorgang);
          void ergebnis.then(merken, merken);
          laufend.push(ergebnis);
          await warteAuf(wartende, session!.pid);
        }
      });
    } finally {
      await verbindung.end();
    }
    const ergebnisse = await Promise.allSettled(laufend);
    return ergebnisse.flatMap((e) => (e.status === "fulfilled" ? [] : [e.reason?.cause?.code ?? e.reason?.message]));
  }

  const protokoll = (halter: postgres.TransactionSql) => halter`select pg_advisory_xact_lock(hashtext('haben.audit_chain'))`;
  const kontosperre = (id: string) => (halter: postgres.TransactionSql) => halter`select id from bank_accounts where id = ${id} for update`;
  const umsatz = (id: string) => (halter: postgres.TransactionSql) => halter`select id from bank_transactions where id = ${id} for update`;

  const speichern = (format: "enablebanking" | "paypal-csv", konto: string, transactions: ParsedTransaction[]) => () =>
    withActor(ACTOR, (tx) =>
      bank.storeStatement(
        tx,
        {
          format,
          currency: "EUR",
          periodFrom: "2026-10-14",
          periodTo: "2026-10-22",
          transactions: transactions.map((t, index) => ({ ...t, index })),
          warnings: [],
        },
        { filename: "Abruf", sha256: `abruf-${++nummer}` },
        konto,
      ),
    );

  type Bewegung = ReturnType<typeof bewegung>;
  const bewegung = (sourceEventId: string, bookingDate: string, amount = 10_00) => ({
    sourceEventId,
    component: "main",
    bookingDate,
    amount,
    currency: "EUR",
    kind: "payment",
    purpose: "Zahlung",
    counterpartyName: "Muster GmbH",
    references: {},
  });

  /** Lieferung eines Zahlungsdienstleisters nach dem Importvertrag */
  function lieferung(provider: string, externalAccountId: string, movements: Bewegung[]) {
    const idempotencyKey = `${provider}-${++nummer}`;
    const batch = {
      contractVersion: 1,
      provider,
      externalAccountId,
      idempotencyKey,
      fetchedAt: "2026-10-22T23:00:00+02:00",
      coverage: { from: "2026-10-14", to: "2026-10-22" },
      part: { fetchId: idempotencyKey, index: 0, last: true },
      movements,
      balances: [],
      unsupported: [],
    } as unknown as ImportBatch;
    return { batch, ...statementFromBatch(batch, "psp") };
  }

  /** Umsatz genau so, wie ein Abruf ihn aus der Bewegung speichert */
  const zeileVon = (b: Bewegung) => lieferung("psp", "", [b]).statement.transactions[0]!;

  function abruf(provider: "stripe" | "paypal", konto: string, movements: Bewegung[]): Vorgang {
    const { batch, statement, eventOf } = lieferung(provider, konto, movements);
    const binding = { provider, externalAccountId: konto, accountKind: "psp" as const };
    const source = { filename: "Abruf", sha256: batch.idempotencyKey };
    return () => withActor(ACTOR, (tx) => vertrag.storeBatch(tx, { batch, binding, statement, eventOf, source }, konto));
  }

  async function festeRechnung(unitPrice: number) {
    const { createContact } = await import("../stammdaten/index.ts");
    const { createDraft, finalizeInvoice } = await import("../rechnungen/index.ts");
    const contact = await createContact(ACTOR, {
      kundennummer: "",
      name: "Nordwerk GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "buchhaltung@nordwerk.example",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    const draft = await createDraft(ACTOR, {
      contactId: contact.id,
      issueDate: "2026-10-05",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Leistung", quantity: 1000, unit: "Psch.", unitPrice, taxRate: 1900 }],
    });
    return (await finalizeInvoice(ACTOR, draft.id, kleinunternehmerStand)).id;
  }

  const zuordnung = async (id: string) =>
    (await sql<{ id: string }[]>`select id from allocations where transaction_id = ${id} and reverses_id is null order by created_at desc limit 1`)[0]!.id;

  async function gebuchterBeleg() {
    const { id } = await belege.uploadDocument(ACTOR, {
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, ++nummer]),
      filename: `${nummer}.jpg`,
    });
    await belege.updateDocument(
      ACTOR,
      id,
      mitKontierung({
        supplierName: "Musterlieferant GmbH",
        supplierUstId: "",
        invoiceNumber: `B-${nummer}`,
        documentDate: "2026-10-15",
        dueDate: null,
        category: "software",
        payment: "bank",
        note: "",
        amounts: [{ taxRate: 1900, net: 100_00, tax: 19_00 }],
      }),
    );
    await belege.bookDocument(ACTOR, id);
    return id;
  }

  async function stornieren(documentId: string): Promise<Vorgang> {
    const allocationIds = (await bank.documentBankAllocations(documentId)).map((a) => a.id);
    return () => belege.cancelDocument(ACTOR, documentId, { reason: "Falscher Beleg", allocationIds }, "2026-10-21");
  }

  describe("gegen einen Abruf, der dieselben Umsätze noch einmal liefert", () => {
    it("Aufheben", async () => {
      const bestand = [zeile("2026-10-19", "A1")];
      const { konto, ids } = await kontoMit("enablebanking", bestand);
      await bank.allocate(ACTOR, { kind: "privat", transactionId: ids[0]!, amount: 10_00 });
      const aufzuheben = await zuordnung(ids[0]!);
      const fehler = await gleichzeitig(protokoll, () => bank.reverseAllocation(ACTOR, aufzuheben, "2026-10-19"), speichern("enablebanking", konto, bestand));
      expect(fehler).toEqual([]);
    });

    it("Belegstorno mit zwei Zahlungen", async () => {
      const bestand = [zeile("2026-10-19", "S1", -60_00), zeile("2026-10-19", "S2", -59_00)];
      const { konto, ids } = await kontoMit("enablebanking", bestand);
      const documentId = await gebuchterBeleg();
      for (const [index, transactionId] of ids.entries())
        await bank.allocate(ACTOR, { kind: "document", documentId, transactionId, amount: bestand[index]!.amount });
      // Der Abruf liefert die Zahlung, die der Storno als zweite aufhebt: Dann hält er das Protokoll schon
      const zweite = (await bank.documentBankAllocations(documentId))[1]!.transactionId;
      const fehler = await gleichzeitig(protokoll, await stornieren(documentId), speichern("enablebanking", konto, [bestand[ids.indexOf(zweite)]!]));
      expect(fehler).toEqual([]);
    });

    it("mehrere Vorschläge bestätigen", async () => {
      const { bestaetigeVorschlaege } = await import("./bestaetigen.ts");
      const reparatur = (nr: number) => ({ ...zeile("2026-10-19", `Reparatur ${nr}`, 119_00), counterpartyName: "Erika Beispiel" });
      const bestand = [1, 2, 3, 4].map(reparatur);
      const { konto, ids } = await kontoMit("enablebanking", bestand);
      // Ab zwei gleichen Buchungen schlägt Haben sie für die übrigen vor
      for (const transactionId of ids.slice(0, 2))
        await bank.allocate(ACTOR, { kind: "kategorie", transactionId, amount: 119_00, kategorie: { kategorie: "erloese", steuersatz: 1900 } });
      const fehler = await gleichzeitig(protokoll, () => bestaetigeVorschlaege(ACTOR, ids.slice(2)), speichern("enablebanking", konto, [bestand[3]!]));
      expect(fehler).toEqual([]);
    });

    it("Zahlung mit Gebühr, deren Umsatz die kleinere Kennung hat", async () => {
      const { allocatePaymentWithFee } = await import("./zahlung-gebuehr.ts");
      const zahlung = bewegung("5XY12345AB678901C/T0006", "2026-10-19", 59_50);
      const gebuehr = { ...bewegung("5XY12345AB678901C/T0006-gebuehr", "2026-10-19", -1_50), kind: "fee" };
      const { konto, ids } = await kontoMit("paypal-api", [gebuehr, zahlung].map(zeileVon), "paypal");
      // Der erste Abruf verbindet beide Umsätze mit ihrer Bewegung, der zweite liefert sie noch einmal
      await abruf("paypal", konto, [gebuehr, zahlung])();
      const invoiceId = await festeRechnung(50_00);
      const zuordnen = () => allocatePaymentWithFee(ACTOR, { transactionId: ids[1]!, target: { kind: "invoice", invoiceId }, amount: 59_50 });
      expect(await gleichzeitig(umsatz(ids[0]!), abruf("paypal", konto, [gebuehr, zahlung]), zuordnen)).toEqual([]);
    });
  });

  describe("Belegstorno, während jemand am selben Umsatz arbeitet", () => {
    const geaendert = "Die Bankzuordnungen haben sich geändert. Lade den Beleg neu und bestätige den aktuellen Umfang.";

    async function teilbezahlt() {
      const { ids } = await kontoMit("fints", [zeile("2026-10-19", `T${nummer}`, -119_00)]);
      const documentId = await gebuchterBeleg();
      await bank.allocate(ACTOR, { kind: "document", documentId, transactionId: ids[0]!, amount: -60_00 });
      return { id: ids[0]!, documentId };
    }

    it("lehnt ab, wenn inzwischen mehr zugeordnet ist", async () => {
      const { id, documentId } = await teilbezahlt();
      const zuordnen = () => bank.allocate(ACTOR, { kind: "document", documentId, transactionId: id, amount: -30_00 });
      expect(await gleichzeitig(umsatz(id), zuordnen, await stornieren(documentId))).toEqual([geaendert]);
    });

    it("lehnt ab, wenn die Zuordnung inzwischen aufgehoben ist", async () => {
      const { id, documentId } = await teilbezahlt();
      const aufzuheben = await zuordnung(id);
      const aufheben = () => bank.reverseAllocation(ACTOR, aufzuheben, "2026-10-19");
      const halten = async (halter: postgres.TransactionSql) => {
        await umsatz(id)(halter);
        await halter`select id from allocations where id = ${aufzuheben} for update`;
      };
      expect(await gleichzeitig(halten, aufheben, await stornieren(documentId))).toEqual([geaendert]);
    });
  });

  describe("Konto vor seinen Umsätzen", () => {
    // Der Geldtransit braucht das Konto nicht und wird neben dem wartenden Vorgang fertig
    const ohneWarten = { zweiterWartet: false };
    const eingang = (ref: string, amount: number) => ({ ...zeile("2026-10-20", ref, amount), counterpartyName: "Stripe Payments Europe" });

    it("Storno eines Umsatzes von Hand gegen den ersten Abruf des Kontos", async () => {
      const { konto } = await kontoMit("hand", [], "stripe");
      const { transactionId } = await bank.umsatzEintragen(ACTOR, {
        id: crypto.randomUUID(),
        bankAccountId: konto,
        bookingDate: "2026-10-19",
        amount: 25_00,
        counterpartyName: "Muster GmbH",
        purpose: "Von Hand",
      });
      const abrufen = abruf("stripe", konto, [bewegung("txn_h1", "2026-10-19"), bewegung("txn_h2", "2026-10-21")]);
      expect(await gleichzeitig(kontosperre(konto), abrufen, () => bank.umsatzStornieren(ACTOR, transactionId))).toEqual([]);
    });

    it("Geldtransit gegen den ersten Abruf des Kontos", async () => {
      const { konto, ids } = await kontoMit("stripe-csv", [zeile("2026-10-19", "po_1", -50_00)], "stripe");
      const { ids: eingaenge } = await kontoMit("fints", [eingang("E1", 50_00)]);
      const verbinden = () => bank.allocateTransfer(ACTOR, { transactionId: eingaenge[0]!, counterpartId: ids[0]! });
      expect(await gleichzeitig(kontosperre(konto), abruf("stripe", konto, [bewegung("txn_g1", "2026-10-19")]), verbinden, ohneWarten)).toEqual([]);
    });

    it("zwei Geldtransite zwischen denselben Konten", async () => {
      // Kennungen: Auszahlung 1 < Eingang 1 und Eingang 2 < Auszahlung 2, jeder Geldtransit beginnt also bei einem anderen Konto
      const { konto, ids: auszahlungen } = await kontoMit("stripe-csv", [zeile("2026-10-19", "po_2", -10_00)], "stripe");
      const { ids: eingaenge } = await kontoMit("fints", [eingang("E2", 10_00), eingang("E3", 20_00)]);
      auszahlungen.push(await umsatzIn(konto, zeile("2026-10-19", "po_3", -20_00)));
      const verbinden = (i: number) => () => bank.allocateTransfer(ACTOR, { transactionId: eingaenge[i]!, counterpartId: auszahlungen[i]! });
      expect(await gleichzeitig(umsatz(eingaenge[0]!), verbinden(0), verbinden(1), ohneWarten)).toEqual([]);
    });

    it("Geldtransit gegen einen Abruf, der den Eingang noch einmal liefert", async () => {
      const { ids } = await kontoMit("stripe-csv", [zeile("2026-10-19", "po_4", -50_00)], "stripe");
      const { konto, ids: eingaenge } = await kontoMit("enablebanking", [eingang("E4", 50_00)]);
      const verbinden = () => bank.allocateTransfer(ACTOR, { transactionId: eingaenge[0]!, counterpartId: ids[0]! });
      expect(await gleichzeitig(protokoll, verbinden, speichern("enablebanking", konto, [eingang("E4", 50_00)]))).toEqual([]);
    });

    it("zweimal derselbe Geldtransit: Der zweite liest nach dem Warten den neuen Stand", async () => {
      const { ids } = await kontoMit("stripe-csv", [zeile("2026-10-19", "po_5", -50_00)], "stripe");
      const { ids: eingaenge } = await kontoMit("fints", [eingang("E5", 50_00)]);
      const verbinden = () => bank.allocateTransfer(ACTOR, { transactionId: eingaenge[0]!, counterpartId: ids[0]! });
      expect(await gleichzeitig(protokoll, verbinden, verbinden)).toEqual(["Beide Umsätze müssen noch ganz offen sein."]);
    });
  });

  it("ein Stripe-Abruf sperrt bekannte Umsätze nur und hält sie nicht als wieder geliefert fest", async () => {
    const bekannt = bewegung("txn_u1", "2026-10-19");
    const { konto } = await kontoMit("stripe-csv", [zeileVon(bekannt)], "stripe");
    await abruf("stripe", konto, [bekannt])();
    await abruf("stripe", konto, [bekannt, bewegung("txn_u2", "2026-10-20")])();
    const anzahl = async (tabelle: string) =>
      (await sql`select 1 from ${sql(tabelle)} x join bank_transactions t on t.id = x.transaction_id where t.bank_account_id = ${konto}`).length;
    expect({ verbunden: await anzahl("import_movements"), geliefert: await anzahl("bank_import_transactions") }).toEqual({ verbunden: 2, geliefert: 0 });
  });

  /** Je Importweg: ein gespeicherter Umsatz und der Abruf oder die Datei, die ihn wiedererkennt */
  const importwege: Record<string, () => Promise<{ id: string; importieren: Vorgang }>> = {
    "PayPal-Datei nach einem Abruf": async () => {
      const { konto, ids } = await kontoMit("paypal-api", [zeile("2026-10-18", "9XY12345AB678901C/T0006")], "paypal");
      return { id: ids[0]!, importieren: speichern("paypal-csv", konto, [{ ...zeile("2026-10-19", "9XY12345AB678901C"), purpose: "Aus Datei" }]) };
    },
    "erster PayPal-Abruf nach einer Datei mit anderem Buchungstag": async () => {
      const { konto, ids } = await kontoMit("paypal-csv", [zeile("2026-10-18", "8XY12345AB678901C")], "paypal");
      return { id: ids[0]!, importieren: abruf("paypal", konto, [bewegung("8XY12345AB678901C/T0006", "2026-10-19")]) };
    },
    "weiterer PayPal-Abruf nach einer Datei": async () => {
      const { konto, ids } = await kontoMit("paypal-csv", [zeile("2026-10-18", "7XY12345AB678901C")], "paypal");
      await abruf("paypal", konto, [bewegung("6XY12345AB678901C/T0006", "2026-10-15")])();
      return { id: ids[0]!, importieren: abruf("paypal", konto, [bewegung("7XY12345AB678901C/T0006", "2026-10-19")]) };
    },
    "erster Stripe-Abruf": async () => {
      const { konto, ids } = await kontoMit("stripe-csv", [zeileVon(bewegung("txn_1", "2026-10-19"))], "stripe");
      return { id: ids[0]!, importieren: abruf("stripe", konto, [bewegung("txn_1", "2026-10-19")]) };
    },
    "weiterer Stripe-Abruf": async () => {
      const { konto, ids } = await kontoMit("stripe-csv", [zeileVon(bewegung("txn_2", "2026-10-19"))], "stripe");
      await abruf("stripe", konto, [bewegung("txn_3", "2026-10-15")])();
      return { id: ids[0]!, importieren: abruf("stripe", konto, [bewegung("txn_2", "2026-10-19")]) };
    },
  };

  describe.each(Object.entries(importwege))("%s", (_, vorbereiten) => {
    it.each(["Zuordnen", "Aufheben"])("gegen %s am wiedererkannten Umsatz", async (art) => {
      const { id, importieren } = await vorbereiten();
      await bank.allocate(ACTOR, { kind: "privat", transactionId: id, amount: 4_00 });
      const aufzuheben = await zuordnung(id);
      const bearbeiten =
        art === "Zuordnen"
          ? () => bank.allocate(ACTOR, { kind: "privat", transactionId: id, amount: 6_00 })
          : () => bank.reverseAllocation(ACTOR, aufzuheben, "2026-10-19");
      expect(await gleichzeitig(protokoll, importieren, bearbeiten)).toEqual([]);
      const [wiedererkannt] = await sql<{ n: number }[]>`select (select count(*) from bank_duplicate_reviews where original_transaction_id = ${id})::int
        + (select count(*) from import_movements where transaction_id = ${id})::int as n`;
      expect(wiedererkannt!.n).toBe(1);
    });
  });
});
