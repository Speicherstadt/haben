import { vividIban, vividZugangAbgelehnt } from "@haben/import";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { abrufLaeuft, SCHON_IM_ABRUF } from "./abruf-sperre.ts";
import { accountForIban } from "./accounts.ts";
import { BankError } from "./bank-error.ts";
import { zustimmungenBeenden } from "./eb-verbindungen.ts";
import { kontenOhneAbruf } from "./konto-stilllegen.ts";
import { accountFetchFrom, ersterAbruf, fremdwaehrung, kontenUebernehmen, neuAngelegt, verbindungenSperren } from "./konto-uebernahme.ts";
import { type VividErgebnis, vividAbrufen, vividClientFor } from "./vivid-abruf.ts";
import { uebernommeneVormerkungenLoeschen, verwaisteVormerkungenLoeschen } from "./vormerkungen.ts";
import { encrypt } from "../../crypto.ts";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import type { BankConnectionAccount } from "../../db/schema.ts";
import { fehlertext } from "../../fehlertext.ts";
import { today as todayInGermany } from "../../today.ts";
import { vividSchluesselFehler } from "../../../lib/vivid-schluessel.ts";

/*
 * Kontoabruf über die Vivid Business API (#1393), Verbinden: Schlüssel prüfen, Konten über die IBAN zuordnen, Schlüssel
 * verschlüsselt speichern und gleich den ersten Abruf starten.
 */

export const vividVerbindenSchema = z.object({
  apiKey: z
    .string()
    .trim()
    .max(500)
    .refine((k) => vividSchluesselFehler(k) === null, { error: (issue) => vividSchluesselFehler(String(issue.input)) ?? undefined }),
  /** Erster Abruf neuer Konten ab diesem Tag; fehlt = ab Jahresbeginn */
  fetchFrom: z.iso.date().nullish(),
});

/**
 * Legt die Verbindung an und ordnet die Konten in Euro über die IBAN zu (fehlende werden angelegt). Ein neuer Schlüssel
 * für dieselben Konten löst den alten ab und übernimmt dessen Abrufstand; Konten, die bisher Enable Banking oder FinTS
 * abruft, gehen auf Vivid über.
 */
export async function vividVerbinden(actor: string, input: z.input<typeof vividVerbindenSchema>, now = new Date()): Promise<VividErgebnis> {
  const today = todayInGermany(now);
  const data = vividVerbindenSchema.parse(input);
  if (data.fetchFrom && data.fetchFrom > today) throw new BankError("Der Abruf kann nicht in der Zukunft beginnen.");
  const api = vividClientFor(data.apiKey);
  let konten;
  try {
    await api.ping();
    konten = (await api.accounts()).filter((k) => k.state !== "closed");
    // Das Recht für Umsätze vor der Übernahme prüfen: Sonst endete eine laufende Verbindung über Enable Banking oder FinTS,
    // und der erste Abruf scheiterte. Die Rechte gelten je Schlüssel, ein Konto reicht
    if (konten[0]) await api.transactions(konten[0].id);
  } catch (error) {
    // Nur eine Ablehnung liegt am Schlüssel und steht im Dialog an seinem Feld, ein Ausfall von Vivid nicht
    if (vividZugangAbgelehnt(error)) throw new BankError(`Vivid hat den Schlüssel nicht angenommen: ${fehlertext(error)}`, { felder: ["apiKey"] });
    throw new BankError(`Haben konnte den Schlüssel nicht prüfen: ${fehlertext(error)}`);
  }
  const euro = konten.filter((k) => (k.currency || "EUR") === "EUR");
  const fremd = konten.filter((k) => (k.currency || "EUR") !== "EUR").map((k) => k.currency!);
  const abrufbar = euro.flatMap((k) => {
    const iban = vividIban(k);
    return iban ? [{ konto: k, iban }] : [];
  });
  if (abrufbar.length === 0) {
    throw new BankError(
      konten.length === 0
        ? "Vivid nennt für diesen Schlüssel kein Konto. Darf die Person, die ihn angelegt hat, die Konten in der App sehen?"
        : "Vivid nennt kein Konto in Euro mit IBAN.",
    );
  }
  const neu: string[] = [];
  const { id, beenden, einleitung } = await withActor(actor, async (tx) => {
    await verbindungenSperren(tx);
    // Nur frühere Vivid-Verbindungen: Enable Banking und FinTS schreiben andere Tage und Zwecke
    const vorherige = (await tx.select({ accounts: schema.vividConnections.accounts }).from(schema.vividConnections)).flatMap((c) => c.accounts);
    const accounts: BankConnectionAccount[] = [];
    for (const { konto, iban } of abrufbar) {
      const [bekannt] = await tx.select({ id: schema.bankAccounts.id }).from(schema.bankAccounts).where(eq(schema.bankAccounts.iban, iban));
      const bankAccount = await accountForIban(tx, iban, `Vivid${konto.name ? ` ${konto.name}` : ""} …${iban.slice(-4)}`.slice(0, 100));
      if (!bekannt) neu.push(bankAccount.name);
      const vorher = vorherige.find((a) => a.bankAccountId === bankAccount.id && a.uid === konto.id);
      accounts.push({
        uid: konto.id,
        iban,
        name: bankAccount.name,
        bankAccountId: bankAccount.id,
        syncedTo: vorher?.syncedTo ?? null,
        ...accountFetchFrom(vorher, data.fetchFrom ?? null),
      });
    }
    const beenden = await kontenUebernehmen(tx, new Set(accounts.map((a) => a.bankAccountId)));
    const [row] = await tx
      .insert(schema.vividConnections)
      .values({ ciphertext: encrypt(Buffer.from(data.apiKey, "utf8")), accounts })
      .returning({ id: schema.vividConnections.id });
    await uebernommeneVormerkungenLoeschen(tx, accounts, vorherige);
    const abgeloest = accounts.some((a) => vorherige.some((v) => v.bankAccountId === a.bankAccountId));
    return { id: row!.id, beenden, einleitung: abgeloest ? "Vivid-Zugang geändert" : "Vivid verbunden" };
  });
  await zustimmungenBeenden(beenden);
  const ergebnis = abrufLaeuft(id)
    ? { ok: true, meldung: `${einleitung}. ${SCHON_IM_ABRUF}`, hinweise: [], neu: 0 }
    : await ersterAbruf(
        schema.vividConnections,
        id,
        () => vividAbrufen(actor, id, now, einleitung),
        (e) => e.ok,
      );
  const ohneIban = euro.length - abrufbar.length;
  return {
    ...ergebnis,
    hinweise: [
      ...[neuAngelegt(neu), ohneIban > 0 ? `${ohneIban} Konten ohne IBAN ruft Haben nicht ab.` : null, fremdwaehrung(fremd)].filter(
        (h): h is string => h !== null,
      ),
      ...ergebnis.hinweise,
    ],
  };
}

/** Verbindungen für die Seite Verbindungen, ohne Schlüssel */
export async function listVividConnections() {
  const rows = await db
    .select({
      id: schema.vividConnections.id,
      status: schema.vividConnections.status,
      accounts: schema.vividConnections.accounts,
      lastSyncAt: schema.vividConnections.lastSyncAt,
      lastError: schema.vividConnections.lastError,
      createdAt: schema.vividConnections.createdAt,
    })
    .from(schema.vividConnections)
    .orderBy(desc(schema.vividConnections.createdAt));
  const known = await db.select({ id: schema.bankAccounts.id, name: schema.bankAccounts.name }).from(schema.bankAccounts);
  const names = new Map(known.map((a) => [a.id, a.name]));
  const ohneAbruf = await kontenOhneAbruf();
  return rows.map((r) => ({
    ...r,
    accounts: r.accounts.map((a) => ({ ...a, name: names.get(a.bankAccountId) ?? a.name, ohneAbruf: ohneAbruf.has(a.bankAccountId) })),
    lastSyncAt: r.lastSyncAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

/** Trennt eine Vivid-Verbindung: Der Schlüssel wird gelöscht, die Umsätze bleiben. In Vivid gilt er weiter, bis man ihn dort löscht. */
export async function removeVividConnection(actor: string, id: string): Promise<void> {
  await withActor(actor, async (tx) => {
    const [row] = await tx.delete(schema.vividConnections).where(eq(schema.vividConnections.id, id)).returning({ id: schema.vividConnections.id });
    if (!row) throw new BankError("Verbindung nicht gefunden.");
    await verwaisteVormerkungenLoeschen(tx);
  });
}
