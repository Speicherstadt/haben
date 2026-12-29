import { readFileSync } from "node:fs";
import nodemailer from "nodemailer";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";
import { sepaPosten } from "../../testdaten/test-sepa-posten.ts";

const ACCOUNT_IBAN = "DE89370400440532013000";

/** E-Rechnung vom Lieferanten: 215,63 €, 2 % Skonto in 7 Tagen ab dem 15.09.2026; zahlart = BT-81 */
const eRechnung = (nummer: string, zahlart: string) =>
  new TextEncoder().encode(
    readFileSync(new URL("../../../test-fixtures/erechnung/cii-prefixes.xml", import.meta.url), "utf8")
      .replaceAll("RE-2026/0815", nummer)
      .replace("<a:TypeCode>58</a:TypeCode>", `<a:TypeCode>${zahlart}</a:TypeCode>`)
      .replace(
        "<a:SpecifiedTradePaymentTerms>",
        "<a:SpecifiedTradePaymentTerms><a:Description>#SKONTO#TAGE=7#PROZENT=2.00#\n</a:Description></a:SpecifiedTradePaymentTerms><a:SpecifiedTradePaymentTerms>",
      ),
  );

describe.skipIf(!testDatabaseUrl)("Fällige Zahlungen (Postgres, #4377)", () => {
  let bank: typeof import("./index.ts");
  let documents: typeof import("../belege/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const sent: { subject: string; text: string }[] = [];
  let erinnerung: typeof import("../finanzamt/index.ts");
  let mail: typeof import("../mail/mail.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    documents = await import("../belege/index.ts");
    erinnerung = await import("../finanzamt/index.ts");
    mail = await import("../mail/mail.ts");
    mail.setMailTransportForTests(() => {
      const transport = nodemailer.createTransport({ jsonTransport: true });
      return {
        sendMail: async (message: { subject: string; text: string }) => {
          sent.push(message);
          return transport.sendMail(message);
        },
      } as unknown as ReturnType<typeof nodemailer.createTransport>;
    });
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate document_iban_decisions, sepa_transfer_items, sepa_transfers, write_offs, allocations, bank_transactions, bank_imports,
      bank_accounts, journal_lines, journal_entries, document_amounts, documents, mail_log, mail_settings, company cascade`;
    sent.length = 0;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, bic, versteuerung, kontenrahmen)
      values (1, 'Max Mustermann', 'Musterstraße 1', '93047', 'Regensburg', 'a@example.com', '198/113/10010', 'BY',
              ${ACCOUNT_IBAN}, 'COBADEFFXXX', 'ist', 'SKR03')`;
  });

  let counter = 0;
  interface Felder {
    supplierName: string;
    dueDate: string | null;
    payment?: "bank" | "privat";
  }

  const felderFuer = ({ supplierName, dueDate, payment = "bank" }: Felder) =>
    mitKontierung({
      supplierName,
      supplierUstId: "",
      invoiceNumber: `R-${++counter}`,
      documentDate: "2026-09-15",
      dueDate,
      category: "software",
      payment,
      note: "",
      amounts: [{ taxRate: 1900, net: 100_000, tax: 19_000 }],
    });

  async function beleg(felder: Felder & { bytes?: Uint8Array; filename?: string }) {
    const bytes = felder.bytes ?? new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ++counter]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: felder.filename ?? (felder.bytes ? "rechnung.xml" : "beleg.jpg") });
    await documents.updateDocument(actor, id, felderFuer(felder));
    await documents.bookDocument(actor, id);
    return id;
  }

  const namen = async (heute: string) => (await bank.faelligeZahlungen(heute)).map((z) => z.supplierName);

  it("nennt ohne offene Belege nichts, auch nicht vier Tage vor der Fälligkeit", async () => {
    expect(await namen("2026-09-20")).toEqual([]);
    await beleg({ supplierName: "Später", dueDate: "2026-09-24" });
    await beleg({ supplierName: "Ohne Frist", dueDate: null });
    expect(await namen("2026-09-20")).toEqual([]);
  });

  it("nennt fällige und überfällige Belege, die älteste Fälligkeit zuerst", async () => {
    await beleg({ supplierName: "Heute", dueDate: "2026-09-20" });
    const alt = await beleg({ supplierName: "Alt", dueDate: "2026-09-01" });
    await beleg({ supplierName: "Privat", dueDate: "2026-09-01", payment: "privat" });
    const zahlungen = await bank.faelligeZahlungen("2026-09-20");
    expect(zahlungen.map((z) => z.supplierName)).toEqual(["Alt", "Heute"]);
    expect(zahlungen[0]).toEqual({ documentId: alt, supplierName: "Alt", open: 119_000, datum: "2026-09-01", skonto: null });
  });

  it("nennt einen Beleg ab drei Tagen vor der Fälligkeit, über den Monatswechsel gezählt", async () => {
    const id = await beleg({ supplierName: "Bald", dueDate: "2026-10-01" });
    expect(await namen("2026-09-27")).toEqual([]);
    expect(await bank.faelligeZahlungen("2026-09-28")).toEqual([{ documentId: id, supplierName: "Bald", open: 119_000, datum: "2026-10-01", skonto: null }]);
  });

  it("nennt ein bald ablaufendes Skonto der E-Rechnung, sieben Tage vorher", async () => {
    const id = await beleg({ supplierName: "Hosting", dueDate: "2026-09-29", bytes: eRechnung("H-1", "58") });
    // Acht Tage vor dem Fristende noch nichts
    expect(await namen("2026-09-14")).toEqual([]);
    expect(await bank.faelligeZahlungen("2026-09-15")).toEqual([
      { documentId: id, supplierName: "Hosting", open: 119_000, datum: "2026-09-22", skonto: { amount: 2_380, percent: 200 } },
    ]);
    // Frist vorbei, noch nicht fällig
    expect(await namen("2026-09-23")).toEqual([]);
    expect(await bank.faelligeZahlungen("2026-09-29")).toMatchObject([{ datum: "2026-09-29", skonto: null }]);
  });

  it("lässt Belege weg, die der Lieferant per Lastschrift einzieht", async () => {
    await beleg({ supplierName: "Überweisen", dueDate: "2026-09-16", bytes: eRechnung("U-1", "58") });
    await beleg({ supplierName: "Lastschrift", dueDate: "2026-09-16", bytes: eRechnung("L-1", "59") });
    expect(await namen("2026-09-16")).toEqual(["Überweisen"]);
  });

  it("lässt die Lastschrift auch am Duplikat mit neuer E-Rechnung weg", async () => {
    const vorlage = await beleg({ supplierName: "Telefon", dueDate: null, payment: "privat" });
    const { duplicateDocument } = await import("../belege/duplizieren.ts");
    const { id } = await duplicateDocument(actor, vorlage, { bytes: eRechnung("D-1", "59"), filename: "rechnung.xml" });
    await documents.updateDocument(actor, id, felderFuer({ supplierName: "Telefon", dueDate: "2026-09-16" }));
    await documents.bookDocument(actor, id);
    expect(await namen("2026-09-16")).toEqual([]);
  });

  it("lässt die Lastschrift auch nach einer Auslesung durch die KI weg (#4058)", async () => {
    const id = await beleg({ supplierName: "KI", dueDate: "2026-09-16", bytes: eRechnung("K-1", "59") });
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update documents set extracted_by = 'ki', extraction = '{"eRechnung": true}'::jsonb where id = ${id}`;
    });
    expect(await namen("2026-09-16")).toEqual([]);
  });

  it("sortiert nach der Frist, nicht nach der Fälligkeit", async () => {
    await beleg({ supplierName: "Fällig 24.", dueDate: "2026-09-24" });
    await beleg({ supplierName: "Skonto 22.", dueDate: "2026-09-29", bytes: eRechnung("S-1", "58") });
    expect(await namen("2026-09-21")).toEqual(["Skonto 22.", "Fällig 24."]);
  });

  it("erinnert weiter, wenn sich die Datei der E-Rechnung nicht lesen lässt", async () => {
    const id = await beleg({ supplierName: "Ohne Datei", dueDate: "2026-09-16", bytes: eRechnung("F-1", "59") });
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update documents set sha256 = ${"0".repeat(64)} where id = ${id}`;
    });
    expect(await namen("2026-09-16")).toEqual(["Ohne Datei"]);
  });

  it("liest eine zunächst fehlende Datei beim nächsten Aufruf", async () => {
    const id = await beleg({ supplierName: "Zurück", dueDate: "2026-09-16", bytes: eRechnung("M-1", "59") });
    const [datei] = await sql<{ sha256: string }[]>`select sha256 from documents where id = ${id}`;
    const { loadFile, removeFile, storeFile } = await import("../../storage.ts");
    const bytes = await loadFile(datei!.sha256);
    await removeFile(datei!.sha256);
    expect(await namen("2026-09-16")).toEqual(["Zurück"]);
    await storeFile(bytes);
    expect(await namen("2026-09-16")).toEqual([]);
  });

  it("erinnert bei einem beschädigten PDF und meldet es nur einmal", async () => {
    const warnung = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await beleg({ supplierName: "Beschädigt", dueDate: "2026-09-16", bytes: new TextEncoder().encode("%PDF-1.7\nkaputt"), filename: "rechnung.pdf" });
    warnung.mockClear();
    expect(await namen("2026-09-16")).toEqual(["Beschädigt"]);
    expect(await namen("2026-09-16")).toEqual(["Beschädigt"]);
    expect(warnung).toHaveBeenCalledTimes(1);
    warnung.mockRestore();
  });

  it("hält den Lieferantennamen in einer Zeile und übersteht eine unsinnige Skontofrist", async () => {
    const bytes = new TextEncoder().encode(new TextDecoder().decode(eRechnung("T-1", "58")).replace("TAGE=7#", "TAGE=999999999#"));
    await beleg({ supplierName: "Hosting\n\nAlle Fristen: https://boese.example", dueDate: "2026-09-16", bytes });
    expect(await namen("2026-09-16")).toEqual(["Hosting Alle Fristen: https://boese.example"]);
  });

  // Der Name steht in Betreff und Text der Mail vor dem Betrag; ein Richtungszeichen könnte ihn verdreht anzeigen
  it("lässt unsichtbare Zeichen im Lieferantennamen weg", async () => {
    await beleg({ supplierName: "Hosting\u202e\u0085Zeile", dueDate: "2026-09-16" });
    await beleg({ supplierName: "\u200b", dueDate: "2026-09-17" });
    expect(await namen("2026-09-17")).toEqual(["HostingZeile", "Lieferant fehlt"]);
  });

  it("lässt bezahlte und per SEPA-Datei angewiesene Belege weg", async () => {
    const bezahlt = await beleg({ supplierName: "Bezahlt", dueDate: "2026-09-16" });
    const angewiesen = await beleg({ supplierName: "Angewiesen", dueDate: "2026-09-16", bytes: eRechnung("A-1", "58") });
    const konto = await bank.createAccount(actor, { name: "Girokonto", iban: ACCOUNT_IBAN });
    await bank.umsatzEintragen(actor, {
      id: crypto.randomUUID(),
      bankAccountId: konto.id,
      bookingDate: "2026-09-16",
      amount: -119_000,
      counterpartyName: "Bezahlt",
      ziel: { kind: "document", documentId: bezahlt },
    });
    await bank.decideDocumentIban(actor, angewiesen, { wahl: "e-rechnung", kontaktIban: null, rechnungsIban: "DE02120300000000202051" });
    await bank.createSepaTransfer(
      actor,
      { bankAccountId: konto.id, executionDate: "2026-09-17", items: [await sepaPosten(angewiesen)] },
      new Date("2026-09-16T08:00:00Z"),
    );
    expect(await namen("2026-09-16")).toEqual([]);
  });

  /** Lauf der Fristen-Mail am Morgen des Tages; nur die Zahlungen können eine Mail auslösen */
  async function erinnerungenAn() {
    await mail.saveMailSettings(actor, {
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "max",
      password: "geheim",
      fromAddress: "haben@example.com",
      reminderTo: "max@example.com",
      remindersEnabled: true,
      reminderDays: [7, 1],
    });
    // Erste Erklärungen erst später
    await sql`update company set erste_voranmeldung = '2030-01', erste_jahreserklaerung = 2030`;
    return (tag: string) => erinnerung.runDueFristenMails(tag, new Date(`${tag}T07:00:00Z`));
  }

  it("erinnert an die nächste Skontostufe noch einmal und zählt mehrere Belege im Betreff", async () => {
    const morgens = await erinnerungenAn();
    // 3 % bis 22.09., 2 % bis 29.09.
    const stufen = "#SKONTO#TAGE=7#PROZENT=3.00#\n#SKONTO#TAGE=14#PROZENT=2.00#";
    const bytes = new TextEncoder().encode(new TextDecoder().decode(eRechnung("Z-1", "58")).replace("#SKONTO#TAGE=7#PROZENT=2.00#", stufen));
    await beleg({ supplierName: "Hosting", dueDate: "2026-10-15", bytes });
    await morgens("2026-09-20");
    await morgens("2026-09-23");
    expect(sent.map((m) => m.subject)).toEqual(["Skonto läuft in 2 Tagen ab: Hosting", "Skonto läuft in 6 Tagen ab: Hosting"]);
    await beleg({ supplierName: "A", dueDate: "2026-09-24" });
    await beleg({ supplierName: "B", dueDate: "2026-09-25" });
    await morgens("2026-09-24");
    expect(sent[2]!.subject).toBe("2 Belege zu überweisen");
  });

  it("erinnert in der Fristen-Mail je Beleg und Anlass einmal, ohne offene Punkte gar nicht", async () => {
    const morgens = await erinnerungenAn();
    await morgens("2026-09-16");
    expect(sent).toEqual([]);

    const id = await beleg({ supplierName: "Hosting", dueDate: "2026-09-29", bytes: eRechnung("H-1", "58") });
    await morgens("2026-09-20");
    expect(sent.map((m) => m.subject)).toEqual(["Skonto läuft in 2 Tagen ab: Hosting"]);
    expect(sent[0]!.text).toContain("Zu überweisen:\n- Hosting: 1.190,00\u00a0€, 2\u00a0% Skonto (23,80\u00a0€) bis 22.09.2026 (in 2 Tagen)");
    expect(sent[0]!.text).toContain(`/belege/${id}`);
    await morgens("2026-09-21");
    expect(sent).toHaveLength(1);

    // Vier Tage vor der Fälligkeit noch nichts, ab drei Tagen genau eine Mail, auch wenn der Beleg danach überfällig wird
    await morgens("2026-09-25");
    expect(sent).toHaveLength(1);
    await morgens("2026-09-26");
    expect(sent[1]!.subject).toBe("Zu überweisen: Hosting");
    expect(sent[1]!.text).toContain("fällig am 29.09.2026 (in 3 Tagen)");
    await morgens("2026-09-29");
    await morgens("2026-09-30");
    expect(sent).toHaveLength(2);

    await beleg({ supplierName: "Büro", dueDate: "2026-09-29" });
    await morgens("2026-09-30");
    expect(sent[2]!.text).toContain("- Büro: 1.190,00\u00a0€, fällig am 29.09.2026 (seit 1 Tag überfällig)");
  });
});
