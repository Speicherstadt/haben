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
import {
  mapSevContactWays,
  SEV_WAY_TYPES,
  SevdeskApiError,
  type SevCommunicationWay,
  type SevdeskClient,
  type SevWayType,
  sevWaysByContact,
} from "@haben/import";
import { eq } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { kommunikationSchema } from "../stammdaten/index.ts";

/*
 * E-Mail-Adressen, Telefonnummern und Webseiten der Kontakte aus sevDesk (#916), Zuordnung in kontaktwege.ts
 * (packages/import). Haben ergänzt nur: Was am Kontakt steht, bleibt mit seinem Zweck, und was dort einmal stand und in
 * Haben geändert oder entfernt wurde, kommt nicht wieder. Das zeigen die früheren Stände in contact_versions.
 */

const TYPE_LABELS: Record<KommunikationArt, string> = { email: "E-Mail-Adresse", telefon: "Telefonnummer", webseite: "Webseite" };

/** Alle Kontaktwege je Kontakt. Eine Sicherung aus einem älteren Skript enthält nur die E-Mail-Adressen; den Rest nennt der Abruf. */
export async function loadSevdeskContactWays(client: SevdeskClient, progress: LexofficeImportProgress): Promise<Map<string, SevCommunicationWay[]>> {
  const lists: (SevCommunicationWay[] | null)[] = [];
  for (const type of SEV_WAY_TYPES) lists.push(await loadType(client, type));
  if (lists.includes(null))
    progress.failed.push({
      lexofficeId: "sevdesk/communicationway",
      number: "Kontakte",
      message: "Der Sicherung fehlen Telefonnummern und Webseiten. Kopiere das Skript neu, sichere noch einmal und lade alle Teile hoch.",
    });
  return sevWaysByContact(lists.flatMap((list) => list ?? []));
}

/** null, wenn die Anfrage nicht in der Sicherung steht (410 von wiedergabeFetch); die E-Mail-Adressen enthält jede */
async function loadType(client: SevdeskClient, type: SevWayType): Promise<SevCommunicationWay[] | null> {
  const ways: SevCommunicationWay[] = [];
  try {
    for await (const way of client.communicationWays(type)) ways.push(way);
  } catch (error) {
    if (type !== "EMAIL" && error instanceof SevdeskApiError && error.status === 410) return null;
    throw error;
  }
  return ways;
}

/** Frühere und heutige Stände des Kontakts (contact_versions, je Änderung eine Zeile mit der ganzen Kontaktzeile) */
export async function contactHistory(tx: Tx, contactId: string): Promise<Record<string, unknown>[]> {
  const v = schema.contactVersions;
  return (await tx.select({ data: v.data }).from(v).where(eq(v.contactId, contactId))).map((row) => row.data);
}

const keyOf = (e: Pick<KommunikationEintrag, "art" | "wert">) => `${e.art} ${e.wert.toLowerCase()}`;

/** Was am Kontakt steht. Gab es dort noch nie einen Zweck (nur der Text aus einem früheren Umzug), gilt der aus sevDesk. */
function currentWays(contact: { kommunikation: KommunikationEintrag[]; email: string; telefon: string }, incoming: KommunikationEintrag[]) {
  const current = kontaktwege(contact);
  if (contact.kommunikation.length > 0) return [...current];
  return current.map((e) => incoming.find((way) => keyOf(way) === keyOf(e)) ?? e);
}

/**
 * Ungültige Adressen im alten E-Mail-Feld, das frühere Umzüge ungeprüft füllten. Kommt eine gültige aus sevDesk dazu,
 * ersetzt sie diese: Der Versand lehnt eine Empfängerliste ab, sobald eine Adresse darin ungültig ist.
 */
function replacedMails(contact: { kommunikation: KommunikationEintrag[] }, current: KommunikationEintrag[], fresh: KommunikationEintrag[]) {
  if (contact.kommunikation.length > 0 || !fresh.some((e) => e.art === "email")) return [];
  return current.filter((e) => e.art === "email" && !kommunikationSchema.safeParse([e]).success);
}

/**
 * Hat ein Kontakt nur Rechnungsadressen, bleiben sie Allgemein: Rechnungen gehen auch so dorthin, und Angebote haben einen
 * Empfänger. Zwecke, die schon in Haben stehen, bleiben.
 */
function withOfferRecipient(contact: { kommunikation: KommunikationEintrag[] }, ways: KommunikationEintrag[]): KommunikationEintrag[] {
  const mails = ways.filter((e) => e.art === "email");
  if (contact.kommunikation.some((e) => e.art === "email") || mails.some((e) => e.zweck !== "buchhaltung")) return ways;
  return ways.map((e) => (e.art === "email" ? { ...e, zweck: "allgemein" } : e));
}

/**
 * Ergänzt die Kontaktwege eines Kontakts. Gibt zurück, was fehlt und warum, und `hint`, wenn Belege danach an andere
 * Adressen gehen als vorher: Eine zweite allgemeine Adresse bekommt sie mit, auch beim automatischen Versand. Was Haben nicht
 * annimmt, steht nur da, wenn dieser Lauf den Kontakt ergänzt oder dem Kontakt diese Art ganz fehlt: Sonst bliebe der Abruf für
 * immer offen, auch wenn der richtige Wert längst in Haben steht.
 */
export async function addSevdeskContactWays(
  tx: Tx,
  contactId: string,
  ways: readonly SevCommunicationWay[],
  history: readonly Record<string, unknown>[],
): Promise<{ problems: string[]; hint: string | null }> {
  const c = schema.contacts;
  const [contact] = await tx.select({ kommunikation: c.kommunikation, email: c.email, telefon: c.telefon }).from(c).where(eq(c.id, contactId));
  const rejected = new Map<string, { art: KommunikationArt; problem: string }>();
  const reject = (way: KommunikationEintrag, reason: string) =>
    rejected.set(keyOf(way), { art: way.art, problem: `${TYPE_LABELS[way.art]} „${way.wert}“: ${reason}` });
  const incoming: KommunikationEintrag[] = [];
  for (const way of mapSevContactWays(ways)) {
    const checked = kommunikationSchema.safeParse([way]);
    if (checked.success) incoming.push(...checked.data);
    else reject(way, checked.error.issues[0]!.message);
  }
  const before = kontaktwege(contact!);
  const current = currentWays(contact!, incoming);
  const known = new Set(history.flatMap((version) => kontaktwege(version as Parameters<typeof kontaktwege>[0]).map(keyOf)));
  const fresh = incoming.filter((way) => !known.has(keyOf(way)));
  const replaced = replacedMails(contact!, current, fresh);
  for (const way of replaced) reject(way, "ungültig und durch die Adressen aus sevDesk ersetzt");
  const added = current.filter((way) => !replaced.includes(way));
  for (const way of fresh) {
    if (added.filter((e) => e.art === way.art).length < MAX_KOMMUNIKATION_JE_ART) added.push(way);
    else reject(way, `höchstens ${MAX_KOMMUNIKATION_JE_ART} je Kontakt`);
  }
  const after = withOfferRecipient(contact!, added);
  const text = (list: KommunikationEintrag[]) => list.map((e) => `${keyOf(e)} ${e.zweck}`).join("\n");
  const changed = text(after) !== text(before);
  const problems = [...rejected.values()]
    .filter((r) => changed || contact!.kommunikation.length === 0 || !after.some((e) => e.art === r.art))
    .map((r) => r.problem);
  if (!changed) return { problems, hint: null };
  await tx
    .update(c)
    .set({ kommunikation: after, email: emailText(after), telefon: telefonText(after) })
    .where(eq(c.id, contactId));
  return { problems, hint: recipientHint(before, after) };
}

const DISPATCH_LABELS: Record<Versandart, string> = { rechnung: "Rechnungen", mahnung: "Mahnungen", angebot: "Angebote" };
const listFormat = new Intl.ListFormat("de", { type: "conjunction" });

/** Belege, die jetzt an andere Adressen gehen; Arten mit demselben Wechsel in einem Satz */
function recipientHint(before: KommunikationEintrag[], after: KommunikationEintrag[]): string | null {
  const changes = new Map<string, string[]>();
  for (const versand of Object.keys(DISPATCH_LABELS) as Versandart[]) {
    const [old, now] = [empfaengerFuer(before, versand), empfaengerFuer(after, versand)];
    if (joinEmails(old).toLowerCase() === joinEmails(now).toLowerCase() || (old.length === 0 && now.length < 2)) continue;
    const change = `gehen an ${joinEmails(now)}${old.length > 0 ? ` statt an ${joinEmails(old)}` : ""}.`;
    changes.set(change, [...(changes.get(change) ?? []), DISPATCH_LABELS[versand]]);
  }
  if (changes.size === 0) return null;
  const sentences = [...changes].map(([change, labels]) => `${listFormat.format(labels)} ${change}`);
  return `${sentences.join(" ")} Passt das nicht, ändere am Kontakt den Zweck der Adressen.`;
}
