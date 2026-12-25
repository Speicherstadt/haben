import {
  erloesUndSteuer,
  hoechstens,
  istForderungskonto,
  kalenderjahr,
  nachbuchungGegenVortrag,
  ohneNachbuchung,
  VORTRAG_NACHGEBUCHT,
  vorgetrageneRechnung,
  vortragOhneRechnung,
  type Cents,
  type Kontenrahmen,
  type Nachbuchung,
  type VortragsHinweis,
} from "@haben/core";
import { inArray } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { ersteZahlung, gegenSaldenvortrag, zahlungenOhneBezug } from "./euer-import-steuer.ts";
import { externalSettlementLinks } from "./import-zahlungsbezuege.ts";
import { offenerSaldo, rechnungsAnteile, type Rechnungskosten } from "./euer-journal-anteile.ts";
import { bloecke, buchungen, istImportVortrag, offenerPosten, type Buchung, type Zeile } from "./euer-journal-buchungen.ts";

export interface ImportAnteil {
  kontenrahmen: Kontenrahmen;
  zeilen: Zeile[];
  anteil: number[];
  kosten?: ReturnType<Rechnungskosten["get"]>;
  /** Die Rechnung ist nur vorgetragen: Ihre Zahlung zählt nicht oder womöglich doppelt. Auch an der Nachbuchung selbst */
  hinweis?: VortragsHinweis;
  /** Was die Gegenprobe weglässt: der schon nachgebuchte Teil der Zahlung, an einer Nachbuchung ihr doppelt gezählter Teil */
  nachgebucht?: Cents;
}

/** Zahlung des Jahres auf eine vorgetragene Forderung; `erkannt`: Der Vortrag nennt die Rechnung, ihre Zahlung zählt */
interface Vortragszahlung {
  id: string;
  betrag: Cents;
  vortragVom: string;
  erkannt: boolean;
}

const summe = (teile: readonly Nachbuchung[]): Nachbuchung => ({
  erloes: teile.reduce((s, n) => s + n.erloes, 0),
  steuer: teile.reduce((s, n) => s + n.steuer, 0),
});

const weniger = (a: Nachbuchung, b: Nachbuchung): Nachbuchung => ({ erloes: a.erloes - b.erloes, steuer: a.steuer - b.steuer });

/** Vorgetragene Rechnungen, deren Zahlung zählt; ohne die offenen auf einem Konto, auf dem eine Zahlung keinen Vortrag nennt */
async function gezaehlteVortraege(q: Db | Tx): Promise<(Nachbuchung & { date: string })[]> {
  const vortraege = (await gegenSaldenvortrag(q)).filter(istImportVortrag).flatMap((b) => {
    const zeilen = vorgetrageneRechnung(b.kontenrahmen, b.zeilen);
    const konten = b.zeilen.map((z) => z.account).filter((account) => istForderungskonto(b.kontenrahmen, account));
    return zeilen ? [{ id: b.id, date: b.date, konten, ...erloesUndSteuer(b.kontenrahmen, zeilen) }] : [];
  });
  const bezahlt = await ersteZahlung(
    q,
    vortraege.map((v) => v.id),
  );
  const ohneBezug = await zahlungenOhneBezug(
    q,
    vortraege.filter((v) => !bezahlt.has(v.id)).flatMap((v) => v.konten),
  );
  return vortraege.filter((v) => bezahlt.has(v.id) || !ohneBezug.some((b) => b.zeilen.some((z) => v.konten.includes(z.account))));
}

/**
 * Zieht von den Zahlungen eines Jahres auf vorgetragene Rechnungen ab, was das Journal im selben Jahr nachgebucht hat, die älteste
 * Zahlung zuerst: So zählt jede Rechnung einmal, ob die Kanzlei sie nachbucht oder nicht. Zu welcher Rechnung eine Nachbuchung
 * gehört, sagt das Journal nicht; für die Summe ist es gleich. Erlöse bis zum Tag des Vortrags gehören als Erfolgssummen zur
 * Eröffnung, von ihnen geht nichts ab.
 *
 * Was übrig bleibt, nennt der Hinweis. Soweit es zu Rechnungen gehören kann, deren Zahlung in einem anderen Jahr zählt, zählt es doppelt:
 * Die Gegenprobe lässt es weg, und der Abgleich meldet es.
 */
async function nachbuchungenAbziehen(q: Db | Tx, result: Map<string, ImportAnteil>, importe: readonly Buchung[], zahlungen: readonly Vortragszahlung[]) {
  const nachbuchungen = importe.map((b) => ({ b, date: b.date, ...nachbuchungGegenVortrag(b.kontenrahmen, b.zeilen) })).filter((n) => n.erloes !== 0);
  const letzte = nachbuchungen.at(-1);
  if (!letzte) return;
  const vortraege = await gezaehlteVortraege(q);
  const eroeffnung = [...zahlungen.map((z) => z.vortragVom), ...vortraege.map((v) => v.date)].sort()[0];
  if (eroeffnung === undefined) return;
  const anfang = summe(nachbuchungen.filter((n) => n.date > eroeffnung));
  // let: was noch keine Zahlung verbraucht hat
  let offen = anfang;
  const erkannt = zahlungen.filter((z) => z.erkannt);
  for (const { id } of erkannt) {
    const a = result.get(id)!;
    const rest = ohneNachbuchung(a.kontenrahmen, a.zeilen, a.anteil, offen);
    const verbraucht = weniger(offen, rest.offen);
    result.set(id, { ...a, anteil: rest.anteil, nachgebucht: verbraucht.erloes + verbraucht.steuer });
    offen = rest.offen;
  }
  const diesesJahr = weniger(anfang, offen);
  // Brutto vorgetragen zählt die Zahlung nicht, wohl aber die Nachbuchung: Ohne den Abzug stünde beides in der Gegenprobe
  for (const { id, betrag } of zahlungen.filter((z) => !z.erkannt)) {
    const erloes = hoechstens(betrag, offen.erloes);
    const steuer = hoechstens(betrag - erloes, offen.steuer);
    result.set(id, { ...result.get(id)!, nachgebucht: erloes + steuer });
    offen = weniger(offen, { erloes, steuer });
  }
  const jahresende = `${kalenderjahr(letzte.date)}-12-31`;
  const andereJahre = weniger(summe(vortraege.filter((v) => v.date <= jahresende && v.erloes > 0 === offen.erloes > 0)), diesesJahr);
  const doppelt = hoechstens(offen.erloes, andereJahre.erloes) + hoechstens(offen.steuer, andereJahre.steuer);
  const unklar = offen.erloes !== 0 || nachbuchungen.some((n) => n.date <= eroeffnung);
  if (doppelt === 0 && !(unklar && erkannt.length > 0)) return;
  result.set(letzte.b.id, { kontenrahmen: letzte.b.kontenrahmen, zeilen: [], anteil: [], hinweis: VORTRAG_NACHGEBUCHT, nachgebucht: doppelt });
}

/** Zeilen, nach denen die Zahlung auf eine nur vorgetragene Rechnung zählt */
function vortragsAnteil(b: Buchung): Pick<ImportAnteil, "zeilen" | "hinweis"> {
  const zeilen = vorgetrageneRechnung(b.kontenrahmen, b.zeilen);
  return zeilen ? { zeilen } : { zeilen: [], hinweis: vortragOhneRechnung(b.kontenrahmen, b.date, b.zeilen) };
}

/** Explizite Zahlungsbezüge derselben Quelle; weder Belegnummer noch Importdatum begründen einen Zufluss (§ 11 EStG). */
export async function importAnteile(q: Db | Tx, jahr: Buchung[], mitKostenstellen = false): Promise<Map<string, ImportAnteil>> {
  const result = new Map<string, ImportAnteil>();
  const importe = jahr.filter((b) => b.sourceType === "import");
  const links = await externalSettlementLinks(
    q,
    importe.map((b) => b.sourceId),
  );
  const externalIds = new Map(links.map((r) => [r.paymentId, r.externalId]));
  const payments = new Map<string, string[]>();
  for (const r of links) payments.set(r.originalId, [...(payments.get(r.originalId) ?? []), r.paymentId]);
  const entries = new Map<string, Buchung>();
  for (const block of bloecke([...new Set([...payments.keys(), ...[...payments.values()].flat()])]))
    for (const b of await buchungen(q, inArray(schema.journalEntries.id, block), mitKostenstellen)) entries.set(b.id, b);
  const vortragszahlungen = new Map<string, Vortragszahlung>();
  for (const [id, ids] of payments) {
    const original = entries.get(id)!;
    const kr = original.kontenrahmen;
    const vortrag = istImportVortrag(original);
    const { zeilen, hinweis } = vortrag ? vortragsAnteil(original) : { zeilen: original.zeilen.filter((z) => !offenerPosten(kr, z)) };
    const ausgleiche = ids
      .map((id) => entries.get(id)!)
      .sort((a, b) => a.date.localeCompare(b.date) || externalIds.get(a.id)!.localeCompare(externalIds.get(b.id)!));
    const kosten: Rechnungskosten | undefined = mitKostenstellen ? new Map() : undefined;
    const anteile = rechnungsAnteile(kr, zeilen, offenerSaldo(original), ausgleiche, [], kosten);
    for (const [paymentId, anteil] of anteile) {
      result.set(paymentId, { kontenrahmen: kr, zeilen, anteil, kosten: kosten?.get(paymentId), hinweis });
      if (vortrag && original.zeilen.some((z) => istForderungskonto(kr, z.account)))
        vortragszahlungen.set(paymentId, {
          id: paymentId,
          betrag: -offenerSaldo(entries.get(paymentId)!),
          vortragVom: original.date,
          erkannt: hinweis === undefined,
        });
    }
  }
  await nachbuchungenAbziehen(
    q,
    result,
    importe,
    importe.flatMap((b) => vortragszahlungen.get(b.id) ?? []),
  );
  return result;
}
