import {
  gewinnermittlungImZeitraum,
  jahreVon,
  kostenartOf,
  form01Betrag,
  form01KostenartZeile,
  form01Zeile,
  planBasis,
  planKostenartForm43,
  planMonate,
  planVorbelegung,
  resolveOwnAccount,
  wirtschaftsjahr,
  addDays,
  imZeitraum,
  type Kontenrahmen,
  type PlanIst,
  type PlanPartner,
  type PlanVorgaben,
  type PlanZeile,
  type Zeitraum,
} from "@haben/core";
import { and, eq, gte, lte, ne, not, sql } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { today } from "../../today.ts";
import { anlagenFuerBwa } from "../buchhaltung/index.ts";
import { loadOwnAccountParents } from "../eigene-konten/index.ts";
import { loadCompany, wirtschaftsjahrEinstellung, type Company } from "../stammdaten/index.ts";
import { angabeZu, quellenAngaben } from "./bwa-angaben.ts";
import { anlagenSalden, regelmaessigeAfa } from "./bwa-form01.ts";
import { anteile } from "./bwa.ts";
import { planbareJahre, PlanError } from "./plan-speicher.ts";

/*
 * Vorbelegung eines Plans aus dem Ist (#1611): dieselben Beträge wie in der BWA, je Buchung mit Geschäftspartner. In
 * EÜR-Jahren nach Zufluss und Abfluss, in Bilanzjahren periodengerecht. Rechnet nur; gespeichert wird mit planAnlegen.
 */

export interface PlanVorschlag {
  /** Zeitraum der Istbeträge; null ohne vollen Monat, dann ist der Plan leer */
  basis: (Zeitraum & { art: "vorjahr" | "letzteMonate" }) | null;
  zeilen: PlanZeile[];
  /** Im Zeitraum der Basis galt ganz oder zum Teil die andere Gewinnermittlung (#418): Beträge stehen womöglich in einem anderen Monat */
  andereGewinnermittlung: boolean;
}

export async function planVorschlagen(
  jahr: number,
  vorgaben: Pick<PlanVorgaben, "verteilung" | "regler" | "reglerJeKostenart">,
  q: Db | Tx = db,
): Promise<PlanVorschlag> {
  const company = await loadCompany(q);
  const heute = today();
  const planjahr = planbareJahre(company, heute).find((w) => w.jahr === jahr);
  if (!planjahr) throw new PlanError("Einen Plan gibt es nur für das letzte, das laufende und das nächste Wirtschaftsjahr.");
  const vorjahr = wirtschaftsjahr(jahr - 1, { ...wirtschaftsjahrEinstellung(company), gruendung: company.foundedOn });
  const basis = planBasis(vorjahr, heute, await beginnDerBuchungen(q));
  if (!basis) return { basis: null, zeilen: [], andereGewinnermittlung: false };
  const teile = teileNachGewinnermittlung(company, basis);
  const ist = (await Promise.all(teile.map(({ art, ...zeitraum }) => (art === "bilanz" ? istForm01 : istForm43)(zeitraum, q)))).flat();
  const imPlanjahr = gewinnermittlungImZeitraum(company, planjahr.von, planjahr.bis);
  return { basis, zeilen: planVorbelegung(ist, { ...vorgaben, basis, jahr: planjahr }), andereGewinnermittlung: teile.some((t) => t.art !== imPlanjahr) };
}

/** Tag der ersten Buchung; davor weiß Haben nichts, auch wenn es die Firma schon gab. Saldenvorträge sind kein Ist */
async function beginnDerBuchungen(q: Db | Tx): Promise<string | null> {
  const e = schema.journalEntries;
  const [erste] = await q
    .select({ datum: sql<string | null>`min(${e.date})::text` })
    .from(e)
    .where(ne(e.sourceType, "eroeffnung"));
  return erste?.datum ?? null;
}

/** Der Zeitraum, geteilt am Wechsel zwischen EÜR und Bilanz; er liegt immer an einem Monatsanfang */
function teileNachGewinnermittlung(company: Company, zeitraum: Zeitraum): (Zeitraum & { art: "euer" | "bilanz" })[] {
  const ganz = gewinnermittlungImZeitraum(company, zeitraum.von, zeitraum.bis);
  if (ganz) return [{ von: zeitraum.von, bis: zeitraum.bis, art: ganz }];
  const wechsel = planMonate(zeitraum).find((monat, i) => i > 0 && gewinnermittlungImZeitraum(company, addDays(monat, -1), monat) === null);
  if (!wechsel) throw new Error("Wechsel der Gewinnermittlung nicht am Monatsanfang");
  return [
    ...teileNachGewinnermittlung(company, { von: zeitraum.von, bis: addDays(wechsel, -1) }),
    ...teileNachGewinnermittlung(company, { von: wechsel, bis: zeitraum.bis }),
  ];
}

/** Die Beträge der Form 43 nach Zufluss und Abfluss, ohne Umsatzsteuer */
async function istForm43(zeitraum: Zeitraum, q: Db | Tx): Promise<PlanIst[]> {
  const treffer = (await anteile([zeitraum], q)).filter((a) => imZeitraum(zeitraum, a.datum)).sort((a, b) => a.datum.localeCompare(b.datum));
  const partner = await partnerJeQuelle(treffer, q);
  return treffer.flatMap((a) => {
    const kostenart = planKostenartForm43(a);
    if (!kostenart) return [];
    const { anlage } = a.quelle;
    const restbuchwert = a.euerZeile === "restbuchwert" && anlage ? { restbuchwert: alsPartner(anlage) } : {};
    return [{ kostenart, datum: a.datum, betrag: a.betrag, partner: partner(a.quelle), ...restbuchwert }];
  });
}

/** Die Beträge der Form 01 je Buchung statt als Saldo, die AfA wie dort anteilig aus dem Anlagenverzeichnis */
async function istForm01(zeitraum: Zeitraum, q: Db | Tx): Promise<PlanIst[]> {
  const jahre = jahreVon(zeitraum, wirtschaftsjahrEinstellung(await loadCompany(q)));
  const [buchungen, anlagen] = [await buchungszeilen(zeitraum, q), await anlagenSalden(await anlagenFuerBwa(jahre, q), q)];
  const partner = await partnerJeQuelle(buchungen, q);
  const betrag = (kontenrahmen: Kontenrahmen, account: string, saldo: number) => {
    // Bilanzkonten und Ergebnisverwendung zeigt die Form 01 nicht
    const kostenart = form01Zeile(kontenrahmen, account) && kostenartOf(kontenrahmen, account);
    // Bestandsveränderungen ergibt erst die Inventur
    return kostenart && kostenart !== "bestandsveraenderungen" ? { kostenart, betrag: form01Betrag(form01KostenartZeile(kostenart), saldo) } : null;
  };
  const ausBuchungen = buchungen.flatMap((b): PlanIst[] => {
    const ist = betrag(b.kontenrahmen, b.account, b.saldo);
    return ist
      ? [
          {
            ...ist,
            datum: b.datum,
            partner: partner(b.quelle),
            ...(ist.kostenart === "neutralAufwand" && b.anlage ? { restbuchwert: alsPartner(b.anlage) } : {}),
          },
        ]
      : [];
  });
  const ausAnlagen = anlagen.flatMap((s): PlanIst[] => {
    const ist = imZeitraum(zeitraum, s.datum) ? betrag(s.kontenrahmen, s.account, s.saldo) : null;
    return ist ? [{ ...ist, datum: s.datum, partner: null, ...(ist.kostenart === "neutralAufwand" ? { restbuchwert: alsPartner(s.anlage) } : {}) }] : [];
  });
  return [...ausBuchungen, ...ausAnlagen];
}

/** Buchungen je Konto wie in den Salden der Form 01 (bwa-form01.ts), mit Rechnung, Beleg oder Anlage */
async function buchungszeilen(zeitraum: Zeitraum, q: Db | Tx) {
  const { journalEntries: e, journalLines: l, allocations: z, writeOffs: w, assets: a } = schema;
  const rows = await q
    .select({
      ...{ datum: e.date, kontenrahmen: e.kontenrahmen, account: l.account },
      saldo: sql<string>`${l.debit} - ${l.credit}`,
      rechnungId: sql<string | null>`case when ${e.sourceType} = 'invoice' then ${e.sourceId} else coalesce(${z.invoiceId}, ${w.invoiceId}) end`,
      belegId: sql<
        string | null
      >`case when ${e.sourceType} in ('document', 'freigabe', 'belegzahlung') then ${e.sourceId} else coalesce(${z.documentId}, ${w.documentId}) end`,
      ...{ anlageId: a.id, anlageName: a.name },
    })
    .from(l)
    .innerJoin(e, eq(l.entryId, e.id))
    .leftJoin(z, and(eq(e.sourceType, "allocation"), eq(z.id, e.sourceId)))
    .leftJoin(w, and(eq(e.sourceType, "ausbuchung"), eq(w.id, e.sourceId)))
    .leftJoin(a, and(eq(e.sourceType, "asset"), eq(a.id, e.sourceId)))
    .where(and(gte(e.date, zeitraum.von), lte(e.date, zeitraum.bis), ne(e.sourceType, "eroeffnung"), not(regelmaessigeAfa())))
    .orderBy(e.date, e.createdAt, l.id);
  const eigene = { SKR03: await loadOwnAccountParents("SKR03", q), SKR04: await loadOwnAccountParents("SKR04", q) };
  return rows.map((r) => ({
    datum: r.datum,
    kontenrahmen: r.kontenrahmen,
    account: resolveOwnAccount(r.kontenrahmen, r.account, eigene[r.kontenrahmen]),
    saldo: Number(r.saldo),
    quelle: { rechnungId: r.rechnungId, belegId: r.belegId },
    anlage: r.anlageId !== null && r.anlageName !== null ? { id: r.anlageId, name: r.anlageName } : null,
  }));
}

const alsPartner = ({ id, name }: { id: string; name: string }): PlanPartner => ({ schluessel: id, id, name });

/** Kunde bzw. Lieferant einer Buchung: der Kontakt, ohne ihn der Name am Beleg, vertreten durch dessen ersten Vorgang */
async function partnerJeQuelle<T extends { quelle: { rechnungId: string | null; belegId: string | null } }>(treffer: readonly T[], q: Db | Tx) {
  const angaben = await quellenAngaben(treffer, q);
  const jeName = new Map<string, PlanPartner>();
  return (quelle: T["quelle"]): PlanPartner | null => {
    const kontakt = angabeZu(angaben, quelle)?.kontakt;
    if (!kontakt?.name) return null;
    if (kontakt.id) return { schluessel: kontakt.id, id: kontakt.id, name: kontakt.name };
    const schluessel = kontakt.name.trim().toLowerCase();
    const partner = jeName.get(schluessel) ?? { schluessel, id: (quelle.rechnungId ?? quelle.belegId)!, name: kontakt.name };
    jeName.set(schluessel, partner);
    return partner;
  };
}
