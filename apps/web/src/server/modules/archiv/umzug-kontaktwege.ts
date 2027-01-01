import {
  emailText,
  empfaengerFuer,
  joinEmails,
  type KommunikationArt,
  type KommunikationEintrag,
  kontaktwege,
  MAX_KOMMUNIKATION_JE_ART,
  telefonText,
  type Versandart,
} from "@haben/core";
import { eq } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import { kommunikationSchema } from "../stammdaten/index.ts";

/*
 * E-Mail-Adressen, Telefonnummern und Webseiten der Kontakte aus sevDesk (#916) und Lexware Office (#4517), Zuordnung in
 * packages/import. Haben ergänzt nur: Was am Kontakt steht, bleibt mit seinem Zweck, und was dort einmal stand und in
 * Haben geändert oder entfernt wurde, kommt nicht wieder. Das zeigen die früheren Stände in contact_versions.
 * Aus Lexware Office kommen Werte nur in ein Feld, das nie gefüllt war (`onlyEmpty`).
 */

const TYPE_LABELS: Record<KommunikationArt, string> = { email: "E-Mail-Adresse", telefon: "Telefonnummer", webseite: "Webseite" };

/** Frühere und heutige Stände des Kontakts (contact_versions, je Änderung eine Zeile mit der ganzen Kontaktzeile) */
export async function contactHistory(tx: Tx, contactId: string): Promise<Record<string, unknown>[]> {
  const v = schema.contactVersions;
  return (await tx.select({ data: v.data }).from(v).where(eq(v.contactId, contactId))).map((row) => row.data);
}

const keyOf = (e: Pick<KommunikationEintrag, "art" | "wert">) => `${e.art} ${e.wert.toLowerCase()}`;

/** Was am Kontakt steht. Gab es dort noch nie einen Zweck (nur der Text aus einem früheren Umzug), gilt der aus der Quelle. */
function currentWays(contact: { kommunikation: KommunikationEintrag[]; email: string; telefon: string }, incoming: KommunikationEintrag[]) {
  const current = kontaktwege(contact);
  if (contact.kommunikation.length > 0) return [...current];
  return current.map((e) => incoming.find((way) => keyOf(way) === keyOf(e)) ?? e);
}

const isValidMail = (e: KommunikationEintrag) => e.art === "email" && kommunikationSchema.safeParse([e]).success;

/**
 * Ungültige Adressen, die am Kontakt wegfallen, sobald er eine gültige hat: Der Versand lehnt eine Empfängerliste ab, wenn
 * eine Adresse darin ungültig ist. Sie stammen aus früheren Umzügen, das Kontaktformular und die API nehmen sie nicht an.
 */
function invalidMails(current: KommunikationEintrag[], fresh: KommunikationEintrag[]): KommunikationEintrag[] {
  return [...current, ...fresh].some(isValidMail) ? current.filter((e) => e.art === "email" && !isValidMail(e)) : [];
}

/**
 * Hat ein Kontakt nur Rechnungsadressen, bleiben sie Allgemein: Rechnungen gehen auch so dorthin, und Angebote haben einen
 * Empfänger. Zwecke, die schon in Haben stehen, bleiben.
 */
function withOfferRecipient(contact: { kommunikation: KommunikationEintrag[] }, ways: KommunikationEintrag[]): KommunikationEintrag[] {
  const mails = ways.filter((e) => e.art === "email");
  if (contact.kommunikation.some(isValidMail) || mails.some((e) => e.zweck !== "buchhaltung")) return ways;
  return ways.map((e) => (e.art === "email" ? { ...e, zweck: "allgemein" } : e));
}

/** E-Mail-Adresse des vorausgewählten Ansprechpartners vor und nach dem Umzug: An ihn geht ein neues Angebot zuerst, leer = keiner */
export type OfferRecipient = { before: string; after: string };

/**
 * Ergänzt die Kontaktwege eines Kontakts. Gibt zurück, was fehlt und warum, und `hint`, wenn Belege danach an andere
 * Adressen gehen als vorher: Eine zweite allgemeine Adresse bekommt sie mit, auch beim automatischen Versand. Was Haben nicht
 * annimmt, steht nur da, wenn dieser Lauf den Kontakt ergänzt oder dem Kontakt diese Art ganz fehlt: Sonst bliebe der Abruf für
 * immer offen, auch wenn der richtige Wert längst in Haben steht. `overflow` sind neue Werte, die nicht an den Kontakt
 * kommen: gültige über der Höchstzahl je Art und mit `onlyEmpty` alle ungültigen und alle einer Art, die der Kontakt hat oder
 * hatte. Diese Art bleibt dann, wie sie ist, und steht nicht in `problems`.
 */
export async function addContactWays(
  tx: Tx,
  contactId: string,
  ways: readonly KommunikationEintrag[],
  history: readonly Record<string, unknown>[],
  { offerRecipient = { before: "", after: "" }, onlyEmpty = false }: { offerRecipient?: OfferRecipient; onlyEmpty?: boolean } = {},
): Promise<{ problems: string[]; hint: string | null; overflow: KommunikationEintrag[] }> {
  const c = schema.contacts;
  const [contact] = await tx.select({ kommunikation: c.kommunikation, email: c.email, telefon: c.telefon }).from(c).where(eq(c.id, contactId));
  const before = kontaktwege(contact!);
  const earlier = [...before, ...history.flatMap((version) => kontaktwege(version as Parameters<typeof kontaktwege>[0]))];
  const known = new Set(earlier.map(keyOf));
  const isFilled = (art: KommunikationArt) => onlyEmpty && earlier.some((e) => e.art === art);
  const rejected = new Map<string, { art: KommunikationArt; problem: string }>();
  const reject = (way: KommunikationEintrag, reason: string) =>
    rejected.set(keyOf(way), { art: way.art, problem: `${TYPE_LABELS[way.art]} „${way.wert}“: ${reason}` });
  const incoming: KommunikationEintrag[] = [];
  const overflow: KommunikationEintrag[] = [];
  for (const way of ways) {
    const checked = kommunikationSchema.safeParse([way]);
    if (checked.success) incoming.push(...checked.data);
    else {
      reject(way, checked.error.issues[0]!.message);
      if (onlyEmpty && !known.has(keyOf(way))) overflow.push(way);
    }
  }
  const current = onlyEmpty ? before : currentWays(contact!, incoming);
  const fresh = incoming.filter((way) => !known.has(keyOf(way)));
  const invalid = onlyEmpty ? [] : invalidMails(current, fresh);
  for (const way of invalid) reject(way, "ungültig, deshalb am Kontakt entfernt");
  const added = current.filter((way) => !invalid.includes(way));
  for (const way of fresh) {
    if (isFilled(way.art)) overflow.push(way);
    else if (added.filter((e) => e.art === way.art).length < MAX_KOMMUNIKATION_JE_ART) added.push(way);
    else {
      reject(way, `höchstens ${MAX_KOMMUNIKATION_JE_ART} je Kontakt`);
      overflow.push(way);
    }
  }
  const after = isFilled("email") ? added : withOfferRecipient(contact!, added);
  const text = (list: KommunikationEintrag[]) => list.map((e) => `${keyOf(e)} ${e.zweck}`).join("\n");
  const changed = text(after) !== text(before);
  const problems = [...rejected.values()]
    .filter((r) => !isFilled(r.art))
    .filter((r) => changed || contact!.kommunikation.length === 0 || !after.some((e) => e.art === r.art))
    .map((r) => r.problem);
  const hint = recipientHint(before, after, offerRecipient);
  if (!changed) return { problems, hint, overflow };
  await tx
    .update(c)
    .set({ kommunikation: after, email: emailText(after), telefon: telefonText(after) })
    .where(eq(c.id, contactId));
  return { problems, hint, overflow };
}

const DISPATCH_LABELS: Record<Versandart, string> = { rechnung: "Rechnungen", mahnung: "Mahnungen", angebot: "Angebote" };
const listFormat = new Intl.ListFormat("de", { type: "conjunction" });

/** Belege, die jetzt an andere Adressen gehen; Arten mit demselben Wechsel in einem Satz */
function recipientHint(before: KommunikationEintrag[], after: KommunikationEintrag[], offer: OfferRecipient): string | null {
  const changes = new Map<string, string[]>();
  for (const versand of Object.keys(DISPATCH_LABELS) as Versandart[]) {
    const recipients = (ways: KommunikationEintrag[], person: string) => (versand === "angebot" && person ? [person] : empfaengerFuer(ways, versand));
    const [old, now] = [recipients(before, offer.before), recipients(after, offer.after)];
    if (joinEmails(old).toLowerCase() === joinEmails(now).toLowerCase() || (old.length === 0 && now.length < 2)) continue;
    const previous = old.length > 0 ? ` statt an ${joinEmails(old)}` : "";
    // Fällt die einzige passende Adresse als ungültig weg, bleibt kein Empfänger
    const change = now.length > 0 ? `gehen an ${joinEmails(now)}${previous}.` : `haben keinen Empfänger mehr, bisher ${joinEmails(old)}.`;
    changes.set(change, [...(changes.get(change) ?? []), DISPATCH_LABELS[versand]]);
  }
  if (changes.size === 0) return null;
  const byPerson = offer.before !== offer.after && [...changes.values()].flat().includes(DISPATCH_LABELS.angebot);
  const sentences = [...changes].map(([change, labels]) => `${listFormat.format(labels)} ${change}`);
  return `${sentences.join(" ")} Passt das nicht, ändere am Kontakt den Zweck der Adressen${byPerson ? " oder den Ansprechpartner" : ""}.`;
}
