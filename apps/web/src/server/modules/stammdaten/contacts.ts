import {
  joinEmails,
  MAX_EMAIL_RECIPIENTS,
  normalizeTelefon,
  normalizeUstId,
  PERSONENKONTO_LABEL,
  type PersonenkontoRolle,
  personenkontoProblem,
  skontoProblem,
  skontoStufenSchema,
  sortSkonto,
  splitEmails,
  telefonProblem,
  inCents,
} from "@haben/core";
import { and, asc, desc, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { isUniqueViolation } from "../../errors.ts";
import { assertBankverbindungWaehlbar } from "./bankverbindungen.ts";
import { lieferanschriftenSchema } from "./lieferanschriften.ts";
import { contactSearchFilter } from "./contact-search.ts";
import { assertIban, assertPlz, assertUstId, ContactError } from "./contact-feldpruefung.ts";
import { takeCustomerNumber } from "./customer-numbers.ts";
import { customerNumberLocked } from "./kundennummer-sperre.ts";
import { assertLedgerAccountsFree } from "./reserved-ledger-accounts.ts";

function personenkonto(rolle: PersonenkontoRolle) {
  return z.optional(
    z.nullable(z.number()).superRefine((nr, ctx) => {
      const problem = nr === null ? null : personenkontoProblem(rolle, nr);
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    }),
  );
}

export const contactSchema = z.object({
  kundennummer: z.string().trim().max(40),
  name: z.string().trim().min(1, "Name fehlt").max(200),
  /** Abteilung, c/o, Gebäude oder Stockwerk (#914); fehlt = leer */
  adresszusatz: z.string().trim().max(100).default(""),
  strasse: z.string().trim().max(200),
  plz: z.string().trim().max(10),
  ort: z.string().trim().max(100),
  land: z
    .string()
    .trim()
    .regex(/^[A-Z]{2}$/, "Ländercode wie DE"),
  /** Eine oder mehrere Adressen, durch Komma getrennt (z. B. Rechnungseingang und Freigeber); gespeichert mit „, “ */
  email: z
    .string()
    .trim()
    .max(1000)
    .refine((value) => splitEmails(value).length <= MAX_EMAIL_RECIPIENTS, `Höchstens ${MAX_EMAIL_RECIPIENTS} E-Mail-Adressen`)
    .refine((value) => splitEmails(value).every((v) => z.email().safeParse(v).success), "Keine gültige E-Mail-Adresse")
    .transform((value) => joinEmails(splitEmails(value))),
  /** Fehlt = leer, wie bei Kontakten von vor #322 */
  telefon: z
    .string()
    .default("")
    .superRefine((value, ctx) => {
      const problem = telefonProblem(value);
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    })
    .transform(normalizeTelefon),
  ustId: z.union([
    z.literal(""),
    z
      .string()
      .trim()
      .regex(/^[A-Z]{2}[0-9A-Z+*.]{2,12}$/, "USt-IdNr. hat die Form DE123456789"),
  ]),
  iban: z.union([
    z.literal(""),
    z
      .string()
      .trim()
      .regex(/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/, "IBAN ohne Leerzeichen"),
  ]),
  leitwegId: z.string().trim().max(46, "Leitweg-ID: höchstens 46 Zeichen"),
  /** Unsere Lieferantennummer beim Kunden (#711), im XML Verkäuferkennung BT-29; fehlt = leer */
  unsereLieferantennummer: z.string().trim().max(40, "Unsere Lieferantennummer: höchstens 40 Zeichen").default(""),
  defaultFormat: z.enum(["zugferd", "xrechnung-cii", "xrechnung-ubl"]).nullable(),
  /**
   * Skonto für Rechnungen an diesen Kunden; null = Vorgabe aus den Firmendaten, leer = kein Skonto, fehlt = unverändert.
   * Eine Frist länger als das Zahlungsziel der Rechnung entfällt dort (defaultSkonto).
   */
  skonto: z.optional(z.nullable(skontoStufenSchema)).superRefine((skonto, ctx) => {
    // Ohne Zahlungsziel des Kunden: nur doppelte Fristen und die Reihenfolge der Sätze prüfen
    const problem = skonto ? skontoProblem(skonto, 120) : null;
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  }),
  /** Gespeicherte Lieferanschriften (#913), höchstens eine als Vorgabe; fehlt = unverändert */
  lieferanschriften: z.optional(lieferanschriftenSchema),
  /** Sprache von Rechnungen und Angeboten */
  language: z.enum(["de", "en"]).default("de"),
  /** Rollen; mindestens eine (cleanRoles). Fehlt = Kunde wie bisher */
  isCustomer: z.boolean().default(true),
  isSupplier: z.boolean().default(false),
  lieferantennummer: z.string().trim().max(40).default(""),
  /** DATEV-Personenkonten (#327); null = keins, fehlt = unverändert */
  debitorNr: personenkonto("debitor"),
  kreditorNr: personenkonto("kreditor"),
  /** Stundensatz in Cent für Leistungseinträge (#417); null = keiner, fehlt = unverändert */
  hourlyRateCents: z.optional(
    z.nullable(inCents(z.number().int("Stundensatz in ganzen Cent").min(0, "Stundensatz nicht negativ").max(100_000_00, "Stundensatz: höchstens 100.000 €"))),
  ),
  /** Bankverbindung für neue Rechnungen und Angebote (#1887); null = Standard, fehlt = unverändert */
  bankverbindungId: z.optional(z.nullable(z.uuid())),
});

export type ContactRole = "kunde" | "lieferant";

export type ContactInput = z.input<typeof contactSchema>;
export type Contact = typeof schema.contacts.$inferSelect;

export { ContactError } from "./contact-feldpruefung.ts";

/** Kontakte nach Name; mit role nur Kunden bzw. nur Lieferanten (wer beides ist, steht in beiden) */
export async function listContacts(includeArchived = false, role?: ContactRole, query = ""): Promise<Contact[]> {
  const roleFilter = role === "kunde" ? eq(schema.contacts.isCustomer, true) : role === "lieferant" ? eq(schema.contacts.isSupplier, true) : undefined;
  return db
    .select()
    .from(schema.contacts)
    .where(and(includeArchived ? undefined : isNull(schema.contacts.archivedAt), roleFilter, query ? contactSearchFilter(query, true) : undefined))
    .orderBy(asc(schema.contacts.name));
}

/** Ein Kontakt zur Auswahl in einem Formular (ContactCombobox): mit der Nummer der Rolle, Kunden- oder Lieferantennummer */
export interface ContactChoice {
  id: string;
  name: string;
  ort: string;
  nummer: string | null;
  ustId: string;
  isCustomer: boolean;
  isSupplier: boolean;
  /** Zuletzt in der Rolle verwendet (ISO-Zeitpunkt), für „Zuletzt verwendet“ in der Auswahl; null = nie */
  lastUsed: string | null;
}

/** Ein Zeitpunkt als ISO-Text in UTC, gleich lang und so als Text vergleichbar */
const isoUtc = (column: unknown) => sql<string>`to_char(max(${column}) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/**
 * Wann jeder Kontakt zuletzt in der Rolle verwendet wurde, für „Zuletzt verwendet“ in der Kontaktauswahl: als Kunde das
 * Anlegen der neuesten Rechnung oder des neuesten Angebots, als Lieferant die letzte Änderung eines Belegs, denn den
 * Lieferanten setzt meist erst die Prüfung nach dem Hochladen. Liest die Tabellen von rechnungen und belege; lesen darf
 * jedes Modul (docs/architektur.md, Module im Server).
 */
export async function contactsLastUsed(role: ContactRole): Promise<Map<string, string>> {
  const queries =
    role === "kunde"
      ? [
          db
            .select({ id: schema.invoices.contactId, lastUsed: isoUtc(schema.invoices.createdAt) })
            .from(schema.invoices)
            .where(isNotNull(schema.invoices.contactId))
            .groupBy(schema.invoices.contactId),
          db
            .select({ id: schema.quotes.contactId, lastUsed: isoUtc(schema.quotes.createdAt) })
            .from(schema.quotes)
            .where(isNotNull(schema.quotes.contactId))
            .groupBy(schema.quotes.contactId),
        ]
      : [
          db
            .select({ id: schema.documents.supplierContactId, lastUsed: isoUtc(schema.documents.updatedAt) })
            .from(schema.documents)
            .where(isNotNull(schema.documents.supplierContactId))
            .groupBy(schema.documents.supplierContactId),
        ];
  const lastUsed = new Map<string, string>();
  for (const { id, lastUsed: when } of (await Promise.all(queries)).flat()) {
    if (id && when > (lastUsed.get(id) ?? "")) lastUsed.set(id, when);
  }
  return lastUsed;
}

/**
 * Kontakte (ohne archivierte) zur Auswahl in einem Formular. Bei Lieferanten nur die Lieferanten, wie bisher: Das Formular
 * braucht keine anderen, und der Beleg geht auch an die Steuerberatung. Bei Kunden alle, denn ein gewählter Kontakt, der kein
 * Kunde mehr ist, soll im Feld sichtbar bleiben; die Combobox filtert nach der Rolle. role bestimmt auch, welche Nummer
 * als Nummer gilt.
 */
export async function listContactChoices(role: ContactRole): Promise<ContactChoice[]> {
  const [contacts, lastUsed] = await Promise.all([listContacts(false, role === "lieferant" ? "lieferant" : undefined), contactsLastUsed(role)]);
  return contacts.map((c) => ({
    id: c.id,
    name: c.name,
    ort: c.ort,
    nummer: role === "lieferant" ? c.lieferantennummer : c.kundennummer,
    ustId: c.ustId,
    isCustomer: c.isCustomer,
    isSupplier: c.isSupplier,
    lastUsed: lastUsed.get(c.id) ?? null,
  }));
}

/**
 * Meldung, wenn ein Kontakt in der Rolle nicht gewählt werden kann (Kunde bei Rechnung, Angebot, Vorlage und Textbaustein,
 * Lieferant bei Beleg und Dauerbeleg), sonst null. Das Formular zeigt nur passende Kontakte; geprüft wird hier, weil auch
 * die API und ein veraltetes Formular Kontakte zuordnen. Fehlt der Kontakt, gilt `missing`.
 */
export async function contactRoleProblem(client: Db | Tx, contactId: string, role: ContactRole, missing = "Kontakt nicht gefunden."): Promise<string | null> {
  const [contact] = await client
    .select({ name: schema.contacts.name, isCustomer: schema.contacts.isCustomer, isSupplier: schema.contacts.isSupplier })
    .from(schema.contacts)
    .where(eq(schema.contacts.id, contactId));
  if (!contact) return missing;
  if (role === "kunde" ? contact.isCustomer : contact.isSupplier) return null;
  const label = role === "kunde" ? "Kunde" : "Lieferant";
  return `„${contact.name}“ ist kein ${label}. Setze beim Kontakt den Haken „${label}“, dann lässt er sich hier wählen.`;
}

/** Kontakt mit gleicher USt-IdNr., als Hinweis beim Anlegen oder Ändern (ContactForm) */
export interface UstIdMatch {
  id: string;
  name: string;
  ustId: string;
  isCustomer: boolean;
  isSupplier: boolean;
  archived: boolean;
}

/** Gespeichert ist die Nummer, wie sie eingegeben wurde; verglichen wird wie normalizeUstId (ohne Punkte und Bindestriche, GR als EL) */
const ustIdWieNormalisiert = sql`regexp_replace(regexp_replace(upper(${schema.contacts.ustId}), '[[:space:]./-]', '', 'g'), '^GR', 'EL')`;

/**
 * Kontakte aller Rollen mit derselben USt-IdNr., auch archivierte; excludeId nimmt den Kontakt aus, den das Formular
 * gerade ändert. Der Hinweis soll eine Dublette verhindern, ohne Kontakte still zusammenzuführen. Aus mehr als fünf
 * Treffern bleiben die ersten fünf; wanted (die Rollen des neuen Kontakts) stellt die Kontakte voran, die alle diese
 * Rollen haben, denn nur einen solchen kann man statt eines neuen wählen.
 */
export async function findContactsByUstId(
  ustId: string,
  excludeId?: string,
  wanted: { isCustomer?: boolean; isSupplier?: boolean } = {},
): Promise<UstIdMatch[]> {
  const nummer = normalizeUstId(ustId);
  if (!nummer) return [];
  const rows = await db
    .select({
      id: schema.contacts.id,
      name: schema.contacts.name,
      ustId: schema.contacts.ustId,
      isCustomer: schema.contacts.isCustomer,
      isSupplier: schema.contacts.isSupplier,
      archivedAt: schema.contacts.archivedAt,
    })
    .from(schema.contacts)
    .where(and(sql`${ustIdWieNormalisiert} = ${nummer}`, excludeId ? ne(schema.contacts.id, excludeId) : undefined))
    // Aktive zuerst: Ein archivierter Kontakt darf einen aktiven mit derselben USt-IdNr. nicht verdecken; dann die mit den
    // gewünschten Rollen, damit sie nicht hinter fünf anderen aus der Liste fallen
    .orderBy(
      sql`${schema.contacts.archivedAt} is not null`,
      sql`not (${wanted.isCustomer ? schema.contacts.isCustomer : sql`true`} and ${wanted.isSupplier ? schema.contacts.isSupplier : sql`true`})`,
      asc(schema.contacts.name),
    )
    .limit(5);
  return rows.map(({ archivedAt, ...rest }) => ({ ...rest, archived: archivedAt !== null }));
}

export async function getContact(id: string) {
  const [contact] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, id));
  if (!contact) return null;
  const versions = await db
    .select({ version: schema.contactVersions.version, createdAt: schema.contactVersions.createdAt })
    .from(schema.contactVersions)
    .where(eq(schema.contactVersions.contactId, id))
    .orderBy(desc(schema.contactVersions.version));
  return { contact, versions };
}

function clean(input: ContactInput) {
  const isCustomer = input.isCustomer ?? true;
  const isSupplier = input.isSupplier ?? false;
  if (!isCustomer && !isSupplier) throw new ContactError("Ein Kontakt ist Kunde oder Lieferant oder beides.");
  for (const rolle of ["debitor", "kreditor"] as const) {
    const nr = input[`${rolle}Nr`];
    const problem = nr == null ? null : personenkontoProblem(rolle, nr);
    if (problem) throw new ContactError(problem, { felder: [`${rolle}Nr`] });
  }
  return {
    ...input,
    isCustomer,
    isSupplier,
    lieferantennummer: input.lieferantennummer?.trim() || null,
    kundennummer: input.kundennummer || null,
    email: joinEmails(splitEmails(input.email)),
    telefon: normalizeTelefon(input.telefon ?? ""),
    ustId: input.ustId.replace(/\s/g, "").toUpperCase(),
    iban: input.iban.replace(/\s/g, "").toUpperCase(),
    ...(input.skonto === undefined ? {} : { skonto: input.skonto && sortSkonto(input.skonto) }),
  };
}

export async function createContact(actor: string, input: ContactInput): Promise<Contact> {
  assertPlz(input);
  assertIban(input);
  assertUstId(input);
  return withActor(actor, (tx) => insertContact(tx, input));
}

/**
 * Legt einen Kontakt in der laufenden Transaktion an; auch für den CSV-Import, der alle Zeilen in einer Transaktion anlegt.
 * `id` und `vergeben: false` nur für die Übernahme aus einer anderen Instanz (#488): Ansprechpartner und Textbausteine
 * behalten ihren Kontakt, und ein Kunde ohne Nummer bleibt ohne, wie er dort war.
 */
export async function insertContact(tx: Tx, input: ContactInput, { id, vergeben = true }: { id?: string; vergeben?: boolean } = {}): Promise<Contact> {
  const values = clean(input);
  await assertBankverbindungWaehlbar(tx, values.bankverbindungId);
  // Ohne eigene Nummer vergibt Haben die nächste, wenn in den Einstellungen ein Format steht; nur an Kunden,
  // ein reiner Lieferant hat keine Kundennummer (#224)
  // Eine eigene Nummer geht immer über die Sperre der Firmenzeile, damit keine gleichzeitige Vergabe sie doppelt nimmt
  const kundennummer = values.kundennummer || (vergeben && values.isCustomer) ? await takeCustomerNumber(tx, values.kundennummer) : null;
  await assertLedgerAccountsFree(tx, values, null, personenkontoError);
  const [created] = await samePersonenkonto(tx, () =>
    tx
      .insert(schema.contacts)
      .values({ ...values, kundennummer, ...(id ? { id } : {}) })
      .returning(),
  );
  return created!;
}

const personenkontoError = (message: string, rolle: PersonenkontoRolle) => new ContactError(message, { felder: [`${rolle}Nr`] });

/**
 * Debitor und Kreditor sind eindeutig (Unique-Constraints in contacts). Statt des Fehlers der Datenbank nennt die Meldung
 * den Kontakt, der die Nummer schon hat. Ein Savepoint hält die Transaktion des Aufrufers für die Abfrage benutzbar.
 */
async function samePersonenkonto<T>(tx: Tx, write: () => Promise<T>): Promise<T> {
  try {
    return await tx.transaction(write);
  } catch (error) {
    for (const rolle of ["debitor", "kreditor"] as const) {
      if (!isUniqueViolation(error, `contacts_${rolle}_nr_unique`)) continue;
      const nr = Number(/\((\d+)\)/.exec(String((error as { cause?: { detail?: string } }).cause?.detail))?.[1]);
      const column = rolle === "debitor" ? schema.contacts.debitorNr : schema.contacts.kreditorNr;
      const [owner] = Number.isFinite(nr) ? await tx.select({ name: schema.contacts.name }).from(schema.contacts).where(eq(column, nr)) : [];
      throw new ContactError(`${PERSONENKONTO_LABEL[rolle]} ${nr} hat schon „${owner?.name ?? "einen anderen Kontakt"}“.`, { felder: [`${rolle}Nr`] });
    }
    throw error;
  }
}

/** Änderungen erhöhen per Trigger die Version; alte Stände bleiben in contact_versions. */
export async function updateContact(actor: string, id: string, input: ContactInput): Promise<Contact> {
  return withActor(actor, async (tx) => {
    const values = clean(input);
    const [current] = await tx
      .select({
        kundennummer: schema.contacts.kundennummer,
        plz: schema.contacts.plz,
        land: schema.contacts.land,
        ustId: schema.contacts.ustId,
        iban: schema.contacts.iban,
        debitorNr: schema.contacts.debitorNr,
        kreditorNr: schema.contacts.kreditorNr,
      })
      .from(schema.contacts)
      .where(eq(schema.contacts.id, id));
    if (!current) throw new ContactError("Kontakt nicht gefunden.");
    assertPlz(input, current);
    assertIban(input, current.iban);
    assertUstId(input, current.ustId);
    await assertBankverbindungWaehlbar(tx, values.bankverbindungId);
    if (current.kundennummer !== values.kundennummer && (await customerNumberLocked(tx, id))) {
      throw new ContactError(
        `Die Kundennummer ${current.kundennummer} ist gesperrt, weil festgeschriebene Belege im Nummernkreis dieses Kunden sie in der Nummer tragen.`,
      );
    }
    await assertLedgerAccountsFree(tx, values, current, personenkontoError);
    const [updated] = await samePersonenkonto(tx, () => tx.update(schema.contacts).set(values).where(eq(schema.contacts.id, id)).returning());
    if (!updated) throw new ContactError("Kontakt nicht gefunden.");
    return updated;
  });
}

export async function setContactArchived(actor: string, id: string, archived: boolean) {
  await withActor(actor, (tx) =>
    tx
      .update(schema.contacts)
      .set({ archivedAt: archived ? new Date() : null })
      .where(eq(schema.contacts.id, id)),
  );
}
