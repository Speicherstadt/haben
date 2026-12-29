import { ACCOUNTS, type Bargruendung, KAPITAL_KONTEN, type Kontenrahmen } from "@haben/core";
import type { EbilanzKontensaldo } from "./kontennachweis.ts";
import type { EbilanzInput } from "./xbrl.ts";

/*
 * Eröffnungsbilanz einer bar gegründeten GmbH oder UG für das Finanzamt (§ 5b Abs. 1 Satz 4 EStG,
 * https://www.gesetze-im-internet.de/estg/__5b.html), aus denselben Angaben wie das PDF (eroeffnungsbilanz in @haben/core).
 *
 * Positionen nach der Taxonomie 6.9 und 6.10 (de-gaap-ci, Bezeichnungen und Erläuterungen): „eingeforderte noch ausstehende
 * Kapitaleinlagen“ unter den Forderungen und „nicht eingeforderte ausstehende Einlagen (offen passivisch abgesetzt)“, positiv
 * mit Gewicht −1. Was sie sonst vom Jahresabschluss unterscheidet, steht in gcd.ts und xbrl.ts an `eroeffnung`.
 */
const POSITIONEN = {
  gesellschafter: "bs.ass.currAss.receiv.other.unpaidCapital",
  gezeichnet: "bs.eqLiab.equity.subscribed.corp",
  nichtEingefordert: "bs.eqLiab.equity.subscribed.unpaidCap",
} as const;

/** Werte und Kontennachweis; ohne `gebucht` gibt es kein Konto, das den Stand am Gründungstag belegt */
export function eroeffnungsbilanzDaten(
  { stammkapital, eingefordert }: Bargruendung,
  gebucht: { kontenrahmen: Kontenrahmen; kontoName: (account: string) => string } | null,
): Pick<EbilanzInput, "eroeffnung" | "werte" | "konten" | "bvv" | "anlagen"> {
  const betraege = { gesellschafter: eingefordert, gezeichnet: stammkapital, nichtEingefordert: stammkapital - eingefordert };
  const zeilen = Object.entries(POSITIONEN).map(([teil, position]) => ({ teil: teil as keyof typeof POSITIONEN, position }));
  const konten = (kontenrahmen: Kontenrahmen) => ({ ...KAPITAL_KONTEN[kontenrahmen], gesellschafter: ACCOUNTS[kontenrahmen].gesellschafter });
  return {
    eroeffnung: true,
    werte: Object.fromEntries(zeilen.map(({ teil, position }) => [position, betraege[teil]])),
    konten: gebucht
      ? zeilen.map(({ teil, position }): EbilanzKontensaldo => {
          const account = konten(gebucht.kontenrahmen)[teil];
          return { account, name: gebucht.kontoName(account), position, betrag: betraege[teil] };
        })
      : [],
    bvv: { eigenkapitalVorjahr: 0, ausschuettungen: 0, einlagen: eingefordert },
    anlagen: [],
  };
}
