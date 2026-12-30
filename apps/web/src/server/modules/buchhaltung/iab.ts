import {
  AssetError,
  depreciationSchedule,
  germanDay,
  iabAbgangZuFrueh,
  iabAbzug,
  iabAnlagenbasis,
  nutztHandelsplan,
  wirtschaftsjahrNummer,
  wirtschaftsjahrZu,
  isUnderConstruction,
} from "@haben/core";
import { and, asc, eq, getTableColumns, gte, inArray, isNotNull, isNull, lte, or, sql, sum } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { euerAbgegeben, loadCostCenterCodes, type Betrieb } from "../kostenstellen/index.ts";
import { loadCompany, wirtschaftsjahrDerFirma } from "../stammdaten/index.ts";
import { withAdditions } from "./asset-nachtrag.ts";
import { scheduleInput } from "./asset-plan.ts";
import { wertgrenzenNachMinderung } from "./asset-wertgrenzen.ts";
import {
  betriebVon,
  IabError,
  iabFrei,
  iabFristAbgelaufen,
  iabImBauPruefen,
  iabOffenesJahr,
  iabSperre,
  imBetrieb,
  ladeBetriebe,
  pruefeBetrieb,
  pruefeBetriebDerAnlage,
} from "./iab-pruefungen.ts";

export { IabError, pruefeBetriebDerZuordnungen } from "./iab-pruefungen.ts";

const abzug = schema.iabAbzuege;
const zuordnung = schema.iabZuordnungen;
const betrag = z.number().int().min(1).max(20_000_000);
const abzugsjahr = z.number().int().min(2020).max(9999);
// betriebId: Betrieb des IAB (#484); ohne Angabe der Rückfall-Betrieb, ohne eingeschaltete Betriebe nicht erlaubt
const basis = { jahr: abzugsjahr, betrag, betriebId: z.uuid().nullish() };

export const iabErfassungSchema = z.discriminatedUnion("art", [
  z.object({
    ...basis,
    art: z.literal("neu"),
    kosten: z.number().int().min(1).max(2_147_483_647),
    gewinn: z.number().int().safe().nullable(),
    bestandVollstaendig: z.boolean(),
  }),
  z.object({ ...basis, art: z.literal("altbestand") }),
]);

export const iabZuordnungSchema = z.object({
  iabId: z.uuid(),
  hinzurechnung: betrag,
  herabsetzung: z.number().int().min(0).max(20_000_000),
  nutzungBestaetigt: z.literal(true),
});

export async function iabBestand(q: Db | Tx = db, bisJahr?: number) {
  const company = await loadCompany(q);
  // Anlagen bis zum Ende des Wirtschaftsjahres `bisJahr` (#2880)
  // Eine Anlage im Bau ist noch nicht angeschafft: Die Hinzurechnung kommt mit der Fertigstellung (#3466); die Bedingung ist
  // isUnderConstruction aus @haben/core. Ohne `bisJahr` bindet die Zuordnung zu ihr den Betrag nur bis zum Ende der Frist: Ist
  // sie dann noch im Bau, wurde nichts hinzugerechnet, und der Rest ist offen (§ 7g Abs. 3 EStG)
  const bis =
    bisJahr === undefined
      ? sql`and not (a.construction_account is not null and a.completion_entry_id is null and iab_abzuege.jahr + 3 < ${aktuellesJahr(company)})`
      : sql`and a.acquisition_date <= ${wirtschaftsjahrDerFirma(company, bisJahr).bis}::date and (a.construction_account is null or a.completion_entry_id is not null)`;
  return q
    .select({
      ...getTableColumns(abzug),
      offen:
        sql<number>`${abzug.betrag} - ${abzug.korrektur} - coalesce((select sum(z.hinzurechnung) from iab_zuordnungen z join assets a on a.id = z.asset_id where z.iab_id = iab_abzuege.id ${bis}), 0)`.mapWith(
          Number,
        ),
    })
    .from(abzug)
    .orderBy(asc(abzug.jahr), asc(abzug.createdAt));
}

/** Das Wirtschaftsjahr von heute; die Frist eines Abzugs aus `jahr` ist abgelaufen, wenn jahr + 3 davor liegt (iabFristAbgelaufen) */
function aktuellesJahr(company: { wirtschaftsjahrBeginn: number }): number {
  return wirtschaftsjahrZu(germanDay(), { beginnMonat: company.wirtschaftsjahrBeginn }).jahr;
}

/** Die Betriebe für die Erfassung (Auswahl im Formular); null ohne eingeschaltete Betriebe */
export async function iabBetriebe(q: Db | Tx = db): Promise<Betrieb[] | null> {
  return (await ladeBetriebe(q))?.liste ?? null;
}

function offenerIabBestand(
  bestand: Awaited<ReturnType<typeof iabBestand>>,
  jahr: number,
  imGleichenBetrieb: (row: { betriebId: string | null }) => boolean,
): number {
  return bestand.filter((row) => row.jahr >= jahr - 3 && row.jahr <= jahr && row.geprueft && imGleichenBetrieb(row)).reduce((sum, row) => sum + row.offen, 0);
}

async function pruefeBestandsgrenze(
  tx: Tx,
  jahre: Iterable<number>,
  imGleichenBetrieb: (row: { betriebId: string | null }) => boolean,
  wer: string,
): Promise<void> {
  for (const jahr of jahre) {
    if (offenerIabBestand(await iabBestand(tx, jahr), jahr, imGleichenBetrieb) > 20_000_000) {
      throw new IabError(`${wer} überschreitet die IAB-Bestandsgrenze für ${jahr} nach § 7g EStG.`);
    }
  }
}

export async function iabErfassen(actor: string, input: z.input<typeof iabErfassungSchema>, entwurfId?: string) {
  const data = iabErfassungSchema.parse(input);
  return withActor(actor, async (tx) => {
    await tx.execute(iabSperre);
    const altbestand = data.art === "altbestand";
    if (!altbestand) await iabOffenesJahr(tx, data.jahr);
    const bestand = await iabBestand(tx, data.jahr);
    if (entwurfId && !bestand.some((row) => row.id === entwurfId && !row.geprueft && row.art === "neu" && row.jahr === data.jahr)) {
      throw new IabError("Der IAB-Entwurf wurde nicht gefunden oder bereits geprüft.");
    }
    const betriebe = await ladeBetriebe(tx);
    const betrieb = pruefeBetrieb(betriebe, data.betriebId);
    const gleicherBetrieb = imBetrieb(betriebe, betrieb);
    const offen = offenerIabBestand(bestand, data.jahr, gleicherBetrieb);
    const grenze = altbestand ? null : iabAbzug(data.gewinn, data.bestandVollstaendig ? offen : null, data.kosten);
    if (!altbestand && (data.betrag > Math.floor(data.kosten / 2) || (grenze !== null && data.betrag > grenze))) {
      throw new IabError("Der Abzug überschreitet die Kosten-, Gewinn- oder Bestandsgrenze nach § 7g EStG.");
    }
    if (!altbestand && data.gewinn !== null && data.gewinn > 20_000_000) throw new IabError("Der Gewinn liegt über 200.000 €.");
    const { betriebId: _angabe, ...angaben } = data;
    const values = {
      ...angaben,
      // Ausschalten blendet die Betriebe nur aus: Ein Entwurf behält dann seinen gespeicherten Betrieb
      ...(betriebe || !entwurfId ? { betriebId: betrieb } : {}),
      bestandVollstaendig: !altbestand && data.bestandVollstaendig,
      geprueft: altbestand || grenze !== null,
    };
    const [row] = entwurfId ? await tx.update(abzug).set(values).where(eq(abzug.id, entwurfId)).returning() : await tx.insert(abzug).values(values).returning();
    if (values.geprueft) {
      // Ein rückdatierter Abzug darf auch die Grenze schon geprüfter Folgejahre nicht verletzen.
      const folgejahre = new Set(
        bestand
          .filter((eintrag) => eintrag.geprueft && eintrag.art === "neu" && eintrag.jahr > data.jahr && eintrag.jahr <= data.jahr + 3)
          .map(({ jahr }) => jahr),
      );
      await pruefeBestandsgrenze(tx, folgejahre, gleicherBetrieb, "Der Abzug");
    }
    return row!;
  });
}

async function iabAnlage(tx: Tx, assetId: string, kapitalgesellschaft: boolean) {
  const [asset] = await withAdditions(tx, await tx.select().from(schema.assets).where(eq(schema.assets.id, assetId)).for("update"));
  if (!asset) throw new IabError("Die Anlage wurde nicht gefunden.");
  const [gebucht] = await tx
    .select({ id: schema.assetDepreciations.id })
    .from(schema.assetDepreciations)
    .where(eq(schema.assetDepreciations.assetId, assetId))
    .limit(1);
  if (asset.openingDate || (!kapitalgesellschaft && gebucht)) throw new IabError("Für diese Anlage liegen bereits AfA-Buchungen oder ein Eröffnungswert vor.");
  // Kosten einer Anlage im Bau bis zur Fertigstellung sind Herstellungskosten, keine nachträglichen (#3466)
  const nachtraegliche = asset.constructionAccount ? asset.additions.filter((a) => asset.completionEntryId && a.date > asset.acquisitionDate) : asset.additions;
  if (nachtraegliche.length > 0)
    throw new IabError("Die Anlage hat nachträgliche Anschaffungskosten; einen Investitionsabzugsbetrag kann Haben ihr nicht mehr zuordnen.");
  return asset;
}

export async function iabZuordnen(actor: string, assetId: string, input: z.input<typeof iabZuordnungSchema>) {
  const data = iabZuordnungSchema.parse(input);
  return withActor(actor, async (tx) => {
    await tx.execute(iabSperre);
    const company = await loadCompany(tx);
    const beginnMonat = company.wirtschaftsjahrBeginn;
    const kapitalgesellschaft = nutztHandelsplan(company.rechtsform);
    const asset = await iabAnlage(tx, assetId, kapitalgesellschaft);
    const bestand = await iabBestand(tx);
    const quelle = bestand.find((row) => row.id === data.iabId);
    if (!quelle?.geprueft) throw new IabError("Der IAB fehlt oder die Voraussetzungen sind noch nicht geprüft.");
    await pruefeBetriebDerAnlage(tx, asset, quelle);
    // Frei ist nur, was keine Zuordnung mehr hält, auch keine zu einer Anlage, die nach der Frist noch im Bau ist (#3466)
    const frei = await iabFrei(tx, quelle, data.hinzurechnung);
    const bisher = await tx
      .select({ iabId: zuordnung.iabId, abzugsjahr: abzug.jahr, hinzurechnung: zuordnung.hinzurechnung, herabsetzung: zuordnung.herabsetzung })
      .from(zuordnung)
      .innerJoin(abzug, eq(abzug.id, zuordnung.iabId))
      .where(eq(zuordnung.assetId, assetId));
    if (isUnderConstruction(asset)) {
      // Investitionsjahr und Herstellungskosten stehen erst mit der Fertigstellung fest; sie prüft fertigstellen (asset-bau.ts)
      iabImBauPruefen(data, frei, bisher);
      const [row] = await tx
        .insert(zuordnung)
        .values({ ...data, assetId })
        .returning();
      return row!;
    }
    // Investitionsjahr ist das Wirtschaftsjahr der Anschaffung (§ 7g Abs. 2 EStG, #2880)
    const investitionsjahr = wirtschaftsjahrNummer(asset.acquisitionDate, beginnMonat);
    await iabOffenesJahr(tx, investitionsjahr);
    if (iabAbgangZuFrueh(asset.acquisitionDate, asset.disposalDate, beginnMonat)) {
      throw new IabError("Die Anlage ist vor Ablauf der IAB-Nutzungsfrist abgegangen.");
    }
    // Bei einer fertiggestellten Anlage im Bau die Herstellungskosten (#3466)
    const plan = scheduleInput(asset, { beginnMonat });
    try {
      const steuerbasis = iabAnlagenbasis(investitionsjahr, plan.cost, [
        ...bisher.map((row) => ({ ...row, verfuegbar: row.hinzurechnung })),
        { ...data, abzugsjahr: quelle.jahr, verfuegbar: frei },
      ]);
      depreciationSchedule({ ...plan, cost: steuerbasis, specialDepreciation: asset.specialDepreciation });
      // § 7g Abs. 2 Satz 3 EStG: Die Herabsetzung mindert auch die Kosten im Sinne von § 6 Abs. 2 und 2a
      const grenzen = await wertgrenzenNachMinderung(tx, company, asset, steuerbasis);
      if (grenzen.length > 0) throw new IabError(grenzen.join(", "));
    } catch (error) {
      if (error instanceof AssetError || error instanceof RangeError) throw new IabError(error.message);
      throw error;
    }
    const [row] = await tx
      .insert(zuordnung)
      .values({ ...data, assetId })
      .returning();
    return row!;
  });
}

/**
 * Betrieb eines IAB ändern (#484), etwa für einen aus der Zeit vor dem Einschalten der Betriebe: nur ohne Zuordnung zu einer
 * Anlage und solange die Anlage EÜR des Abzugsjahres nicht abgegeben ist. Gewinn, Bestandsangabe und Prüfung gelten je Betrieb
 * (§ 7g Abs. 1 Satz 2 Nr. 1 Buchst. b EStG, BMF vom 15.06.2022, Rz. 15): Ein neuer IAB wird wieder zum Entwurf, „Angaben ergänzen“
 * prüft sie für den neuen Betrieb. Ein übernommener Altbestand hat keine Prüfung und braucht nur die Bestandsgrenze des neuen Betriebs.
 */
export async function iabBetriebAendern(actor: string, iabId: string, betriebId: string): Promise<void> {
  return withActor(actor, async (tx) => {
    await tx.execute(iabSperre);
    const betriebe = await ladeBetriebe(tx);
    if (!betriebe) throw new IabError("Mehrere Betriebe sind für diese Firma nicht eingeschaltet.");
    const betrieb = pruefeBetrieb(betriebe, betriebId);
    const row = (await iabBestand(tx)).find((entry) => entry.id === iabId);
    if (!row) throw new IabError("Der IAB wurde nicht gefunden.");
    if (betriebVon(betriebe, row.betriebId) === betrieb) return;
    const [zugeordnet] = await tx.select({ assetId: zuordnung.assetId }).from(zuordnung).where(eq(zuordnung.iabId, iabId)).limit(1);
    if (zugeordnet) throw new IabError("Der IAB ist einer Anlage zugeordnet. Nimm die Zuordnung zuerst zurück.");
    if (row.korrektur > 0) throw new IabError("Der IAB ist bereits zurückgenommen.");
    const neu = row.art === "neu";
    // Ein übernommener Altbestand steht in keiner Anlage EÜR dieses Jahres
    if (neu) {
      await iabOffenesJahr(tx, row.jahr);
      // Die Anlage EÜR des alten oder des neuen Betriebs (oder die gemeinsame) ist abgegeben
      const abgegeben = await euerAbgegeben(tx, row.jahr, [betriebVon(betriebe, row.betriebId), betrieb]);
      if (abgegeben) throw new IabError(`Die Anlage EÜR ${row.jahr} ist bereits abgegeben; den Betrieb des IAB ändern geht nur vorher.`);
    }
    await tx
      .update(abzug)
      .set(neu ? { betriebId: betrieb, gewinn: null, geprueft: false, bestandVollstaendig: false } : { betriebId: betrieb })
      .where(eq(abzug.id, iabId));
    if (!neu) {
      const jahre = [0, 1, 2, 3].map((n) => row.jahr + n);
      await pruefeBestandsgrenze(tx, jahre, imBetrieb(betriebe, betrieb), "Der Betrieb");
    }
  });
}

/** Summen je Anlage; ein Eintrag mit 0 steht für eine Zuordnung ohne Kostenminderung. */
export async function iabHerabsetzungen(ids: string[], q: Db | Tx = db): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await q
    .select({ id: zuordnung.assetId, betrag: sum(zuordnung.herabsetzung).mapWith(Number) })
    .from(zuordnung)
    .where(inArray(zuordnung.assetId, ids))
    .groupBy(zuordnung.assetId);
  return new Map(rows.map(({ id, betrag }) => [id, betrag]));
}

/** Hebt die Zuordnung auf. Bereits gebuchte AfA wird mit einer Differenzbuchung berichtigt. */
export async function iabZuordnungZuruecknehmen(actor: string, assetId: string, iabId: string): Promise<void> {
  return withActor(actor, async (tx) => {
    await tx.execute(iabSperre);
    const [asset] = await withAdditions(tx, await tx.select().from(schema.assets).where(eq(schema.assets.id, assetId)).for("update"));
    if (!asset) throw new IabError("Die Anlage wurde nicht gefunden.");
    const vorher = (await iabHerabsetzungen([assetId], tx)).get(assetId) ?? 0;
    // Das Löschen schreibt ins Audit-Log. Die Kostenstelle für die Korrekturbuchung vorher sperren.
    const kostenstellen = await loadCostCenterCodes(tx, asset, { allowArchived: true });
    const [row] = await tx
      .delete(zuordnung)
      .where(and(eq(zuordnung.assetId, assetId), eq(zuordnung.iabId, iabId)))
      .returning({ herabsetzung: zuordnung.herabsetzung });
    if (!row) throw new IabError("Die IAB-Zuordnung wurde nicht gefunden.");
    if (row.herabsetzung && !nutztHandelsplan((await loadCompany(tx)).rechtsform)) {
      const { bookIabKorrektur } = await import("./assets-buchen.ts");
      await bookIabKorrektur(tx, asset, vorher, vorher - row.herabsetzung, kostenstellen);
    }
  });
}

/**
 * IAB-Beträge der Anlage EÜR; übernommene Beträge sind bereits im Abzugsjahr erklärt. Mit `betrieb` (bei eingeschalteten Betrieben,
 * #484) nur die dieses Betriebs, jeweils nach dem Betrieb des IAB (die Zuordnung verlangt denselben Betrieb). Bei ausgeschalteten
 * Betrieben liefert die Funktion für jeden `betrieb` die gemeinsamen Werte; je Betrieb nur mit eingeschalteten Betrieben aufrufen.
 */
export async function iabEuerWerte(jahr: number, q: Db | Tx = db, betrieb?: string) {
  const company = await loadCompany(q);
  const wj = wirtschaftsjahrDerFirma(company, jahr);
  const betriebe = betrieb === undefined ? null : await ladeBetriebe(q);
  const dazu = (row: { betriebId: string | null }) => !betriebe || betriebVon(betriebe, row.betriebId) === betrieb;
  const [alleAbzuege, alleZuordnungen] = await Promise.all([
    q
      .select({ betrag: abzug.betrag, geprueft: abzug.geprueft, korrektur: abzug.korrektur, betriebId: abzug.betriebId })
      .from(abzug)
      .where(and(eq(abzug.jahr, jahr), eq(abzug.art, "neu"))),
    q
      .select({
        abzugsjahr: abzug.jahr,
        hinzurechnung: zuordnung.hinzurechnung,
        herabsetzung: zuordnung.herabsetzung,
        betriebId: abzug.betriebId,
      })
      .from(zuordnung)
      .innerJoin(abzug, eq(zuordnung.iabId, abzug.id))
      .innerJoin(schema.assets, eq(zuordnung.assetId, schema.assets.id))
      .where(
        and(
          gte(schema.assets.acquisitionDate, wj.von),
          lte(schema.assets.acquisitionDate, wj.bis),
          // Eine Anlage im Bau zählt erst im Jahr ihrer Fertigstellung (§ 7g Abs. 2 EStG, #3466); Gegenstück zu isUnderConstruction
          or(isNull(schema.assets.constructionAccount), isNotNull(schema.assets.completionEntryId)),
        ),
      ),
  ]);
  const abzuege = alleAbzuege.filter(dazu);
  const zuordnungen = alleZuordnungen.filter(dazu);
  const hinzurechnung = (abzugsjahr: number) => zuordnungen.filter((row) => row.abzugsjahr === abzugsjahr).reduce((sum, row) => sum + row.hinzurechnung, 0);
  const werte = {
    iabAbzug: abzuege.reduce((sum, row) => sum + (row.geprueft ? row.betrag - row.korrektur : 0), 0),
    iabHinzurechnungVorjahr: hinzurechnung(jahr - 1),
    iabHinzurechnungVorZweiJahren: hinzurechnung(jahr - 2),
    iabHinzurechnungVorDreiJahren: hinzurechnung(jahr - 3),
    iabHerabsetzung: zuordnungen.reduce((sum, row) => sum + row.herabsetzung, 0),
  };
  const offeneIabReste =
    jahr + 3 < aktuellesJahr(company)
      ? // Stand am Ende der Frist (§ 7g Abs. 3 EStG): Eine Anlage, die dann noch im Bau ist, hat nichts hinzugerechnet (#3466)
        (await iabBestand(q, jahr + 3)).filter((row) => row.jahr === jahr && row.geprueft && row.offen > 0 && dazu(row)).length
      : 0;
  return {
    offeneIabReste,
    figures: Object.fromEntries(Object.entries(werte).filter(([, betrag]) => betrag !== 0)) as Partial<typeof werte>,
    offeneIabPruefungen: abzuege.filter((row) => !row.geprueft).length,
  };
}

/** Bucht den offenen IAB-Rest nach § 7g Abs. 3 im ursprünglichen Abzugsjahr aus. Auch vor Fristende möglich. */
export async function iabRestZuruecknehmen(actor: string, iabId: string): Promise<number> {
  return withActor(actor, async (tx) => {
    await tx.execute(iabSperre);
    const row = (await iabBestand(tx)).find((entry) => entry.id === iabId);
    if (!row?.geprueft || row.offen <= 0) throw new IabError("Für diesen IAB ist kein geprüfter Rest offen.");
    await tx
      .update(abzug)
      .set({ korrektur: row.korrektur + row.offen })
      .where(eq(abzug.id, iabId));
    // Die Zuordnung zu einer Anlage ohne eingetragene Fertigstellung zählt der Rest nach der Frist schon mit (iabBestand); ohne
    // eingetragene Fertigstellung in der Frist wirkt sie nicht und fällt mit weg. Noch keine AfA, also keine Differenzbuchung wie in iabZuordnungZuruecknehmen (#3466)
    if (iabFristAbgelaufen(row.jahr, (await loadCompany(tx)).wirtschaftsjahrBeginn)) {
      const imBau = tx
        .select({ id: schema.assets.id })
        .from(schema.assets)
        .where(and(isNotNull(schema.assets.constructionAccount), isNull(schema.assets.completionEntryId)));
      await tx.delete(zuordnung).where(and(eq(zuordnung.iabId, iabId), inArray(zuordnung.assetId, imBau)));
    }
    return row.offen;
  });
}

/**
 * Bestehende Zuordnungen für das Anlagenverzeichnis. `entfaelltMitRest`: Für die Anlage ist nach der Frist keine Fertigstellung
 * eingetragen, „Rest zurücknehmen“ hebt die Zuordnung mit auf (iabRestZuruecknehmen, #3466); die Rückfrage nennt das.
 */
export async function iabZuordnungen() {
  const jahr = aktuellesJahr(await loadCompany());
  return db
    .select({
      assetId: zuordnung.assetId,
      iabId: zuordnung.iabId,
      hinzurechnung: zuordnung.hinzurechnung,
      herabsetzung: zuordnung.herabsetzung,
      name: schema.assets.name,
      entfaelltMitRest: sql<boolean>`(${schema.assets.constructionAccount} is not null and ${schema.assets.completionEntryId} is null and ${abzug.jahr} + 3 < ${jahr})`,
    })
    .from(zuordnung)
    .innerJoin(schema.assets, eq(schema.assets.id, zuordnung.assetId))
    .innerJoin(abzug, eq(abzug.id, zuordnung.iabId));
}
