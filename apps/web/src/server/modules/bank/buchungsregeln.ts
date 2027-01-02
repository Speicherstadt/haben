import {
  buchungsregelBeschreibung,
  buchungsregelVorschlag as kernVorschlag,
  type Buchungsregel,
  type BuchungsregelBedingung,
  BUCHUNGSREGEL_FELDER,
  BUCHUNGSREGEL_OPERATOREN,
  type DirektKategorie,
  direktKategorienFuerKonto,
  istBetragsOperator,
  istTextOperator,
  kategorieAnzeige,
  kategorieFehler,
  kategorienMitKonto,
  sphaerenAktiv,
  type BasisPoints,
  type DirectSuggestion,
  type KategorieAngabe,
  type Kontenrahmen,
  type MatchTransaction,
} from "@haben/core";
import { and, asc, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { listOwnAccounts, loadOwnAccount, ownAccountsOverview } from "../eigene-konten/index.ts";
import { loadCompany } from "../stammdaten/index.ts";

/*
 * Eigene Buchungsregeln für Zahlungen (#4497): anlegen, ändern, sortieren, aktivieren und löschen. Die Regeln schlagen
 * im Bankabgleich nur vor; gebucht wird erst nach dem Bestätigen. Die Reihenfolge ist die Priorität, die erste passende
 * und buchbare Regel gewinnt.
 */

export class BuchungsregelError extends UserError {}

export interface BuchungsregelEingabe {
  id?: string;
  aktiv: boolean;
  alleBedingungen: boolean;
  alleKonten: boolean;
  kontoIds: string[];
  bedingungen: BuchungsregelBedingung[];
  kategorie: string;
  steuersatz: BasisPoints;
  ownAccountId?: string | null;
}

/** Ein Konto, für das eine Regel gelten kann; private, ausgeschlossene und stillgelegte Konten fehlen */
export interface BuchungsregelKonto {
  id: string;
  name: string;
  purpose: string;
}

export interface BuchungsregelAnzeige {
  id: string;
  position: number;
  aktiv: boolean;
  alleBedingungen: boolean;
  alleKonten: boolean;
  kontoIds: string[];
  bedingungen: BuchungsregelBedingung[];
  kategorie: DirektKategorie;
  steuersatz: BasisPoints;
  ownAccountId: string | null;
  beschreibung: string;
  zielText: string;
}

export interface BuchungsregelnUebersicht {
  regeln: BuchungsregelAnzeige[];
  konten: BuchungsregelKonto[];
  kategorien: ReturnType<typeof kategorienMitKonto>;
  ownAccounts: Awaited<ReturnType<typeof ownAccountsOverview>>["accounts"];
  kleinunternehmer: boolean;
  kontenrahmen: Kontenrahmen;
}

/** Konten, für die sich eine Regel einrichten lässt: buchbar, nicht privat, nicht ausgeschlossen, nicht stillgelegt */
export async function listBuchungsregelKonten(): Promise<BuchungsregelKonto[]> {
  return db
    .select({ id: schema.bankAccounts.id, name: schema.bankAccounts.name, purpose: schema.bankAccounts.purpose })
    .from(schema.bankAccounts)
    .where(and(isNull(schema.bankAccounts.excludedAt), isNull(schema.bankAccounts.closedOn), ne(schema.bankAccounts.purpose, "privat")))
    .orderBy(asc(schema.bankAccounts.name));
}

const bedingungProblem = (bedingung: BuchungsregelBedingung): string | null => {
  if (!(BUCHUNGSREGEL_FELDER as readonly string[]).includes(bedingung.feld)) return "Unbekanntes Feld.";
  if (!(BUCHUNGSREGEL_OPERATOREN as readonly string[]).includes(bedingung.operator)) return "Unbekannter Vergleich.";
  if (bedingung.feld === "betrag") {
    if (!istBetragsOperator(bedingung.operator)) return "Dieser Vergleich gehört nicht zum Betrag.";
    if (!Number.isInteger(bedingung.betrag)) return "Bitte einen Betrag angeben.";
    return null;
  }
  if (!istTextOperator(bedingung.operator)) return "Dieser Vergleich gehört nicht zum Text.";
  if (!bedingung.text?.trim()) return "Bitte einen Text angeben.";
  if (bedingung.text.trim().length > 200) return "Der Text ist zu lang (höchstens 200 Zeichen).";
  return null;
};

/** Prüft eine Regel und löst ihr Ziel auf; die Meldung nennt den ersten Fehler in Klartext */
async function pruefeEingabe(tx: Tx, eingabe: BuchungsregelEingabe) {
  const company = await loadCompany(tx);
  if (eingabe.bedingungen.length === 0) throw new BuchungsregelError("Bitte mindestens eine Bedingung angeben.");
  if (eingabe.bedingungen.length > 20) throw new BuchungsregelError("Mehr als 20 Bedingungen je Regel gehen nicht.");
  for (const bedingung of eingabe.bedingungen) {
    const problem = bedingungProblem(bedingung);
    if (problem) throw new BuchungsregelError(problem);
  }
  if (eingabe.kategorie === "steuerfrei")
    throw new BuchungsregelError("Steuerfreie Erlöse brauchen Befreiungsvorschrift, Leistungstag und Vollzahlung; dafür gibt es noch keine Regel.");
  const ownAccount = eingabe.ownAccountId ? await loadOwnAccount(tx, eingabe.ownAccountId) : null;
  if (eingabe.ownAccountId && !ownAccount) throw new BuchungsregelError("Das gewählte eigene Konto gibt es nicht mehr.");
  if (ownAccount?.archivedAt) throw new BuchungsregelError("Das gewählte eigene Konto ist archiviert.");
  if (ownAccount && ownAccount.kontenrahmen !== company.kontenrahmen)
    throw new BuchungsregelError("Das gewählte eigene Konto gehört zu einem anderen Kontenrahmen.");
  const ziel: KategorieAngabe = {
    kategorie: eingabe.kategorie as DirektKategorie,
    steuersatz: eingabe.steuersatz,
    ...(ownAccount ? { ownAccount: { id: ownAccount.id, account: ownAccount.account, name: ownAccount.name, parentCategory: ownAccount.parentCategory } } : {}),
  };
  const zielProblem = kategorieFehler(ziel, company.kleinunternehmer);
  if (zielProblem) throw new BuchungsregelError(zielProblem);
  const kontoIds = eingabe.alleKonten ? [] : [...new Set(eingabe.kontoIds)];
  if (!eingabe.alleKonten) {
    if (kontoIds.length === 0) throw new BuchungsregelError("Bitte mindestens ein Konto wählen oder die Regel für alle Konten anlegen.");
    const konten = await tx
      .select({ id: schema.bankAccounts.id, name: schema.bankAccounts.name, purpose: schema.bankAccounts.purpose })
      .from(schema.bankAccounts)
      .where(inArray(schema.bankAccounts.id, kontoIds));
    const nachId = new Map(konten.map((konto) => [konto.id, konto]));
    for (const id of kontoIds) {
      const konto = nachId.get(id);
      if (!konto) throw new BuchungsregelError("Ein gewähltes Konto gibt es nicht mehr.");
      if (konto.purpose === "privat") throw new BuchungsregelError(`Das Konto ${konto.name} ist privat; dort gelten keine Buchungsregeln.`);
      const [gesperrt] = await tx
        .select({ id: schema.bankAccounts.id })
        .from(schema.bankAccounts)
        .where(and(eq(schema.bankAccounts.id, id), sql`(${schema.bankAccounts.excludedAt} is not null or ${schema.bankAccounts.closedOn} is not null)`));
      if (gesperrt) throw new BuchungsregelError(`Das Konto ${konto.name} ist ausgeschlossen oder stillgelegt.`);
    }
  }
  return { ziel, ownAccountId: ownAccount?.id ?? null, kontoIds };
}

/** Eine Regel anlegen oder ändern; die Position bleibt beim Ändern erhalten */
export async function speichereBuchungsregel(actor: string, eingabe: BuchungsregelEingabe): Promise<string> {
  return withActor(actor, async (tx) => {
    const { ziel, ownAccountId, kontoIds } = await pruefeEingabe(tx, eingabe);
    const werte = {
      enabled: eingabe.aktiv,
      matchAll: eingabe.alleBedingungen,
      allAccounts: eingabe.alleKonten,
      category: ziel.kategorie,
      taxRate: ziel.steuersatz,
      ownAccountId,
      conditions: eingabe.bedingungen,
      updatedAt: new Date(),
    };
    if (eingabe.id) {
      const [vorhanden] = await tx.select({ id: schema.bookingRules.id }).from(schema.bookingRules).where(eq(schema.bookingRules.id, eingabe.id));
      if (!vorhanden) throw new BuchungsregelError("Die Regel gibt es nicht mehr.");
      await tx.update(schema.bookingRules).set(werte).where(eq(schema.bookingRules.id, eingabe.id));
      await tx.delete(schema.bookingRuleAccounts).where(eq(schema.bookingRuleAccounts.ruleId, eingabe.id));
      if (!eingabe.alleKonten) await tx.insert(schema.bookingRuleAccounts).values(kontoIds.map((bankAccountId) => ({ ruleId: eingabe.id!, bankAccountId })));
      return eingabe.id;
    }
    const [naechste] = await tx.select({ position: sql<number>`coalesce(max(${schema.bookingRules.position}), -1)::int + 1` }).from(schema.bookingRules);
    const [created] = await tx
      .insert(schema.bookingRules)
      .values({ ...werte, position: naechste?.position ?? 0, createdBy: actor })
      .returning({ id: schema.bookingRules.id });
    const id = created!.id;
    if (!eingabe.alleKonten) await tx.insert(schema.bookingRuleAccounts).values(kontoIds.map((bankAccountId) => ({ ruleId: id, bankAccountId })));
    return id;
  });
}

/** Eine Regel ein- oder ausschalten; die Position bleibt */
export async function setzeBuchungsregelAktiv(actor: string, id: string, aktiv: boolean): Promise<void> {
  await withActor(actor, async (tx) => {
    const [geaendert] = await tx
      .update(schema.bookingRules)
      .set({ enabled: aktiv, updatedAt: new Date() })
      .where(eq(schema.bookingRules.id, id))
      .returning({ id: schema.bookingRules.id });
    if (!geaendert) throw new BuchungsregelError("Die Regel gibt es nicht mehr.");
  });
}

/** Eine Regel als Kopie am Ende der Liste anlegen; Bedingungen, Ziel und Kontengeltung gehen mit */
export async function dupliziereBuchungsregel(actor: string, id: string): Promise<string> {
  return withActor(actor, async (tx) => {
    const [original] = await tx.select().from(schema.bookingRules).where(eq(schema.bookingRules.id, id)).for("update");
    if (!original) throw new BuchungsregelError("Die Regel gibt es nicht mehr.");
    const position = original.position + 1;
    await tx
      .update(schema.bookingRules)
      .set({ position: sql`${schema.bookingRules.position} + 1`, updatedAt: new Date() })
      .where(gte(schema.bookingRules.position, position));
    const [created] = await tx
      .insert(schema.bookingRules)
      .values({
        position,
        enabled: original.enabled,
        matchAll: original.matchAll,
        allAccounts: original.allAccounts,
        category: original.category,
        taxRate: original.taxRate,
        ownAccountId: original.ownAccountId,
        conditions: original.conditions,
        createdBy: actor,
        updatedAt: new Date(),
      })
      .returning({ id: schema.bookingRules.id });
    const geltungen = await tx
      .select({ bankAccountId: schema.bookingRuleAccounts.bankAccountId })
      .from(schema.bookingRuleAccounts)
      .where(eq(schema.bookingRuleAccounts.ruleId, id));
    if (geltungen.length > 0)
      await tx.insert(schema.bookingRuleAccounts).values(geltungen.map((geltung) => ({ ruleId: created!.id, bankAccountId: geltung.bankAccountId })));
    return created!.id;
  });
}

/** Eine Regel löschen; ihre Kontengeltung geht mit */
export async function loescheBuchungsregel(actor: string, id: string): Promise<void> {
  await withActor(actor, async (tx) => {
    const [geloescht] = await tx.delete(schema.bookingRules).where(eq(schema.bookingRules.id, id)).returning({ id: schema.bookingRules.id });
    if (!geloescht) throw new BuchungsregelError("Die Regel gibt es nicht mehr.");
  });
}

/** Die Reihenfolge der Regeln speichern; die Liste muss vollständig sein, sonst hat sie sich geändert */
export async function sortiereBuchungsregeln(actor: string, ids: readonly string[]): Promise<void> {
  const eindeutig = [...new Set(ids)];
  if (eindeutig.length !== ids.length) throw new BuchungsregelError("Die Reihenfolge enthält eine Regel doppelt.");
  await withActor(actor, async (tx) => {
    const vorhanden = await tx.select({ id: schema.bookingRules.id }).from(schema.bookingRules);
    if (vorhanden.length !== eindeutig.length || vorhanden.some((regel) => !eindeutig.includes(regel.id)))
      throw new BuchungsregelError("Die Liste hat sich geändert. Bitte neu laden.");
    for (const [position, id] of eindeutig.entries())
      await tx.update(schema.bookingRules).set({ position, updatedAt: new Date() }).where(eq(schema.bookingRules.id, id));
  });
}

/** Regeln für Liste und Vorschlag: Kontengeltung und aufgelöstes Ziel; archivierte eigene Konten fallen weg */
async function ladeRegeln(
  nurAktive: boolean,
): Promise<{ regeln: Buchungsregel[]; rows: (typeof schema.bookingRules.$inferSelect)[]; kontoIds: Map<string, string[]> }> {
  const rows = await db
    .select()
    .from(schema.bookingRules)
    .where(nurAktive ? eq(schema.bookingRules.enabled, true) : undefined)
    .orderBy(asc(schema.bookingRules.position), asc(schema.bookingRules.createdAt));
  const kontoIds = new Map<string, string[]>();
  if (rows.length > 0) {
    const geltungen = await db
      .select({ ruleId: schema.bookingRuleAccounts.ruleId, bankAccountId: schema.bookingRuleAccounts.bankAccountId })
      .from(schema.bookingRuleAccounts)
      .where(
        inArray(
          schema.bookingRuleAccounts.ruleId,
          rows.map((row) => row.id),
        ),
      );
    for (const geltung of geltungen) kontoIds.set(geltung.ruleId, [...(kontoIds.get(geltung.ruleId) ?? []), geltung.bankAccountId]);
  }
  const kontenrahmen = (await loadCompany()).kontenrahmen;
  const eigene = new Map(
    (await listOwnAccounts()).filter((konto) => !konto.archivedAt && konto.kontenrahmen === kontenrahmen).map((konto) => [konto.id, konto]),
  );
  const regeln: Buchungsregel[] = [];
  for (const row of rows) {
    const ownAccount = row.ownAccountId ? eigene.get(row.ownAccountId) : undefined;
    if (row.ownAccountId && !ownAccount) continue;
    regeln.push({
      id: row.id,
      position: row.position,
      aktiv: row.enabled,
      alleBedingungen: row.matchAll,
      alleKonten: row.allAccounts,
      kontoIds: kontoIds.get(row.id) ?? [],
      bedingungen: row.conditions,
      ziel: {
        kategorie: row.category,
        steuersatz: row.taxRate,
        ...(ownAccount
          ? { ownAccount: { id: ownAccount.id, account: ownAccount.account, name: ownAccount.name, parentCategory: ownAccount.parentCategory } }
          : {}),
      },
    });
  }
  return { regeln, rows, kontoIds };
}

/** Die aktiven Regeln in ihrer Reihenfolge, für den Vorschlag im Bankabgleich */
export async function ladeBuchungsregeln(): Promise<Buchungsregel[]> {
  return (await ladeRegeln(true)).regeln;
}

/** Der erste Vorschlag aus den Regeln; die Kategorieprüfung gilt für den Kleinunternehmer-Stand von heute */
export function buchungsregelVorschlag(
  tx: MatchTransaction,
  kontoId: string,
  regeln: readonly Buchungsregel[],
  kleinunternehmer: boolean,
  mitSphaeren: boolean,
): DirectSuggestion | null {
  return kernVorschlag(tx, kontoId, regeln, kleinunternehmer, mitSphaeren);
}

/** Alle Regeln für Einstellungen › Buchungsregeln, dazu Konten, Kategorien und eigene Konten zur Auswahl */
export async function buchungsregelnUebersicht(): Promise<BuchungsregelnUebersicht> {
  const [{ rows, kontoIds }, company, ownAccounts, konten] = await Promise.all([
    ladeRegeln(false),
    loadCompany(),
    ownAccountsOverview(),
    listBuchungsregelKonten(),
  ]);
  const eigene = new Map(ownAccounts.accounts.map((konto) => [konto.id, konto]));
  const anzeige: BuchungsregelAnzeige[] = rows.map((row) => {
    const ownAccount = row.ownAccountId ? eigene.get(row.ownAccountId) : undefined;
    const ziel: KategorieAngabe = {
      kategorie: row.category,
      steuersatz: row.taxRate,
      ...(ownAccount
        ? { ownAccount: { id: ownAccount.id, account: ownAccount.account, name: ownAccount.name, parentCategory: ownAccount.parentCategory } }
        : {}),
    };
    return {
      id: row.id,
      position: row.position,
      aktiv: row.enabled,
      alleBedingungen: row.matchAll,
      alleKonten: row.allAccounts,
      kontoIds: kontoIds.get(row.id) ?? [],
      bedingungen: row.conditions,
      kategorie: row.category,
      steuersatz: row.taxRate,
      ownAccountId: row.ownAccountId,
      beschreibung: buchungsregelBeschreibung({ alleBedingungen: row.matchAll, bedingungen: row.conditions }),
      zielText: kategorieAnzeige(ziel, company.kontenrahmen),
    };
  });
  // Steuerfreie Erlöse brauchen Angaben, die eine Regel nicht kennt (#4497)
  const kategorien = kategorienMitKonto(direktKategorienFuerKonto(null, sphaerenAktiv(company)), company.kontenrahmen).filter(
    (kategorie) => kategorie.value !== "steuerfrei",
  );
  return {
    regeln: anzeige,
    konten,
    kategorien,
    ownAccounts: ownAccounts.accounts.filter((konto) => !konto.archived),
    kleinunternehmer: company.kleinunternehmer,
    kontenrahmen: company.kontenrahmen,
  };
}
