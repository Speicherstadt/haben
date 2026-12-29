import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "./test-kontierung.ts";

// Hinweis auf eine mögliche Dublette (#1314, #1378): derselbe Lieferant, dieselbe Rechnungsnummer
describe.skipIf(!testDatabaseUrl)("Belege mit gleicher Rechnungsnummer desselben Lieferanten (Postgres, #1314)", () => {
  let documents: typeof import("./documents.ts");
  let cancellation: typeof import("./cancellation.ts");
  let gleich: typeof import("./gleiche-nummer.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let liste: typeof import("./belegliste.ts");
  let sql: postgres.Sql;
  let fileSeq = 0;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./documents.ts");
    cancellation = await import("./cancellation.ts");
    gleich = await import("./gleiche-nummer.ts");
    contacts = await import("../stammdaten/contacts.ts");
    liste = await import("./belegliste.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate document_cancellations, journal_lines, journal_entries, document_splits, document_amounts, documents, recurring_documents, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'ist', 'SKR03')`;
  });

  type Angaben = { lieferant?: string; ustId?: string; nummer?: string; contactId?: string | null; buchen?: boolean; netto?: number };

  /** Ein Beleg über 119,00 € vom 15.09.2026, auf Wunsch gebucht */
  async function beleg({
    lieferant = "Bürobedarf Muster GmbH",
    ustId = "",
    nummer = "RE-4711",
    contactId = null,
    buchen = false,
    netto = 10_000,
  }: Angaben = {}) {
    fileSeq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, fileSeq % 256, Math.floor(fileSeq / 256), 41]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `beleg-${fileSeq}.jpg` });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: lieferant,
        supplierUstId: ustId,
        invoiceNumber: nummer,
        documentDate: "2026-09-15",
        dueDate: null,
        category: "buero",
        payment: "bank",
        note: "",
        privateShare: 0,
        reverseCharge: null,
        asset: null,
        amounts: [{ taxRate: 1900, net: netto, tax: Math.round(netto * 0.19) }],
      }),
    );
    if (contactId) await sql`update documents set supplier_contact_id = ${contactId} where id = ${id}`;
    if (buchen) await documents.bookDocument(actor, id);
    return pruefling(id);
  }

  /** Der gespeicherte Beleg, wie die Belegseite ihn prüft */
  async function pruefling(id: string) {
    const [row] =
      await sql`select invoice_number, supplier_contact_id, supplier_ust_id, supplier_name, gross, recurring_document_id from documents where id = ${id}`;
    return {
      id,
      invoiceNumber: row!.invoice_number as string,
      supplierContactId: row!.supplier_contact_id as string | null,
      supplierUstId: row!.supplier_ust_id as string,
      supplierName: row!.supplier_name as string,
      gross: row!.gross as number,
      recurringDocumentId: row!.recurring_document_id as string | null,
    };
  }

  async function lieferantenkontakt() {
    const { id } = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Bürobedarf Muster GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    return id;
  }

  /** Die Belege eines Dauerbelegs über mehrere Monate, alle mit der Vertragsnummer MV-2026-17 */
  async function mietbelege() {
    const dauer = await import("./dauerbelege.ts");
    const lauf = await import("./dauerbelege-lauf.ts");
    await dauer.createDauerbeleg(
      actor,
      {
        name: "Büromiete Hafenstraße",
        supplierName: "Hafen Immobilien GmbH",
        supplierUstId: "",
        reference: "MV-2026-17",
        payment: "bank",
        amounts: [{ taxRate: 1900, net: 100_000, tax: 19_000, category: "sonstiges" }],
        taxShown: true,
        note: "",
        recurrence: "P1M",
        nextDate: "2026-08-31",
        endDate: null,
        dueDays: 3,
      },
      { bytes: new TextEncoder().encode("%PDF-1.4\n% Mietvertrag\n%%EOF\n"), filename: "mietvertrag.pdf" },
    );
    await lauf.runDueDauerbelege("2026-11-05");
    return (await sql`select id from documents where invoice_number = 'MV-2026-17' order by document_date`).map((d) => d.id as string);
  }

  const ids = async (b: Awaited<ReturnType<typeof beleg>>) => (await gleich.belegeMitGleicherNummer(b)).map((t) => t.id);

  it("findet den gebuchten Beleg desselben Lieferanten mit Datum, Betrag und Stand; auch ohne Groß-/Kleinschreibung und Leerzeichen", async () => {
    const alt = await beleg({ buchen: true });
    // Kleinschreibung, Leerzeichen und ein geschütztes Leerzeichen (aus PDF-Text) in der Nummer
    const neu = await beleg({ lieferant: "bürobedarf muster gmbh ", nummer: "re -\u00a04711" });
    expect(await gleich.belegeMitGleicherNummer(neu)).toEqual([
      { id: alt.id, invoiceNumber: "RE-4711", supplierName: "Bürobedarf Muster GmbH", documentDate: "2026-09-15", gross: 11_900, gebucht: true },
    ]);
    // In beide Richtungen: Der gebuchte zeigt den neuen, noch nicht gebuchten
    expect(await gleich.belegeMitGleicherNummer(alt)).toMatchObject([{ id: neu.id, gebucht: false }]);
  }, 30_000);

  it("erkennt denselben Lieferanten über den Kontakt oder die USt-IdNr., auch bei anderem Namen", async () => {
    const kontakt = await lieferantenkontakt();
    const perKontakt = await beleg({ contactId: kontakt, nummer: "A-1" });
    expect(await ids(await beleg({ lieferant: "Muster Bürobedarf", contactId: kontakt, nummer: "A-1" }))).toEqual([perKontakt.id]);
    const perUstId = await beleg({ lieferant: "Muster GmbH", ustId: "DE123456789", nummer: "B-1" });
    expect(await ids(await beleg({ lieferant: "Muster Bürobedarf GmbH & Co.", ustId: "de 123456789", nummer: "B-1" }))).toEqual([perUstId.id]);
  }, 30_000);

  it("schweigt bei anderem Lieferanten, anderer Nummer, leerer Nummer und bei einem stornierten Beleg", async () => {
    await beleg({ nummer: "C-1" });
    expect(await ids(await beleg({ lieferant: "Anderer Lieferant AG", nummer: "C-1" }))).toEqual([]);
    expect(await ids(await beleg({ nummer: "C-2" }))).toEqual([]);
    await beleg({ nummer: "" });
    expect(await ids(await beleg({ nummer: "" }))).toEqual([]);

    const storniert = await beleg({ nummer: "D-1", buchen: true });
    await cancellation.cancelDocument(actor, storniert.id, { reason: "Doppelt erfasst" }, "2026-09-20");
    expect(await ids(await beleg({ nummer: "D-1" }))).toEqual([]);
  }, 30_000);

  it("zeigt am stornierten Beleg keinen Hinweis auf die Neuerfassung: Er steht nicht mehr doppelt in den Büchern", async () => {
    const storniert = await beleg({ nummer: "G-1", buchen: true });
    await cancellation.cancelDocument(actor, storniert.id, { reason: "Falscher Betrag" }, "2026-09-20");
    const neu = await beleg({ nummer: "G-1" });
    expect(await ids(storniert)).toEqual([]);
    expect(await ids(neu)).toEqual([]);
  }, 30_000);

  it("erkennt die USt-IdNr. auch so, wie sie im Formular getippt ist (klein, mit Leerzeichen), noch vor dem Speichern", async () => {
    const alt = await beleg({ lieferant: "Muster GmbH", ustId: "DE123456789", nummer: "H-1" });
    // Eingaben im Formular vor dem Speichern: updateDocument speichert die USt-IdNr. erst ohne Leerzeichen und groß
    const eingabe = { ...(await pruefling(alt.id)), id: crypto.randomUUID(), supplierName: "Muster Bürobedarf", supplierUstId: "de 123 456 789" };
    expect(await ids(eingabe)).toEqual([alt.id]);
  }, 30_000);

  it("nennt keine Gutschrift zur Rechnung mit derselben Nummer, wohl aber eine zweite Gutschrift", async () => {
    await beleg({ nummer: "F-1", buchen: true });
    const gutschrift = await beleg({ nummer: "F-1", netto: -2_000 });
    expect(await ids(gutschrift)).toEqual([]);
    expect(await ids(await beleg({ nummer: "F-1", netto: -2_000 }))).toEqual([gutschrift.id]);
  }, 30_000);

  it("nennt keine Belege derselben Vorlage: Ein Dauerbeleg trägt jeden Monat die Vertragsnummer", async () => {
    const monate = await mietbelege();
    expect(monate.length).toBeGreaterThan(1);
    expect(await ids(await pruefling(monate[0]!))).toEqual([]);
    // Ein von Hand erfasster Beleg mit der Vertragsnummer ist dagegen eine mögliche Dublette
    const vonHand = await beleg({ lieferant: "Hafen Immobilien GmbH", nummer: "MV-2026-17" });
    expect((await ids(vonHand)).length).toBe(monate.length);
  }, 30_000);

  it("sperrt nichts: Ein Beleg mit gleicher Nummer lässt sich buchen", async () => {
    await beleg({ nummer: "E-1", buchen: true });
    const zweiter = await beleg({ nummer: "E-1" });
    await documents.bookDocument(actor, zweiter.id);
    expect((await sql`select status from documents where id = ${zweiter.id}`)[0]?.status).toBe("gebucht");
  }, 30_000);

  /** Was die Belegliste je Beleg als mögliche Dublette nennt */
  const inDerListe = async (auswahl: Parameters<typeof liste.belegliste>[0] = {}) =>
    new Map((await liste.belegliste(auswahl, "SKR03")).documents.map((d) => [d.id, d.dublette]));

  it("Belegliste: beide Belege nennen einander, auch wenn der Filter nur einen zeigt; ein stornierter zählt nicht (#1599)", async () => {
    const gebucht = await beleg({ nummer: "RE-4711", buchen: true });
    const neu = await beleg({ nummer: "re - 4711" });
    const allein = await beleg({ nummer: "RE-4712" });
    const angaben = { supplierName: "Bürobedarf Muster GmbH", documentDate: "2026-09-15", anzahl: 1 };
    expect(await inDerListe()).toEqual(
      new Map([
        [allein.id, null],
        [neu.id, { id: gebucht.id, invoiceNumber: "RE-4711", ...angaben }],
        [gebucht.id, { id: neu.id, invoiceNumber: "re - 4711", ...angaben }],
      ]),
    );
    expect((await inDerListe({ status: "pruefen" })).get(neu.id)).toMatchObject({ id: gebucht.id });

    await cancellation.cancelDocument(actor, gebucht.id, { reason: "Doppelt erfasst" }, "2026-09-20");
    expect([...(await inDerListe()).values()]).toEqual([null, null, null]);
  }, 30_000);

  it("Belegliste: dieselben Treffer wie auf der Belegseite, bei mehreren deren Zahl und der jüngste (#1599)", async () => {
    const kontakt = await lieferantenkontakt();
    await beleg({ lieferant: "Muster Bürobedarf", contactId: kontakt, nummer: "A-1" });
    await beleg({ contactId: kontakt, nummer: "A-1" });
    // USt-IdNr. und Name so, wie eine E-Rechnung sie mitbringen kann: mit Leerzeichen und Zeilenumbruch
    await beleg({ lieferant: "Muster GmbH", ustId: "DE123456789", nummer: "B-1" });
    const mitLeerraum = await beleg({ lieferant: "Ganz anders", nummer: "B-1" });
    await sql`update documents set supplier_ust_id = 'de 123 456 789', supplier_name = ${"Muster GmbH\n"} where id = ${mitLeerraum.id}`;
    // Rechnung mit zwei Gutschriften, drei gleiche mit verschiedenem Datum, ohne Nummer, anderer Lieferant, Neuerfassung nach Storno
    await beleg({ nummer: "F-1", buchen: true });
    await beleg({ nummer: "F-1", netto: -2_000 });
    await beleg({ nummer: "F-1", netto: -2_000 });
    const drei = [await beleg({ nummer: "G-1" }), await beleg({ nummer: "G-1" }), await beleg({ nummer: "G-1" })];
    await sql`update documents set document_date = '2026-09-17' where id = ${drei[1]!.id}`;
    await beleg({ nummer: "" });
    await beleg({ nummer: " " });
    await beleg({ lieferant: "", nummer: "H-1" });
    await beleg({ lieferant: "", nummer: "H-1" });
    await beleg({ lieferant: "Anderer Lieferant AG", nummer: "G-1" });
    const storniert = await beleg({ nummer: "S-1", buchen: true });
    await cancellation.cancelDocument(actor, storniert.id, { reason: "Falscher Betrag" }, "2026-09-20");
    await beleg({ nummer: "S-1" });
    // Belege eines Dauerbelegs untereinander nicht, ein von Hand erfasster mit der Vertragsnummer schon
    await mietbelege();
    await beleg({ lieferant: "Hafen Immobilien GmbH", nummer: "MV-2026-17" });

    const zeilen = await inDerListe();
    expect(zeilen.size).toBeGreaterThan(18);
    for (const [id, dublette] of zeilen) {
      const { invoiceNumber, ...rest } = await pruefling(id);
      const seite = await gleich.belegeMitGleicherNummer({ invoiceNumber, ...rest });
      expect(dublette && { id: dublette.id, anzahl: dublette.anzahl }, `${rest.supplierName} ${invoiceNumber}`).toEqual(
        seite[0] ? { id: seite[0].id, anzahl: seite.length } : null,
      );
    }
    expect(zeilen.get(drei[0]!.id)).toMatchObject({ id: drei[1]!.id, anzahl: 2 });
    expect([...zeilen.values()].filter(Boolean).length).toBeGreaterThan(10);
  }, 60_000);

  it("Belegliste: ohne Lieferant kein Merkmal, ohne Betrag schon (#1599)", async () => {
    // Frisch importiert und noch nicht ausgelesen: Lieferant und USt-IdNr. leer, das ist kein gemeinsames Merkmal
    const ohneLieferant = [await beleg({ lieferant: "", nummer: "J-1" }), await beleg({ lieferant: "", nummer: "J-1" })];
    // Ein Betrag von 0 hat kein Vorzeichen und passt zu Rechnung und Gutschrift
    const rechnung = await beleg({ nummer: "K-1" });
    const ohneBetrag = await beleg({ nummer: "K-1", netto: 0 });
    const gutschrift = await beleg({ nummer: "K-1", netto: -2_000 });
    const zeilen = await inDerListe();
    expect(ohneLieferant.map((b) => zeilen.get(b.id))).toEqual([null, null]);
    expect(zeilen.get(rechnung.id)).toMatchObject({ id: ohneBetrag.id, anzahl: 1 });
    expect(zeilen.get(ohneBetrag.id)).toMatchObject({ id: gutschrift.id, anzahl: 2 });
    expect(zeilen.get(gutschrift.id)).toMatchObject({ id: ohneBetrag.id, anzahl: 1 });
    // Dieselbe Regel auf der Belegseite
    expect(await ids(ohneLieferant[0]!)).toEqual([]);
    expect(await ids(ohneBetrag)).toEqual([gutschrift.id, rechnung.id]);
  }, 30_000);

  it("Belegliste: USt-IdNr. und Name gelten je für sich auch mit Leerzeichen und Zeilenumbruch gespeichert, wie auf der Belegseite (#1599)", async () => {
    const perUstId = await beleg({ lieferant: "Muster GmbH", ustId: "DE123456789", nummer: "L-1" });
    const ustIdMitLeerzeichen = await beleg({ lieferant: "Ganz anders", nummer: "L-1" });
    await sql`update documents set supplier_ust_id = 'de 123 456 789' where id = ${ustIdMitLeerzeichen.id}`;
    const perName = await beleg({ lieferant: "Muster GmbH", nummer: "L-2" });
    const nameMitRand = await beleg({ lieferant: "Ganz anders", nummer: "L-2" });
    await sql`update documents set supplier_name = ${"\u00a0Muster GmbH\n"} where id = ${nameMitRand.id}`;
    const zeilen = await inDerListe();
    expect(zeilen.get(ustIdMitLeerzeichen.id)).toMatchObject({ id: perUstId.id, anzahl: 1 });
    expect(zeilen.get(nameMitRand.id)).toMatchObject({ id: perName.id, anzahl: 1 });
  }, 30_000);

  it("Belegliste: bei gleichem Belegdatum der zuletzt hochgeladene; sie zählt alle, die Belegseite nennt fünf (#1599)", async () => {
    const sieben: string[] = [];
    for (let i = 0; i < 7; i++) {
      const { id } = await beleg({ nummer: "M-1" });
      // Hochgeladen in umgekehrter Reihenfolge, damit weder das Anlegen noch die ID zufällig passt
      await sql`update documents set uploaded_at = ${`2026-10-${20 - i}T08:00:00Z`} where id = ${id}`;
      sieben.push(id);
    }
    const zeilen = await inDerListe();
    expect(zeilen.get(sieben[0]!)).toMatchObject({ id: sieben[1], anzahl: 6 });
    for (const id of sieben.slice(1)) expect(zeilen.get(id)).toMatchObject({ id: sieben[0], anzahl: 6 });
    expect(await ids(await pruefling(sieben[0]!))).toEqual(sieben.slice(1, 6));
  }, 30_000);

  /**
   * E-Rechnung RE-2026/0815 über den echten Weg des Imports, mit eigenem Lieferanten und eigener USt-IdNr. Der Import kürzt sie auf
   * die Längen der Maske; die Werte stehen danach ungekürzt da wie bei Belegen von vorher.
   */
  async function eRechnung(lieferant: string, ustId: string, nummer = "RE-2026/0815") {
    const vorlage = readFileSync(new URL("../../../test-fixtures/erechnung/cii-prefixes.xml", import.meta.url), "utf8");
    const xml = vorlage.replace("DE987654328", ustId).replace("Netzwerk Hosting GmbH", lieferant).replaceAll("RE-2026/0815", nummer);
    fileSeq++;
    // Laufende Nummer im Kommentar: Dieselbe Datei legt Haben kein zweites Mal an
    const bytes = new TextEncoder().encode(`${xml}<!-- ${fileSeq} -->`);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `rechnung-${fileSeq}.xml` });
    if (Math.max(lieferant.length, ustId.length, nummer.length) > 20) {
      await sql`update documents set supplier_name = ${lieferant}, supplier_ust_id = ${ustId}, invoice_number = ${nummer} where id = ${id}`;
    }
    return pruefling(id);
  }

  it("Belegliste: E-Rechnung mit USt-IdNr. in Gruppen und derselbe Beleg ohne Leerzeichen nennen einander (#1599)", async () => {
    const ausPortal = await eRechnung("Netzwerk Hosting GmbH", "DE 987 654 328");
    const perMail = await beleg({ lieferant: "Netzwerk Hosting", ustId: "DE987654328", nummer: "RE-2026/0815" });
    const zeilen = await inDerListe();
    expect({ ausPortal: zeilen.get(ausPortal.id)?.id, perMail: zeilen.get(perMail.id)?.id }).toEqual({ ausPortal: perMail.id, perMail: ausPortal.id });
    // Dieselbe Regel auf der Belegseite und vor dem Buchen über die REST-API, in beide Richtungen
    expect(await ids(ausPortal)).toEqual([perMail.id]);
    expect(await ids(perMail)).toEqual([ausPortal.id]);
  }, 30_000);

  it("Belegliste: Leerraum ist, was JavaScript dafür hält, auch schmale geschützte Leerzeichen; Unsichtbares zählt ebenso wenig (#1599)", async () => {
    // Alle Zeichen von \s, unabhängig von der Liste im Code
    const leerraum = Array.from({ length: 0xffff }, (_, i) => String.fromCharCode(i + 1)).filter((zeichen) => /\s/.test(zeichen));
    expect(leerraum).toContain("\u202f");
    const rand = leerraum.join("");
    const sauber = { lieferant: "Muster GmbH", ustId: "", nummer: "P-1" };
    const paar = async (nummer: string, roh: { supplier_name?: string; supplier_ust_id?: string; invoice_number?: string }, ustId = "") => {
      const a = await beleg({ ...sauber, nummer, ustId });
      const b = await beleg({ ...sauber, nummer, ustId, ...(ustId ? { lieferant: "Ganz anders" } : {}) });
      await sql`update documents set ${sql(roh)} where id = ${b.id}`;
      return [a.id, b.id] as const;
    };
    const paare = [
      await paar("P-1", { invoice_number: `P${rand}-1` }),
      await paar("P-2", { supplier_name: `${rand}Muster GmbH${rand}` }),
      await paar("P-3", { supplier_ust_id: `de${rand}123456789` }, "DE123456789"),
      // Breite null, Schreibrichtung, weiches Trennzeichen und Tags sieht man im Beleg nicht
      await paar("P-4", { invoice_number: "P\u200b-\u202e4\u{e0041}" }),
      await paar("P-5", { supplier_name: "Mus\u00adter GmbH\u2060" }),
      await paar("P-6", { supplier_ust_id: "DE\u200b987654328" }, "DE987654328"),
    ];
    const zeilen = await inDerListe();
    for (const [a, b] of paare) expect([zeilen.get(a)?.id, zeilen.get(b)?.id]).toEqual([b, a]);
  }, 30_000);

  it("Belegliste: ein Beleg ohne Belegdatum gilt nicht als jüngster (#1599)", async () => {
    const mitDatum = await beleg({ nummer: "N-1" });
    const ohneDatum = await beleg({ nummer: "N-1" });
    await sql`update documents set document_date = null where id = ${ohneDatum.id}`;
    const dritter = await beleg({ nummer: "N-1" });
    expect((await inDerListe()).get(dritter.id)).toMatchObject({ id: mitDatum.id, documentDate: "2026-09-15", anzahl: 2 });
    expect(await ids(dritter)).toEqual([mitDatum.id, ohneDatum.id]);
  }, 30_000);

  it("Belegliste: Nummer, USt-IdNr. und Name über 200 Zeichen zählen nur, wenn sie genau gleich sind, nicht mit gleichem Anfang (#1599)", async () => {
    const lang = "9".repeat(199);
    const erwartet: string[] = [];
    /** Drei Belege, nur der dritte weicht im letzten Zeichen ab */
    const drei = async (anlegen: (ende: string, i: number) => ReturnType<typeof eRechnung>) => {
      const [a, b] = [await anlegen("1", 0), await anlegen("1", 1)];
      await anlegen("2", 2);
      erwartet.push(a.id, b.id);
      // Auf der Belegseite und vor dem Buchen über die REST-API ebenso
      expect(await ids(a)).toEqual([b.id]);
    };
    for (const mitte of ["", "9", "9".repeat(5_000)]) {
      const nummer = `RE-${mitte.length}`;
      await drei((ende) => eRechnung("Grenze GmbH", "DE1", `${lang}${mitte}${ende}`));
      await drei((ende, i) => eRechnung(`Lang ${nummer} ${i}`, `DE${lang}${mitte}${ende}`, `U${nummer}`));
      await drei((ende) => eRechnung(`${lang}${mitte}${ende}`, "", `N${nummer}`));
    }
    const treffer = [...(await inDerListe())].filter(([, dublette]) => dublette?.anzahl === 1).map(([id]) => id);
    expect(treffer.sort()).toEqual(erwartet.sort());
  }, 60_000);

  it("Belegliste: zählt bis 99 genau, darüber „über 99“; ausgenommene Belege verdecken keinen Treffer (#1599)", async () => {
    const [monat] = await mietbelege();
    const { id: vonHand } = await beleg({ lieferant: "Hafen Immobilien GmbH", nummer: "MV-2026-17" });
    // Je 150 jüngere, die für die anderen nicht zählen: Monate desselben Dauerbelegs und Gutschriften zur Rechnung
    await sql`insert into documents (sha256, filename, mime_type, size, supplier_name, invoice_number, document_date, gross, recurring_document_id, recurring_period)
      select 'm-' || g, 'm.pdf', 'application/pdf', 1, supplier_name, invoice_number, date '2027-01-01' + g, gross, recurring_document_id, date '2027-01-01' + g
        from documents, generate_series(1, 150) g where id = ${monat!}`;
    const rechnungen = [await beleg({ nummer: "R-1" }), await beleg({ nummer: "R-1" })];
    await sql`insert into documents (sha256, filename, mime_type, size, supplier_name, invoice_number, document_date, gross)
      select 'g-' || g, 'g.pdf', 'application/pdf', 1, supplier_name, invoice_number, date '2027-01-01' + g, -100
        from documents, generate_series(1, 150) g where id = ${rechnungen[0]!.id}`;
    // Genau 100 Belege haben je 99 Treffer
    await sql`insert into documents (sha256, filename, mime_type, size, supplier_name, invoice_number, document_date, gross)
      select 'h-' || g, 'h.pdf', 'application/pdf', 1, 'Hundert GmbH', 'H-1', date '2026-01-01' + g, 100 from generate_series(1, 100) g`;
    const zeilen = await inDerListe();
    expect(zeilen.get(monat!)).toMatchObject({ id: vonHand, anzahl: 1 });
    expect(zeilen.get(vonHand)).toMatchObject({ documentDate: "2027-05-31", anzahl: 100 });
    expect(rechnungen.map((r) => zeilen.get(r.id))).toMatchObject([
      { id: rechnungen[1]!.id, anzahl: 1 },
      { id: rechnungen[0]!.id, anzahl: 1 },
    ]);
    const hundert = [...zeilen.values()].filter((d) => d?.invoiceNumber === "H-1");
    expect(hundert).toHaveLength(100);
    expect(new Set(hundert.map((d) => d!.anzahl))).toEqual(new Set([99]));
    // Der jüngste nennt den zweitjüngsten, alle anderen den jüngsten
    expect(
      hundert
        .map((d) => d!.documentDate)
        .sort()
        .slice(0, 2),
    ).toEqual(["2026-04-10", "2026-04-11"]);
  }, 60_000);

  it("Belegliste: auch über der Zählgrenze führt der Link zum jüngsten, und 100 Treffer sind schon „über 99“ (#1599)", async () => {
    // Der jüngste kommt zuletzt in die Datenbank, damit er nicht zufällig unter den zuerst gelesenen ist
    const viele = async (nummer: string, zahl: number) =>
      (
        await sql`insert into documents (sha256, filename, mime_type, size, supplier_name, invoice_number, document_date, gross)
          select ${nummer} || g, 'v.pdf', 'application/pdf', 1, 'Viele GmbH', ${nummer}, date '2026-01-01' + g, 100 from generate_series(1, ${zahl}::int) g
          returning id, document_date`
      )
        .sort((a, b) => (a.document_date < b.document_date ? 1 : -1))
        .map((d) => d.id as string);
    const [hundertEins, dreihundert] = [await viele("V-101", 101), await viele("V-300", 300)];
    const zeilen = await inDerListe();
    for (const [juengster, zweiter, ...uebrige] of [hundertEins, dreihundert]) {
      expect(zeilen.get(juengster!)).toMatchObject({ id: zweiter, anzahl: 100 });
      for (const id of [zweiter!, ...uebrige]) expect(zeilen.get(id)).toMatchObject({ id: juengster, anzahl: 100 });
    }
  }, 30_000);

  it("Belegliste: Groß-/Kleinschreibung zählt bis zu den 200 Zeichen des Formulars nicht, darüber schon (#1599)", async () => {
    const paar = async (nummer: string, zeichen: number) => {
      const [a, b] = [await beleg({ lieferant: "x".repeat(zeichen), nummer }), await beleg({ lieferant: "Anderer", nummer })];
      await sql`update documents set supplier_name = ${"X".repeat(zeichen)} where id = ${b.id}`;
      return [a.id, b.id];
    };
    const im = await paar("Z-200", 200);
    const lang = await eRechnung("y".repeat(201), "", "Z-201");
    const langGross = await eRechnung("Y".repeat(201), "", "Z-201");
    const zeilen = await inDerListe();
    expect(im.map((id) => zeilen.get(id)?.id)).toEqual([im[1], im[0]]);
    expect([zeilen.get(lang.id), zeilen.get(langGross.id)]).toEqual([null, null]);
  }, 30_000);

  it("Belegliste: ein Name aus Ziffern ist keine USt-IdNr.; die Nummer des anderen Belegs kommt gekürzt (#1599)", async () => {
    const name = await beleg({ lieferant: "4711", nummer: "W-1" });
    const ustId = await beleg({ lieferant: "Ganz anders", ustId: "4711", nummer: "W-1" });
    const lang = "7".repeat(5_000);
    const [a, b] = [await eRechnung("Lang GmbH", "DE1", lang), await eRechnung("Lang GmbH", "DE1", lang)];
    const zeilen = await inDerListe();
    expect([zeilen.get(name.id), zeilen.get(ustId.id)]).toEqual([null, null]);
    expect(await ids(name)).toEqual([]);
    expect(zeilen.get(a.id)).toMatchObject({ id: b.id, invoiceNumber: "7".repeat(200) });
  }, 30_000);

  it.each(["USt-IdNr.", "Rechnungsnummer"])(
    "Belegliste: E-Rechnungen mit übergroßer %s legen sie nicht lahm (#1599)",
    async (feld) => {
      // Von außen, etwa über das Belegpostfach: 20 Dateien zu je 0,1 MB, das Feld fast nur Leerzeichen, die Nummer überall gleich
      const lang = " ".repeat(100_000);
      for (let i = 0; i < 20; i++)
        await eRechnung(`Angreifer ${i}`, feld === "USt-IdNr." ? `DE${lang}${i}` : `DE${i}`, feld === "USt-IdNr." ? "RE-1" : `RE${lang}1`);
      const von = performance.now();
      expect((await inDerListe()).size).toBe(20);
      expect(performance.now() - von).toBeLessThan(3_000);
    },
    60_000,
  );

  it("Belegliste: tausend kleine Belege verschiedener Lieferanten mit derselben Nummer legen sie nicht lahm (#1599)", async () => {
    // Bis zur Grenze gefüllte Felder: Die Vergleichswerte je Paar statt je Beleg gebildet, wüchse der Aufwand mit dem Quadrat der Belege
    await sql`insert into documents (sha256, filename, mime_type, size, supplier_name, supplier_ust_id, invoice_number, document_date, gross)
      select 'viele-' || g, 'rechnung.xml', 'application/xml', 1000, 'A' || repeat(' ', 190) || g, 'DE' || repeat(' ', 190) || g, 'RE-1', '2026-09-15', 11900
        from generate_series(1, 1000) g`;
    const von = performance.now();
    expect([...(await inDerListe()).values()].filter(Boolean)).toEqual([]);
    expect(performance.now() - von).toBeLessThan(3_000);
  }, 180_000);

  it("Belegliste: eine Abfrage für die ganze Seite, gleich viele bei mehr Belegen mit Treffer (#1599)", async () => {
    const { db } = await import("../../db/index.ts");
    const client = db.$client as unknown as { unsafe: (...args: unknown[]) => unknown };
    /** Zählt die Abfragen der Liste an der Verbindung, über die alle Module lesen, wie in search.test.ts */
    const laden = async () => {
      const original = client.unsafe;
      let abfragen = 0;
      client.unsafe = (...args: unknown[]) => {
        abfragen += 1;
        return original.apply(client, args);
      };
      try {
        return { mitTreffer: [...(await inDerListe()).values()].filter(Boolean).length, abfragen };
      } finally {
        client.unsafe = original;
      }
    };
    await beleg({ nummer: "Q-0" });
    const ohne = await laden();
    for (const nummer of ["Q-1", "Q-2", "Q-3"]) for (let i = 0; i < 2; i++) await beleg({ nummer });
    expect(ohne.mitTreffer).toBe(0);
    expect(await laden()).toEqual({ mitTreffer: 6, abfragen: ohne.abfragen });
  }, 30_000);
});
