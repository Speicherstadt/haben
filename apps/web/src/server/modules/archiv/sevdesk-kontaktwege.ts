import {
  emailText,
  empfaengerFuer,
  joinEmails,
  type KommunikationArt,
  type KommunikationEintrag,
  kontaktwege,
  MAX_KOMMUNIKATION_JE_ART,
  telefonText,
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
 * Ergänzt die Kontaktwege eines Kontakts. Gibt zurück, was fehlt und warum, und `hint`, wenn Rechnungen danach an andere
 * Adressen gehen als vorher: Eine zweite allgemeine Adresse bekommt sie mit, auch beim automatischen Versand.
 */
export async function addSevdeskContactWays(
  tx: Tx,
  contactId: string,
  ways: readonly SevCommunicationWay[],
  history: readonly Record<string, unknown>[],
): Promise<{ problems: string[]; hint: string | null }> {
  const c = schema.contacts;
  const [contact] = await tx.select({ kommunikation: c.kommunikation, email: c.email, telefon: c.telefon }).from(c).where(eq(c.id, contactId));
  const problems: string[] = [];
  const incoming: KommunikationEintrag[] = [];
  for (const way of mapSevContactWays(ways)) {
    const checked = kommunikationSchema.safeParse([way]);
    if (checked.success) incoming.push(...checked.data);
    else problems.push(`${TYPE_LABELS[way.art]} „${way.wert}“: ${checked.error.issues[0]!.message}`);
  }
  const before = kontaktwege(contact!);
  const after = currentWays(contact!, incoming);
  const known = new Set(history.flatMap((version) => kontaktwege(version as Parameters<typeof kontaktwege>[0]).map(keyOf)));
  for (const way of incoming) {
    if (known.has(keyOf(way))) continue;
    if (after.filter((e) => e.art === way.art).length < MAX_KOMMUNIKATION_JE_ART) after.push(way);
    else problems.push(`${TYPE_LABELS[way.art]} „${way.wert}“: höchstens ${MAX_KOMMUNIKATION_JE_ART} je Kontakt`);
  }
  const text = (list: KommunikationEintrag[]) => list.map((e) => `${keyOf(e)} ${e.zweck}`).join("\n");
  if (text(after) === text(before)) return { problems, hint: null };
  await tx
    .update(c)
    .set({ kommunikation: after, email: emailText(after), telefon: telefonText(after) })
    .where(eq(c.id, contactId));
  return { problems, hint: recipientHint(empfaengerFuer(before, "rechnung"), empfaengerFuer(after, "rechnung")) };
}

function recipientHint(before: string[], after: string[]): string | null {
  const same = joinEmails(before).toLowerCase() === joinEmails(after).toLowerCase();
  if (same || (before.length === 0 && after.length < 2)) return null;
  const instead = before.length > 0 ? ` statt an ${joinEmails(before)}` : "";
  return `Rechnungen gehen an ${joinEmails(after)}${instead}. Passt das nicht, ändere am Kontakt den Zweck der Adressen.`;
}
