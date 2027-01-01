import {
  isEinzelunternehmen,
  jahresbetragBis,
  kalenderjahr,
  steuerRuecklage,
  type BasisPoints,
  type Cents,
  type Gewinnanteil,
  type Prozent,
  type Ruecklage,
} from "@haben/core";
import type { TaxpayerData } from "../../db/schema.ts";
import { gezahlteSteuern } from "../bank/index.ts";
import { gewinnImJahr } from "../finanzamt/index.ts";
import { einzelGewerbesteuerJahr } from "../jahreserklaerung/index.ts";
import { type Company, loadCompany } from "../stammdaten/index.ts";
import { offeneUmsatzsteuer, type OffeneUmsatzsteuer } from "../umsatzsteuer/index.ts";
import { kontostaende, type Kontostand } from "./konten.ts";
import { angemeldeteSondervorauszahlungen } from "./umsatzsteuer.ts";

/*
 * Steuer-Rücklage (#1629): was ein Einzelunternehmer für Einkommen-, Gewerbe- und Umsatzsteuer zurücklegen sollte und ob Steuer-
 * und Rücklagekonten dafür reichen. Eine Schätzung mit eigenem Prozentsatz vom Gewinn, denn eine Einkommensteuer rechnet
 * Haben nicht (#2739). Nur Lesen, keine Buchung. GmbH und UG: #3647.
 */

/** Steuern auf den Gewinn der Person: Einkommensteuer mit Soli und Kirchensteuer (§ 51a EStG, § 1 SolZG) */
const PERSON_STEUERN = ["est", "soli", "kist"] as const;

export interface SteuerRuecklageBericht {
  /** Laufendes Jahr; Steuer früherer Jahre steht nicht darin */
  jahr: number;
  /** Eigener Prozentsatz vom Gewinn; null = noch keiner eingetragen */
  satz: BasisPoints | null;
  gewinn: Cents;
  /**
   * Geschätzte Gewinnanteile aus Personengesellschaften (#4219), die zum Gewinn der Person zählen (§ 15 Abs. 1 Satz 1 Nr. 2,
   * § 18 Abs. 4 EStG); null ohne Eintrag. Liegt `jahr` vor dem laufenden, ist die Schätzung noch nicht bestätigt.
   */
  gewinnanteile: { jahr: number; zeilen: Gewinnanteil[]; imJahr: Cents; bisHeute: Cents } | null;
  /** Für das Jahr zugeordnete Einkommensteuer, Soli und Kirchensteuer, Erstattungen abgezogen */
  gezahlt: Cents;
  /** Nach den persönlichen Angaben sind keine Vorauszahlungen festgesetzt: Die ganze Steuer kommt mit dem Bescheid */
  keineVorauszahlungen: boolean;
  /** Nur beim Gewerbebetrieb, ohne Berechnungsgrundlage ein Hinweis statt eines Betrags */
  gewerbe: null | "ohneHebesatz" | "mehrereBetriebe" | { hebesatz: Prozent; betrag: Cents; gezahlt: Cents; vorgeschlagen: boolean };
  umsatzsteuer: OffeneUmsatzsteuer;
  /** Angemeldet, noch nicht gezahlt; in der Zahllast der Übersicht steht sie nicht */
  sondervorauszahlungen: { jahr: number; betrag: Cents }[];
  /** Steuer- und Rücklagekonten */
  konten: Pick<Kontostand, "id" | "name" | "stand" | "datum" | "bankstand">[];
  /** Summe ihrer bekannten Stände; null, wenn keiner bekannt ist */
  vorhanden: Cents | null;
  /** null ohne Prozentsatz */
  ergebnis: Ruecklage | null;
}

function gewinnanteileBis({ gewinnanteile }: TaxpayerData, heute: string): SteuerRuecklageBericht["gewinnanteile"] {
  if (!gewinnanteile) return null;
  const imJahr = gewinnanteile.zeilen.reduce((summe, z) => summe + z.betrag, 0);
  return { ...gewinnanteile, imJahr, bisHeute: jahresbetragBis(imJahr, heute) };
}

/**
 * Das Werteblatt rechnet mit dem bisherigen Gewinn und dem ganzen Freibetrag (§ 11 GewStG). Bescheidwerte gelten nur für Anlage G.
 * `gewinn` ist der des eigenen Betriebs: Anteile an Gewinn und Verlust einer Mitunternehmerschaft gehören nicht in seinen
 * Gewerbeertrag (§ 9 Nr. 2, § 8 Nr. 8 GewStG), ihre Gewerbesteuer schuldet die Gesellschaft (§ 5 Abs. 1 Satz 3 GewStG).
 */
async function gewerbesteuerImJahr(company: Company, jahr: number, gewinn: Cents, gezahlt: Cents): Promise<SteuerRuecklageBericht["gewerbe"]> {
  const blatt = await einzelGewerbesteuerJahr(jahr, gewinn, company);
  if (!blatt) return null;
  if (blatt.mehrereBetriebe) return "mehrereBetriebe";
  if (!blatt.angaben || !blatt.steuer) return "ohneHebesatz";
  return { hebesatz: blatt.angaben.hebesatz, betrag: blatt.steuer.gewst, gezahlt, vorgeschlagen: !blatt.gespeichert };
}

/** null außerhalb des Einzelunternehmens; `heute` als JJJJ-MM-TT */
export async function steuerRuecklageBericht(heute: string): Promise<SteuerRuecklageBericht | null> {
  const company = await loadCompany();
  if (!isEinzelunternehmen(company.rechtsform)) return null;
  const jahr = kalenderjahr(heute);
  const [{ gewinn }, zahlungen, umsatzsteuer, sondervorauszahlungen, staende] = await Promise.all([
    gewinnImJahr(company, jahr),
    gezahlteSteuern([...PERSON_STEUERN, "gewst"], [jahr], heute),
    offeneUmsatzsteuer(heute),
    angemeldeteSondervorauszahlungen(heute),
    kontostaende(heute),
  ]);
  // Vorauszahlungen mindern die Steuer des Jahres, für das sie festgesetzt sind (§ 37 Abs. 1, § 36 Abs. 2 Nr. 1 EStG)
  const gezahlt = PERSON_STEUERN.reduce((summe, art) => summe + (zahlungen.get(`${art}-${jahr}`) ?? 0), 0);
  const gewerbe = await gewerbesteuerImJahr(company, jahr, gewinn, zahlungen.get(`gewst-${jahr}`) ?? 0);
  const konten = staende.konten.filter((k) => k.zweck === "steuer" || k.zweck === "ruecklage");
  const bekannt = konten.flatMap((k) => (k.stand === null ? [] : [k.stand]));
  const vorhanden = bekannt.length === 0 ? null : bekannt.reduce((summe, stand) => summe + stand, 0);
  const satz = company.taxpayer.ruecklageSatz ?? null;
  const gewinnanteile = gewinnanteileBis(company.taxpayer, heute);
  const ust = sondervorauszahlungen.reduce((summe, s) => summe + s.betrag, umsatzsteuer.betrag);
  return {
    jahr,
    satz,
    gewinn,
    gewinnanteile,
    gezahlt,
    keineVorauszahlungen: company.taxpayer.keineVorauszahlungen ?? false,
    gewerbe,
    umsatzsteuer,
    sondervorauszahlungen,
    konten: konten.map(({ id, name, stand, datum, bankstand }) => ({ id, name, stand, datum, bankstand })),
    vorhanden,
    ergebnis:
      satz === null
        ? null
        : steuerRuecklage({
            gewinn: gewinn + (gewinnanteile?.bisHeute ?? 0),
            satz,
            gezahlt,
            gewerbe: typeof gewerbe === "object" ? gewerbe : null,
            umsatzsteuer: ust,
            vorhanden,
          }),
  };
}
