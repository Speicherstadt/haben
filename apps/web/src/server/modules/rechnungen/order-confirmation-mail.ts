import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { copyAddress, MailError, mitSignatur, send } from "../mail/index.ts";
import { blindCopy, type OutgoingMail, outgoingMailSchema, pflichtangaben, signaturVorschau } from "./invoice-mail.ts";
import { ansprechpartnerEmailOf, empfaengerMitQuelle } from "./mail-empfaenger.ts";
import { belegVersand, mailChoices, markenAbsender } from "./mail-vorlagen.ts";
import { bestaetigungValues } from "./mail-werte.ts";
import { loadOrderConfirmationPdf } from "./order-confirmations.ts";
import { abrufbestaetigung, abrufbestaetigungPdf } from "./order-documents.ts";
import { replacedByNumber } from "./quote-revision.ts";

/*
 * Auftragsbestätigung per E-Mail (#4386), auf demselben Weg wie das Angebot (invoice-mail.ts) mit der Vorlage der Art
 * „auftragsbestaetigung“. Festgeschrieben geht das gespeicherte PDF hinaus, das Protokoll steht an der Bestätigung. Auf Abruf
 * entsteht das PDF beim Senden und wird nicht aufgehoben, das Protokoll steht am Angebot.
 */

/** `id` ist bei „abrufbestaetigung“ das angenommene Angebot, sonst die festgeschriebene Bestätigung */
export interface BestaetigungFuerMail {
  kind: "auftragsbestaetigung" | "abrufbestaetigung";
  id: string;
}

async function ladeFestgeschriebene(id: string) {
  const table = schema.orderConfirmations;
  const [row] = await db.select({ contactId: table.contactId, document: table.document }).from(table).where(eq(table.id, id));
  const datei = row && (await loadOrderConfirmationPdf(id));
  if (!datei) throw new MailError("Auftragsbestätigung nicht gefunden.");
  return { ...row, filename: datei.filename, pdf: async () => datei.pdf, protokoll: { orderConfirmationId: id } };
}

async function ladeAufAbruf(id: string) {
  // Wie beim Angebot selbst geht nur die jüngste Fassung hinaus (#1570)
  const nachfolger = await replacedByNumber(id);
  if (nachfolger) throw new MailError(`Das Angebot ist ersetzt durch ${nachfolger}; sende die jüngste Revision.`);
  const bestaetigung = await abrufbestaetigung(id);
  const { quote, doc, datum, filename } = bestaetigung;
  return {
    contactId: quote.contactId,
    document: { ...doc, issueDate: datum, quoteReference: { number: quote.number, issueDate: quote.issueDate } },
    filename,
    pdf: () => abrufbestaetigungPdf(bestaetigung),
    protokoll: { quoteId: id },
  };
}

const lade = ({ kind, id }: BestaetigungFuerMail) => (kind === "abrufbestaetigung" ? ladeAufAbruf(id) : ladeFestgeschriebene(id));

/** Wie beim Angebot zuerst an den Ansprechpartner am Beleg, sonst nach dem Zweck „Angebote“ des Kontakts, nie an das Postfach für E-Rechnungen */
async function empfaengerDer({ document, contactId }: Awaited<ReturnType<typeof lade>>) {
  const ansprechpartner = ansprechpartnerEmailOf(document.buyer);
  if (ansprechpartner) return { to: ansprechpartner, quelle: "vom Ansprechpartner am Beleg" };
  return empfaengerMitQuelle({ buyer: document.buyer, contactId }, "angebot");
}

/** Vorschlag für das Formular: Empfänger, Betreff und Text aus der Vorlage in der Sprache der Bestätigung */
export async function bestaetigungMailDraft(quelle: BestaetigungFuerMail, senderName = "") {
  const bestaetigung = await lade(quelle);
  const { document, filename } = bestaetigung;
  const language = document.language ?? "de";
  const versand = await belegVersand(document);
  const { settings } = versand;
  const templates = mailChoices(versand, "auftragsbestaetigung", language, bestaetigungValues(document), senderName);
  const empfaenger = await empfaengerDer(bestaetigung);
  return {
    to: empfaenger.to,
    empfaengerQuelle: empfaenger.quelle,
    subject: templates[0]!.subject,
    body: templates[0]!.body,
    templates,
    /** Keine Kopie zur Wahl: Der Ansprechpartner am Beleg ist schon der Empfänger */
    ansprechpartnerEmail: "",
    ...signaturVorschau(versand, language),
    attachments: [filename],
    absender: markenAbsender(versand),
    configured: Boolean(settings),
    copyPossible: copyAddress(settings) !== "",
  };
}

export async function sendBestaetigungMail(actor: string, quelle: BestaetigungFuerMail, input: OutgoingMail) {
  const mail = outgoingMailSchema.parse(input);
  const { document, filename, pdf, protokoll } = await lade(quelle);
  const { settings, company, marke, signatur } = await belegVersand(document);
  if (!settings) throw new MailError("Es ist kein E-Mail-Zugang eingerichtet (Einstellungen › E-Mail-Versand).");
  return send(actor, {
    kind: "auftragsbestaetigung",
    to: mail.to,
    ...blindCopy(mail, settings),
    ...(marke ? { absender: marke } : {}),
    subject: mail.subject,
    ...mitSignatur(mail.body, signatur, pflichtangaben(company, document.language)),
    attachments: [{ filename, content: Buffer.from(await pdf()), contentType: "application/pdf" }],
    ...protokoll,
  });
}

/** Versand einer festgeschriebenen Bestätigung, neueste zuerst */
export async function mailsForConfirmation(id: string) {
  const { mailLog } = schema;
  return db
    .select({
      id: mailLog.id,
      recipient: mailLog.recipient,
      ok: mailLog.ok,
      error: mailLog.error,
      sentFolder: mailLog.sentFolder,
      sentFolderError: mailLog.sentFolderError,
      attachments: mailLog.attachments,
      createdAt: mailLog.createdAt,
    })
    .from(mailLog)
    .where(eq(mailLog.orderConfirmationId, id))
    .orderBy(desc(mailLog.createdAt));
}

/** Welche dieser Bestätigungen schon erfolgreich per E-Mail hinausgingen, für die Liste */
export async function confirmationsSentByMail(ids: string[]): Promise<Set<string>> {
  const { orderConfirmationId, ok } = schema.mailLog;
  const rows = await db
    .selectDistinct({ id: orderConfirmationId })
    .from(schema.mailLog)
    .where(and(inArray(orderConfirmationId, ids), eq(ok, true)));
  return new Set(rows.map((r) => r.id!));
}
