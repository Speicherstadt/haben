import { depreciationSchedule, type ScheduleAsset, type ScheduleYear } from "./afa.ts";
import { alsHergestellt } from "./afa-herstellung.ts";
import { additionParts, additionsIn, costUntil, hasSeparateAdditions, withFirstYearAdditions } from "./afa-nachtrag.ts";
import { afaJahr as wirtschaftsjahrVon } from "./afa-stufenplan.ts";
import { EBILANZ_KONTEN } from "./ebilanz.ts";
import type { Cents } from "./money.ts";
import type { Kontenrahmen } from "./posting.ts";

/* Anlagenspiegel für die E-Bilanz (ebilanz.ts ordnet die Anlagekonten den Positionen zu) */

/** Eine Zeile des Anlagenspiegels: Anschaffungskosten und AfA je Bilanzposition, brutto, Beträge positiv */
export interface AnlagenspiegelZeile {
  /** Bilanzposition unter bs.ass.fixAss, z. B. bs.ass.fixAss.tan.otherEquipm.passengerCars */
  position: string;
  akAnfang: Cents;
  zugaenge: Cents;
  /** Anschaffungskosten der Abgänge */
  abgaenge: Cents;
  afaAnfang: Cents;
  afaJahr: Cents;
  sonderAfa?: Cents;
  /** Kumulierte AfA der Abgänge */
  afaAbgaenge: Cents;
  /** Umbuchung zwischen Positionen, etwa einer Anlage im Bau bei ihrer Fertigstellung (#3466); fehlt ohne */
  umbuchungen?: Cents;
}

/**
 * Anlagenspiegel einer Anlage im Jahr aus ihrem Abschreibungsplan (afa.ts), brutto mit den Anschaffungskosten. Eine
 * übernommene Anlage bringt ihre Anschaffungskosten mit; die AfA vor der Übernahme ist der Unterschied zum Buchwert.
 * GWG und Sammelposten scheiden aus, sobald sie abgeschrieben sind, im Jahr der letzten AfA (übliche Darstellung, der
 * Buchwert ist dann 0); andere Anlagen bleiben bis zum Abgang. Nachträgliche Anschaffungskosten (#3938) sind Zugang ihres
 * Jahres, bei GWG und Sammelposten jeweils mit eigenem Ausscheiden. null: im Jahr nicht im Bestand.
 */
export function anlagenspiegelZeile(
  kontenrahmen: Kontenrahmen,
  eingabe: ScheduleAsset & { account: string },
  schedule: readonly ScheduleYear[],
  year: number,
): AnlagenspiegelZeile | null {
  const asset = { ...withFirstYearAdditions(eingabe), account: eingabe.account };
  if (asset.additions?.length && hasSeparateAdditions(asset.method)) {
    const teile = additionParts(asset).map((teil) => anlagenspiegelZeile(kontenrahmen, { ...teil, account: asset.account }, depreciationSchedule(teil), year));
    return teile.reduce((summe, teil) => (summe && teil ? addiert(summe, teil) : (summe ?? teil)), null);
  }
  const position = EBILANZ_KONTEN[kontenrahmen][asset.account]?.[0];
  if (!position) throw new Error(`Anlagekonto ${asset.account} hat keine Position in der E-Bilanz`);
  const start = wirtschaftsjahrVon(asset.opening?.date ?? asset.acquisitionDate, asset);
  const row = schedule.find((r) => r.year === year);
  const last = schedule.at(-1);
  const written = asset.method === "gwg" || asset.method === "sammelposten";
  // Abgang im Jahr: verkauft oder entnommen, bei GWG und Sammelposten auch das Jahr der letzten AfA
  const leaves =
    (asset.disposalDate && asset.method !== "sammelposten" ? wirtschaftsjahrVon(asset.disposalDate, asset) : null) ?? (written ? last?.year : null);
  if (year < start || (leaves != null && year > leaves)) return null;
  const cost = costUntil(asset, year);
  const zugaenge = (start < year || asset.opening ? 0 : asset.cost) + additionsIn(asset, year);
  const akAnfang = cost - zugaenge;
  const bookValueStart = row ? row.opening : 0;
  const afaJahr = (row?.depreciation ?? 0) + (row?.specialDepreciation ?? 0);
  const gone = leaves === year;
  return {
    position,
    akAnfang,
    zugaenge,
    abgaenge: gone ? cost : 0,
    afaAnfang: akAnfang - bookValueStart,
    afaJahr,
    ...(row?.specialDepreciation ? { sonderAfa: row.specialDepreciation } : {}),
    // Beim Abgang ist alles bis auf den Restbuchwert abgeschrieben; der Restbuchwert geht als Aufwand ab
    afaAbgaenge: gone ? cost - (row?.disposal ?? 0) : 0,
  };
}

/**
 * Eine Anlage im Bau (#3466): `constructionStart` ist der Tag der ersten Kosten, `fertig` ob `acquisitionDate` schon die
 * Fertigstellung ist; `herabsetzung` nach § 7g Abs. 2 EStG mindert wie bei jeder Anlage den Zugang ihres Anlagekontos.
 */
export interface AnlagenspiegelBau {
  constructionAccount: string;
  constructionStart: string;
  fertig: boolean;
  herabsetzung?: Cents;
}

/**
 * Anlagenspiegel einer Anlage im Bau: bis zum Jahr der Fertigstellung ihre Kosten als Zugang unter der Position des Kontos im
 * Bau („Anlagen im Bau“, § 266 Abs. 2 A.II.4 HGB), im Jahr der Fertigstellung die Herstellungskosten als Umbuchung auf die
 * Position des Anlagekontos (§ 284 Abs. 3 HGB), danach wie jede Anlage. `eingabe.cost` sind die Kosten des ersten Belegs, ohne
 * Herabsetzung. Leer vor den ersten Kosten.
 */
export function anlagenspiegelBau(
  kontenrahmen: Kontenrahmen,
  eingabe: ScheduleAsset & { account: string },
  bau: AnlagenspiegelBau,
  schedule: readonly ScheduleYear[],
  year: number,
): AnlagenspiegelZeile[] {
  const jahr = (datum: string) => wirtschaftsjahrVon(datum, eingabe);
  const start = jahr(bau.constructionStart);
  const fertig = bau.fertig ? jahr(eingabe.acquisitionDate) : Number.POSITIVE_INFINITY;
  if (year < start) return [];
  const hergestellt = alsHergestellt(eingabe);
  const anlage = { ...hergestellt, cost: hergestellt.cost - (bau.herabsetzung ?? 0), account: eingabe.account };
  if (year > fertig) {
    const zeile = anlagenspiegelZeile(kontenrahmen, anlage, schedule, year);
    return zeile ? [zeile] : [];
  }
  const position = EBILANZ_KONTEN[kontenrahmen][bau.constructionAccount]?.[0];
  if (!position) throw new Error(`Konto im Bau ${bau.constructionAccount} hat keine Position in der E-Bilanz`);
  const akAnfang = year > start ? costUntil(eingabe, year - 1) : 0;
  const leer = { abgaenge: 0, afaAnfang: 0, afaJahr: 0, afaAbgaenge: 0 };
  if (year < fertig) return [{ position, akAnfang, zugaenge: costUntil(eingabe, year) - akAnfang, ...leer }];
  // Die Zeile des Anlagekontos zählte die Herstellungskosten als Zugang; sie kommen aber aus der Umbuchung
  const zeile = anlagenspiegelZeile(kontenrahmen, anlage, schedule, year)!;
  return [
    { position, akAnfang, zugaenge: hergestellt.cost - akAnfang, ...leer, umbuchungen: -hergestellt.cost },
    { ...zeile, zugaenge: zeile.zugaenge - hergestellt.cost, umbuchungen: hergestellt.cost },
  ];
}

const addiert = (a: AnlagenspiegelZeile, b: AnlagenspiegelZeile): AnlagenspiegelZeile => ({
  position: a.position,
  akAnfang: a.akAnfang + b.akAnfang,
  zugaenge: a.zugaenge + b.zugaenge,
  abgaenge: a.abgaenge + b.abgaenge,
  afaAnfang: a.afaAnfang + b.afaAnfang,
  afaJahr: a.afaJahr + b.afaJahr,
  afaAbgaenge: a.afaAbgaenge + b.afaAbgaenge,
});
