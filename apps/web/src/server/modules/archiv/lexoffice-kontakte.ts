import { type KommunikationArt, telefonProblem } from "@haben/core";
import { type ImportedContact, type LexContactDetails, type LexContactPerson, type LexofficeSource, mapContact, mapLexContactDetails } from "@haben/import";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { MAX_LIEFERANSCHRIFTEN, vorgewaehlterAnsprechpartner } from "../../../lib/invoice.ts";
import { contactPersonInputSchema, deliveryAddressSchema, importLegacyContactNotes, insertContactPerson } from "../stammdaten/index.ts";
import { storableText } from "./umzug-gemeinsam.ts";
import { addContactWays, contactHistory } from "./umzug-kontaktwege.ts";

/*
 * Kontakte aus Lexware Office beim Abruf (lexoffice.ts): neu anlegen, über den Namen verknüpfen oder ergänzen. Kontaktwege
 * und Ansprechpartner kommen dazu, Leitweg-ID und unsere Lieferantennummer füllen nur ein leeres Feld (#4517). Was in Haben
 * geändert, geleert oder gelöscht wurde, bringt ein weiterer Lauf nicht zurück. Was Haben nicht annimmt, nennt der Abruf in
 * der Liste der fehlgeschlagenen Belege; angelegt ist der Kontakt trotzdem.
 */

/** Kontaktwege über der Höchstzahl je Art stehen in der Notiz, sonst gingen sie mit dem Konto in Lexware Office verloren */
const OVERFLOW_LABELS: Record<KommunikationArt, string> = { email: "Weitere E-Mail-Adresse", telefon: "Weitere Telefonnummer", webseite: "Weitere Webseite" };

const UNREAD = { personen: "Ansprechpartner", bankverbindung: "Bankverbindungen" } as const;

export async function importLexofficeContacts(
  actor: string,
  client: LexofficeSource,
  progress: LexofficeImportProgress,
  signal: AbortSignal,
  save: () => Promise<void>,
) {
  const isKnownPerson = await knownPersons();
  const notes: ContactNote[] = [];
  const unread: Record<keyof typeof UNREAD, string[]> = { personen: [], bankverbindung: [] };
  for await (const source of client.contacts()) {
    // Die Sicherung aus der Web-Oberfläche liest ohne Netz und kennt das Signal nicht: selbst prüfen
    signal.throwIfAborted();
    const raw = storableText(source);
    const contact = mapContact(raw);
    const details = mapLexContactDetails(raw);
    const { id, problems, hint, missing, overflow, morePersons } = await withActor(actor, async (tx) => {
      const contactId = await findOrCreate(tx, contact, progress);
      return { id: contactId, ...(await supplement(tx, actor, contactId, details, isKnownPerson)) };
    });
    // Lexware Office nennt keine Zeit der Notiz
    const text = [details.note, ...overflow.map((way) => `${OVERFLOW_LABELS[way.art]}: ${way.wert}`)].filter(Boolean).join("\n");
    if (text) notes.push({ contactId: id, externalId: contact.lexofficeId, text, createdAt: new Date() });
    // Eigene Notiz: Die Sicherung nennt die Käuferreferenz nicht und kürzte sonst die Notiz aus einem Abruf über die API
    if (details.kaeuferreferenz)
      notes.push({
        contactId: id,
        externalId: `${contact.lexofficeId}/kaeuferreferenz`,
        text: `Käuferreferenz: ${details.kaeuferreferenz}`,
        createdAt: new Date(),
      });
    // Ebenso die Ansprechpartner, die nicht an den Kontakt kommen: Die Sicherung liest Haben noch ohne sie
    if (morePersons.length > 0)
      notes.push({
        contactId: id,
        externalId: `${contact.lexofficeId}/ansprechpartner`,
        text: morePersons.map((p) => `Weiterer Ansprechpartner: ${[p.name, p.email, p.telefon].filter(Boolean).join(", ")}`).join("\n"),
        createdAt: new Date(),
      });
    for (const kind of raw.unreadInBackup ?? []) if (missing[kind]) unread[kind].push(contact.name);
    const failed = (suffix: string, message: string) =>
      progress.failed.push({
        lexofficeId: `lexoffice/contact/${contact.lexofficeId}${suffix}`,
        number: contact.kundennummer ?? contact.lieferantennummer ?? contact.name,
        message,
      });
    if (problems.length > 0) failed("", `Kontakt übernommen, ohne: ${problems.join("; ")}`);
    if (hint) failed("/mail", hint);
    await save();
  }
  if (notes.length > 0) await withActor(actor, (tx) => writeNotes(tx, actor, notes));
  for (const kind of ["personen", "bankverbindung"] as const)
    if (unread[kind].length > 0)
      progress.failed.push({
        lexofficeId: `lexoffice/contacts/${kind}`,
        number: "Kontakte",
        message: `${UNREAD[kind]} stehen in der Sicherung, Haben liest sie dort noch nicht. Trag sie von Hand nach bei: ${unread[kind].join(", ")}`,
      });
}

type ContactNote = Parameters<typeof importLegacyContactNotes>[3][number];

/** Ohne die Notizen von Kontakten, die jemand während des Abrufs gelöscht hat; die übrigen sind bis zum Schreiben vor dem Löschen gesperrt */
async function writeNotes(tx: Tx, actor: string, notes: readonly ContactNote[]): Promise<void> {
  const c = schema.contacts;
  const rows = await tx.select({ id: c.id }).from(c).where(isNotNull(c.lexofficeId)).orderBy(asc(c.id)).for("key share");
  const existing = new Set(rows.map((row) => row.id));
  await importLegacyContactNotes(
    tx,
    actor,
    "lexoffice",
    notes.filter((note) => existing.has(note.contactId)),
  );
}

/**
 * Kontakt aus einem früheren Lauf, sonst ein gleichnamiger ohne ID aus Lexware Office, sonst ein neuer. Ein vorhandener ist bis
 * zum Ende der Transaktion gesperrt, damit der Abruf keine gleichzeitige Änderung überschreibt; wird er gerade gelöscht,
 * wartet die Abfrage und findet ihn nicht mehr. `no key update` wie lockContacts.
 */
async function findOrCreate(tx: Tx, contact: ImportedContact, progress: LexofficeImportProgress): Promise<string> {
  const c = schema.contacts;
  const [known] = await tx.select({ id: c.id }).from(c).where(eq(c.lexofficeId, contact.lexofficeId)).for("no key update");
  if (known) return known.id;
  const [sameName] = await tx
    .select({ id: c.id })
    .from(c)
    .where(and(isNull(c.lexofficeId), sql`lower(${c.name}) = lower(${contact.name})`))
    .limit(1)
    .for("no key update");
  if (sameName) {
    // Rollen nur ergänzen: Lieferant in Lexoffice wird auch hier Lieferant, die Kundenrolle bleibt
    await tx
      .update(c)
      .set({
        lexofficeId: contact.lexofficeId,
        ...(contact.isVendor ? { isSupplier: true, lieferantennummer: sql`coalesce(${c.lieferantennummer}, ${contact.lieferantennummer})` } : {}),
      })
      .where(eq(c.id, sameName.id));
    progress.contactsLinked += 1;
    return sameName.id;
  }
  const { lexofficeId, kundennummer, lieferantennummer, name, adresszusatz, strasse, plz, ort, land, ustId } = contact;
  const [created] = await tx
    .insert(c)
    .values({
      ...{ lexofficeId, kundennummer, lieferantennummer, name, adresszusatz, strasse, plz, ort, land, ustId },
      // Ohne Rolle in Lexoffice gilt der Kontakt wie bisher als Kunde
      isCustomer: contact.isCustomer || !contact.isVendor,
      isSupplier: contact.isVendor,
      // Lieferadressen aus Lexware Office als gespeicherte Lieferanschriften, ohne Vorgabe (#913). Lexware Office gibt keine
      // Form der PLZ und keine Längen vor; nur gültige und höchstens so viele, wie die Liste fasst, sonst scheitert jedes
      // spätere Speichern der Liste und die Übernahme in eine andere Instanz
      lieferanschriften: contact.lieferanschriften.filter((a) => deliveryAddressSchema.safeParse(a).success).slice(0, MAX_LIEFERANSCHRIFTEN),
      archivedAt: contact.archived ? new Date() : null,
    })
    .returning({ id: c.id });
  progress.contacts += 1;
  return created!.id;
}

type IsKnownPerson = (contactId: string, name: string) => boolean;

async function supplement(tx: Tx, actor: string, contactId: string, details: LexContactDetails, isKnownPerson: IsKnownPerson) {
  const { contacts: c, contactPersons: p } = schema;
  const history = await contactHistory(tx, contactId);
  const before = await offerPersonEmail(tx, contactId);
  const persons = await addPersons(tx, actor, contactId, details.persons, isKnownPerson);
  const offerRecipient = { before, after: await offerPersonEmail(tx, contactId) };
  const { problems, hint, overflow } = await addContactWays(tx, contactId, details.ways, history, { offerRecipient, onlyEmpty: true });
  const numberProblems = await fillEmpty(tx, contactId, details, history);
  const [contact] = await tx.select({ iban: c.iban }).from(c).where(eq(c.id, contactId));
  const [person] = await tx.select({ id: p.id }).from(p).where(eq(p.contactId, contactId)).limit(1);
  return {
    problems: [...numberProblems, ...problems, ...persons.problems],
    hint,
    overflow,
    morePersons: persons.more,
    missing: { personen: !person, bankverbindung: !contact!.iban },
  };
}

/** An wen ein neues Angebot geht: E-Mail-Adresse des vorausgewählten Ansprechpartners (rechnungen/mail-empfaenger.ts) */
async function offerPersonEmail(tx: Tx, contactId: string): Promise<string> {
  const p = schema.contactPersons;
  const persons = await tx
    .select({ id: p.id, contactId: p.contactId, isDefault: p.isDefault, deactivated: sql<boolean>`${p.deactivatedAt} is not null`, email: p.email })
    .from(p)
    .where(eq(p.contactId, contactId));
  const chosen = vorgewaehlterAnsprechpartner(persons, contactId);
  return persons.find((person) => person.id === chosen)?.email ?? "";
}

/** Wie im Kontaktformular (contactSchema) */
const MAX_VENDOR_NUMBER = 40;

/** Leitweg-ID und unsere Lieferantennummer nur in ein Feld, das nie gefüllt war: Was jemand in Haben geleert hat, bleibt leer */
async function fillEmpty(tx: Tx, contactId: string, details: LexContactDetails, history: readonly Record<string, unknown>[]): Promise<string[]> {
  const neverFilled = (column: string) => history.every((version) => !version[column]);
  const { leitwegId, unsereLieferantennummer } = details;
  const fillVendorNumber = unsereLieferantennummer !== "" && neverFilled("unsere_lieferantennummer");
  const tooLong = unsereLieferantennummer.length > MAX_VENDOR_NUMBER;
  const values = {
    ...(leitwegId && neverFilled("leitweg_id") ? { leitwegId } : {}),
    ...(fillVendorNumber && !tooLong ? { unsereLieferantennummer } : {}),
  };
  if (Object.keys(values).length > 0) await tx.update(schema.contacts).set(values).where(eq(schema.contacts.id, contactId));
  return fillVendorNumber && tooLong ? [`Unsere Lieferantennummer: höchstens ${MAX_VENDOR_NUMBER} Zeichen`] : [];
}

const personKey = (contactId: string, name: string) => `${contactId} ${name.toLowerCase()}`;

/** Ob es am Kontakt je eine Person dieses Namens gab, auch eine in Haben umbenannte oder gelöschte; das weiß das Audit-Log */
async function knownPersons(): Promise<IsKnownPerson> {
  const a = schema.auditLog;
  const rows = await db
    .selectDistinct({ contactId: sql<string>`${a.newValue} ->> 'contact_id'`, name: sql<string>`${a.newValue} ->> 'name'` })
    .from(a)
    .where(and(eq(a.tableName, "contact_persons"), isNotNull(a.newValue)));
  const known = new Set(rows.map((row) => personKey(row.contactId, row.name)));
  return (contactId, name) => known.has(personKey(contactId, name));
}

/**
 * Ansprechpartner für einen Kontakt, der in Haben noch keine Personen hat; sonst kommen sie als `more` zurück und bleiben
 * unangelegt. Der Hauptansprechpartner steht in Lexware Office auf den Belegen und wird deshalb der Standard (#3880).
 * `problems` ist, was an einer neuen Person fehlt.
 */
async function addPersons(
  tx: Tx,
  actor: string,
  contactId: string,
  persons: readonly LexContactPerson[],
  isKnownPerson: IsKnownPerson,
): Promise<{ problems: string[]; more: LexContactPerson[] }> {
  const p = schema.contactPersons;
  // Gleichnamige sind verschiedene Personen, wenn sich E-Mail oder Telefon unterscheiden; bei gleichen gewinnt der Hauptansprechpartner
  const candidates = persons.filter(({ name }) => !isKnownPerson(contactId, name)).sort((a, b) => Number(a.primary) - Number(b.primary));
  const fresh = [...new Map(candidates.map((person) => [[person.name, person.email, person.telefon].join("\n").toLowerCase(), person])).values()];
  const [existing] = await tx.select({ id: p.id }).from(p).where(eq(p.contactId, contactId)).limit(1);
  if (existing) return { problems: [], more: fresh.sort((a, b) => Number(b.primary) - Number(a.primary)) };
  const defaultPerson = fresh.find((person) => person.primary);
  const problems: string[] = [];
  for (const person of fresh) {
    const { name, email, telefon } = person;
    const emailOk = contactPersonInputSchema.shape.email.safeParse(email).success;
    const telefonOk = telefon === "" || (telefonProblem(telefon) === null && contactPersonInputSchema.shape.telefon.safeParse(telefon).success);
    if (!emailOk) problems.push(`E-Mail-Adresse „${email}“ von ${name}`);
    if (!telefonOk) problems.push(`Telefonnummer „${telefon}“ von ${name}`);
    const input = { name, email: emailOk ? email : "", telefon: telefonOk ? telefon : "", isDefault: person === defaultPerson };
    if (contactPersonInputSchema.safeParse(input).success) await insertContactPerson(tx, actor, contactId, input);
    else problems.push(`Ansprechpartner „${name}“: Name zu lang`);
  }
  return { problems, more: [] };
}
