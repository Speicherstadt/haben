import { type Cents, formatEuro, formatHundredths } from "./money.ts";

/*
 * Jahresaufstellung des häuslichen Arbeitszimmers (#2934, #3538, docs/pauschalen.md): ein Blatt für den Steuerberater, das
 * zeigt, wie sich die Aufwendungen zusammensetzen. Es rechnet nichts nach — die Beträge kommen je Buchungszeile aus dem
 * Journal, die Fläche aus `document_splits.allocation` der Entnahme (docs/adr/positionen-allocation.md). Pauschale und
 * tatsächliche Kosten stehen „anstelle“ voneinander (§ 4 Abs. 5 Satz 1 Nr. 6b Satz 3 EStG), das Wahlrecht gilt fürs Jahr
 * (BMF v. 15.8.2023, BStBl I S. 1551, Rn. 1). Deshalb zwei getrennte Wege und keine Gesamtsumme über beide Wege: Diese
 * Rückgabe addiert sie nicht, und die Vorlage setzt nur, was hier steht.
 *
 * Das Blatt hat drei Teile (#3538): Seite 1 mit Kopf, betriebenem Anteil, Abzugsmethode, Jahresübersicht nach Kostenart,
 * Belegverzeichnis und Umfang; danach je ein Halbjahr (Januar bis Juni, Juli bis Dezember) mit Monatssummen. Die Spalten je
 * Zeile sind Betr. netto, USt betr., Betr. brutto, Privat brutto und Gesamt; `betrieblich` bleibt der Betrag, mit dem die
 * Zeile in der Anlage EÜR (E6003101) steht, und wird nicht gedruckt. Bezugsbasis der Zeilen ist das wirksame Zahlungsdatum
 * (§ 11 Abs. 2 EStG); Belege ohne Zahlung stehen ohne Datum im Block „Ohne Zahlung“ und zählen in keine Summe.
 */

/**
 * Fläche einer Kostenzeile: Arbeitszimmer und ganze Wohnung in Quadratmetern (gespeichert in Tausendsteln, hier in qm),
 * `prozent` ist der betriebliche Anteil in Hundertsteln Prozent (1837 = 18,37 %, aufgerundet wie `flaechenSatz`).
 */
export interface AufstellungFlaeche {
  arbeitszimmer: number;
  wohnung: number;
  prozent: number;
}

/** Ein Eintrag im Belegverzeichnis: Kennung, Referenz und Kurztext, wie sie auf Seite 1 stehen */
export interface AufstellungBeleg {
  id: string;
  referenz: string;
  kurztext: string;
}

/** Die Rohangaben eines Belegs, aus denen der Kern Kennung, Referenz und Kurztext bildet (Blocker 4, #3538) */
export interface AufstellungBelegQuelle {
  /** stabiler Schlüssel: `documents.id` oder `journal:<entryId>` für eine Buchung ohne Beleg */
  id: string;
  rechnungsnummer: string | null;
  dateiname: string | null;
  belegdatum: string | null;
  lieferant: string | null;
  vorlagenname: string | null;
  beschreibung: string | null;
  dokumentId: string | null;
}

/**
 * Eine Zeile auf dem Blatt: Belegkennung und Referenz aus dem Verzeichnis, das wirksame Zahlungsdatum (null im Block „Ohne
 * Zahlung“), die Spalten Betr. netto / USt betr. / Betr. brutto / Privat brutto und daneben `betrieblich` als Betrag in
 * E6003101 (nicht gedruckt).
 */
export interface AufstellungKostenzeile {
  belegId: string;
  bezeichnung: string;
  referenz: string;
  /** wirksames Zahlungsdatum (YYYY-MM-DD, § 11 Abs. 2 EStG); null im Block „Ohne Zahlung“ */
  datum: string | null;
  netto: Cents;
  /** Umsatzsteuer auf den betrieblichen Anteil; nicht der abziehbare Teil (§ 15 Abs. 4 UStG) */
  steuer: Cents;
  /** Betr. brutto: netto + steuer; bei einer Zeile ohne Position aus der Buchung (ohnePosition) 0 */
  brutto: Cents;
  /** Betrag, mit dem die Zeile in der Anlage EÜR steht (E6003101); negativ bei einem Storno */
  betrieblich: Cents;
  /** Anteil, der als Entnahme gebucht ist; Privat brutto */
  privat: Cents;
  konto: string;
  /** Kennzahl der Anlage EÜR, heute immer E6003101 */
  zeile: string;
  flaeche: AufstellungFlaeche | null;
}

/** Eine Zeile, wie der Server sie liefert; Kennung und Referenz des Belegs stammen aus der Quelle */
export interface AufstellungZeile {
  /** Schlüssel der Belegquelle (`AufstellungBelegQuelle.id`) */
  beleg: string;
  bezeichnung: string;
  datum: string | null;
  netto: Cents;
  steuer: Cents;
  brutto: Cents;
  betrieblich: Cents;
  privat: Cents;
  konto: string;
  zeile: string;
  flaeche: AufstellungFlaeche | null;
}

export interface AufstellungSummen {
  netto: Cents;
  steuer: Cents;
  brutto: Cents;
  privat: Cents;
  gesamt: Cents;
}

export interface AufstellungMonat {
  monat: number;
  name: string;
  zeilen: AufstellungKostenzeile[];
  summe: AufstellungSummen;
}

export interface AufstellungHalbjahr {
  titel: string;
  monate: AufstellungMonat[];
  summe: AufstellungSummen;
}

/** Die gebuchte Jahrespauschale des Jahres nach Storno; `null`, wenn keine gebucht ist */
export interface AufstellungPauschale {
  betrag: Cents;
  monate: number[];
}

export interface AufstellungEingabe {
  jahr: number;
  /** wirksame Zeilen (Zahlungsdatum, § 11 Abs. 2 EStG); dürfen fremde Jahre tragen (Wachposten) */
  kosten: readonly AufstellungZeile[];
  /** Zeilen mit `datum === null`: Beleg ohne Zahlung, zählen in keine Summe */
  ohneZahlung: readonly AufstellungZeile[];
  /** alle Belegquellen zu den Zeilen; fehlt eine, gilt ein leerer Ersatz (Referenz aus dem Datum) */
  belege: readonly AufstellungBelegQuelle[];
  pauschale: AufstellungPauschale | null;
  /** gebuchte Vorsteuerzeilen derselben Buchungen (Blocker 3) */
  vorsteuerAbziehbar: Cents;
}

export interface ArbeitszimmerAufstellung {
  kopf: {
    jahr: number;
    titel: string;
    /** Zeilen des Jahres auf den Halbjahren, je Buchungszeile eine (ein Beleg mit zwei Zahlungen zählt zwei); „Ohne Zahlung“ zählt nicht */
    zeilen: number;
    von: string | null;
    bis: string | null;
    zeitraum: string | null;
  };
  zusammenfassung: AufstellungSummen & { vorsteuerAbziehbar: Cents };
  konten: string[];
  flaechen: { flaeche: AufstellungFlaeche; von: number; bis: number }[];
  zeilenOhneFlaeche: number;
  /** immer zwei: Januar bis Juni und Juli bis Dezember; leere Halbjahre tragen `monate: []` und Summen 0 */
  halbjahre: AufstellungHalbjahr[];
  ausserhalb: { titel: string; zeilen: AufstellungKostenzeile[] } | null;
  ohneZahlung: AufstellungKostenzeile[];
  jahresuebersicht: { buchung: string; summe: AufstellungSummen }[];
  belege: AufstellungBeleg[];
  pauschale: (AufstellungPauschale & { satz: string }) | null;
  hinweise: string[];
}

const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

/** Satz aus § 4 Abs. 5 Satz 1 Nr. 6b Sätze 3 und 4 EStG; er nennt den Betrag, nicht den gebuchten */
const PAUSCHALE_SATZ =
  "Die Jahrespauschale beträgt 1.260 € im Jahr und ermäßigt sich um 105 € für jeden vollen Kalendermonat, in dem das Arbeitszimmer nicht der Mittelpunkt der gesamten betrieblichen Tätigkeit war (§ 4 Abs. 5 Satz 1 Nr. 6b Sätze 3 und 4 EStG).";

/** Der Satz, der die beiden Wege trennt: Er steht vor den Blöcken, nicht als Summe darunter */
const LEITSATZ =
  "Jahrespauschale und tatsächliche Kosten stehen anstelle voneinander (§ 4 Abs. 5 Satz 1 Nr. 6b Satz 3 EStG), das Wahlrecht gilt für das Jahr (BMF v. 15.8.2023, Rn. 1). In die Zeile E6003101 gehört nur eines von beidem; dieses Blatt zeigt beide getrennt und addiert sie nicht.";

const NULLSUMME: AufstellungSummen = { netto: 0, steuer: 0, brutto: 0, privat: 0, gesamt: 0 };

/** Zeitraum in Worten: „Januar bis Juni“, bei einem Monat nur „Mai“ */
export function zeitraumText({ von, bis }: { von: number; bis: number }): string {
  return von === bis ? MONATE[von - 1]! : `${MONATE[von - 1]} bis ${MONATE[bis - 1]}`;
}

/** Datum in Worten: 2026-01-10 → 10.01.2026 */
const tagText = (iso: string): string => iso.split("-").reverse().join(".");

/** Fläche in Worten: „16,00 von 48,00 qm“; die Zeile trägt Meter, keine Tausendstel */
export const flaecheWorte = (flaeche: AufstellungFlaeche): string =>
  `${formatHundredths(Math.round(flaeche.arbeitszimmer * 100))} von ${formatHundredths(Math.round(flaeche.wohnung * 100))} qm`;

/** Belegkennung aus dem Index: 0 → A, 25 → Z, 26 → AA, 27 → AB (Basis 26 ohne Ziffern) */
export function belegKennung(index: number): string {
  let n = index;
  let text = "";
  do {
    text = String.fromCharCode(65 + (n % 26)) + text;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return text;
}

/**
 * Referenz eines Belegs (Blocker 4, #3538): Rechnungsnummer (getrimmt, nicht leer) → Dateiname (#3485) → „Beleg vom
 * {Belegdatum}“. Das Datum kommt aus `documents.documentDate`; fehlt es, aus dem wirksamen Datum der ersten Zeile; fehlt
 * auch das, steht „Beleg ohne Datum“.
 */
export function belegReferenz(quelle: AufstellungBelegQuelle, erstesDatum: string | null): string {
  const nummer = (quelle.rechnungsnummer ?? "").trim();
  if (nummer !== "") return nummer;
  const datei = (quelle.dateiname ?? "").trim();
  if (datei !== "") return datei;
  const datum = (quelle.belegdatum ?? "").trim() !== "" ? quelle.belegdatum : erstesDatum;
  return datum ? `Beleg vom ${tagText(datum)}` : "Beleg ohne Datum";
}

/**
 * Kurztext eines Belegs: „Lieferant · Vorlage/Bezeichnung“, leere Teile entfallen; ohne beide Teile ein Strich. Bei einem
 * Dauerbeleg steht der Vorlagenname, sonst die erste nicht-leere Positionsbeschreibung.
 */
export function belegKurztext(quelle: AufstellungBelegQuelle): string {
  const lieferant = (quelle.lieferant ?? "").trim();
  const zweiter = (quelle.vorlagenname ?? "").trim() || (quelle.beschreibung ?? "").trim();
  const teile = [lieferant, zweiter].filter((t) => t !== "");
  return teile.length === 0 ? "–" : teile.join(" · ");
}

const jahrVon = (datum: string): number => Number(datum.slice(0, 4));

/** Monat eines Zahlungsdatums, 1 bis 12; ein unlesbares Datum zählt als 0 (kein Zeitraum) */
const monatVon = (datum: string): number => {
  const monat = Number(datum.slice(5, 7));
  return Number.isInteger(monat) && monat >= 1 && monat <= 12 ? monat : 0;
};

const summenVon = (zeilen: readonly AufstellungKostenzeile[]): AufstellungSummen =>
  zeilen.reduce<AufstellungSummen>(
    (summe, z) => ({
      netto: summe.netto + z.netto,
      steuer: summe.steuer + z.steuer,
      brutto: summe.brutto + z.brutto,
      privat: summe.privat + z.privat,
      gesamt: summe.gesamt + z.brutto + z.privat,
    }),
    { ...NULLSUMME },
  );

/**
 * Verzeichnis und Reihenfolge der Belege (Blocker 4.1): nach dem ersten Auftreten auf dem Blatt, also wirksames Datum der
 * ersten Zeile aufsteigend, innerhalb desselben Tages die Zeilenreihenfolge (Journal); Belege ohne Datum folgen danach,
 * sortiert nach Referenz. Jeder Beleg mit mindestens einer Zeile hat eine Kennung, auch der Block „Ohne Zahlung“.
 */
function verzeichnis(
  quellen: readonly AufstellungBelegQuelle[],
  zeilen: readonly { quelle: string; datum: string | null; index: number }[],
): { belege: AufstellungBeleg[]; vonQuelle: Map<string, AufstellungBeleg> } {
  const quelleVon = new Map<string, AufstellungBelegQuelle>();
  for (const q of quellen) quelleVon.set(q.id, q);
  const erste = new Map<string, { datum: string | null; index: number; reihenfolge: number }>();
  for (const z of zeilen) {
    if (erste.has(z.quelle)) continue;
    erste.set(z.quelle, { datum: z.datum, index: erste.size, reihenfolge: z.index });
  }
  const eintraege = [...erste.entries()].map(([id, wert]) => {
    const quelle =
      quelleVon.get(id) ??
      ({
        id,
        rechnungsnummer: null,
        dateiname: null,
        belegdatum: null,
        lieferant: null,
        vorlagenname: null,
        beschreibung: null,
        dokumentId: null,
      } as AufstellungBelegQuelle);
    const referenz = belegReferenz(quelle, wert.datum);
    const kurztext = belegKurztext(quelle);
    const dokumentId = quelle.dokumentId ?? "";
    return { quelle, wert, referenz, kurztext, dokumentId };
  });
  eintraege.sort((a, b) => {
    const aDatiert = a.wert.datum !== null;
    const bDatiert = b.wert.datum !== null;
    if (aDatiert && bDatiert) {
      const tag = a.wert.datum!.localeCompare(b.wert.datum!);
      if (tag !== 0) return tag;
      // Innerhalb desselben Tages die Zeilenreihenfolge des Journals (die Eingabe kommt in dieser Reihenfolge)
      if (a.wert.reihenfolge !== b.wert.reihenfolge) return a.wert.reihenfolge - b.wert.reihenfolge;
      return a.dokumentId.localeCompare(b.dokumentId);
    }
    if (aDatiert !== bDatiert) return aDatiert ? -1 : 1;
    // Belege ohne Datum: nach Referenz, dann documents.id
    const ref = a.referenz.localeCompare(b.referenz);
    if (ref !== 0) return ref;
    return a.dokumentId.localeCompare(b.dokumentId);
  });
  const belege: AufstellungBeleg[] = [];
  const vonQuelle = new Map<string, AufstellungBeleg>();
  eintraege.forEach((e, i) => {
    const beleg: AufstellungBeleg = { id: belegKennung(i), referenz: e.referenz, kurztext: e.kurztext };
    belege.push(beleg);
    vonQuelle.set(e.quelle.id, beleg);
  });
  return { belege, vonQuelle };
}

/** Monate eines Halbjahres mit ihren Zeilen und Summen; Monate ohne Zeile fehlen, das leere Halbjahr bleibt leer */
function halbjahr(vonMonat: number, bisMonat: number, zeilen: readonly AufstellungKostenzeile[]): AufstellungHalbjahr {
  const titel = zeitraumText({ von: vonMonat, bis: bisMonat });
  const monate: AufstellungMonat[] = [];
  for (let m = vonMonat; m <= bisMonat; m++) {
    const desMonats = zeilen.filter((z) => z.datum !== null && monatVon(z.datum) === m);
    if (desMonats.length === 0) continue;
    monate.push({ monat: m, name: MONATE[m - 1]!, zeilen: desMonats, summe: summenVon(desMonats) });
  }
  return { titel, monate, summe: summenVon(monate.flatMap((x) => x.zeilen)) };
}

/**
 * Die Aufstellung eines Jahres (#3538): Kopf, Zusammenfassung, Konten, Flächen, zwei Halbjahre mit Monatssummen,
 * Jahresübersicht nach Kostenart, Belegverzeichnis, Pauschale und Hinweise. Die globale Summe ist `zusammenfassung` über die
 * Zeilen des Jahres; die Pauschale wird nicht dazu addiert.
 */
export function arbeitszimmerAufstellung(eingabe: AufstellungEingabe): ArbeitszimmerAufstellung {
  const { jahr, pauschale } = eingabe;
  const alle = [...eingabe.kosten, ...eingabe.ohneZahlung];

  // Eine Zeile, deren wirksames Datum nicht im Jahr des Blattes liegt, gehört nicht in dessen Halbjahre: Sie stünde sonst
  // als Januar-Aufwand des Vorjahres auf dem Blatt. Sie verschwindet aber auch nicht, sondern bekommt einen eigenen Block.
  const imJahrRoh = alle.filter((z) => z.datum !== null && jahrVon(z.datum) === jahr);
  const ausserhalbRoh = alle.filter((z) => z.datum !== null && jahrVon(z.datum) !== jahr);
  const ohneZahlungRoh = alle.filter((z) => z.datum === null);

  // Belegverzeichnis über alle Zeilen, die auf das Blatt kommen; Eingabereihenfolge stabil nach Datum
  const sortiert = [...alle].sort((a, b) => (a.datum ?? "").localeCompare(b.datum ?? ""));
  const { belege, vonQuelle } = verzeichnis(
    eingabe.belege,
    sortiert.map((z, index) => ({ quelle: z.beleg, datum: z.datum, index })),
  );
  const alsZeile = (z: AufstellungZeile): AufstellungKostenzeile => {
    const beleg = vonQuelle.get(z.beleg);
    return {
      belegId: beleg?.id ?? "A",
      bezeichnung: z.bezeichnung,
      referenz:
        beleg?.referenz ??
        belegReferenz(
          {
            id: z.beleg,
            rechnungsnummer: null,
            dateiname: null,
            belegdatum: null,
            lieferant: null,
            vorlagenname: null,
            beschreibung: null,
            dokumentId: null,
          },
          z.datum,
        ),
      datum: z.datum,
      netto: z.netto,
      steuer: z.steuer,
      brutto: z.brutto,
      betrieblich: z.betrieblich,
      privat: z.privat,
      konto: z.konto,
      zeile: z.zeile,
      flaeche: z.flaeche,
    };
  };
  const imJahr = imJahrRoh.map(alsZeile);
  const ausserhalb = ausserhalbRoh.map(alsZeile);
  const ohneZahlung = ohneZahlungRoh.map(alsZeile);

  // Formfehler nicht möglich: die Reihenfolge imJahr folgt der Datumsreihenfolge der Eingabe (stabil sortiert)
  const sortiertNachDatum = (zeilen: readonly AufstellungKostenzeile[]): AufstellungKostenzeile[] =>
    [...zeilen].sort((a, b) => (a.datum ?? "").localeCompare(b.datum ?? ""));
  const imJahrSortiert = sortiertNachDatum(imJahr);
  const zusammenfassung = { ...summenVon(imJahrSortiert), vorsteuerAbziehbar: eingabe.vorsteuerAbziehbar };

  const daten = imJahrSortiert.map((z) => z.datum!).sort((a, b) => a.localeCompare(b));
  const von = daten[0] ?? null;
  const bis = daten[daten.length - 1] ?? null;
  const vonMonat = von ? monatVon(von) : 0;
  const bisMonat = bis ? monatVon(bis) : 0;
  const zeitraum = von && bis && vonMonat >= 1 && bisMonat >= 1 ? `${zeitraumText({ von: vonMonat, bis: bisMonat })} ${jahr}` : null;

  const konten = [...new Set(imJahrSortiert.map((z) => z.konto))].sort();

  // Flächen aus den Zeilen des Jahres, sortiert nach dem ersten Monat wie früher die Abschnitte
  const jeFlaeche = new Map<string, { flaeche: AufstellungFlaeche; von: number; bis: number }>();
  let zeilenOhneFlaeche = 0;
  for (const z of imJahrSortiert) {
    if (z.flaeche === null) {
      zeilenOhneFlaeche++;
      continue;
    }
    const key = `${z.flaeche.arbeitszimmer}|${z.flaeche.wohnung}`;
    const monat = z.datum ? monatVon(z.datum) : 0;
    const vorhanden = jeFlaeche.get(key);
    if (vorhanden) {
      if (monat >= 1) {
        vorhanden.von = Math.min(vorhanden.von, monat);
        vorhanden.bis = Math.max(vorhanden.bis, monat);
      }
    } else {
      jeFlaeche.set(key, { flaeche: z.flaeche, von: Math.max(monat, 1), bis: monat >= 1 ? monat : 12 });
    }
  }
  const flaechen = [...jeFlaeche.entries()].sort(([ka, a], [kb, b]) => a.von - b.von || a.bis - b.bis || ka.localeCompare(kb)).map(([, wert]) => wert);

  // Jahresübersicht nach Kostenart: Gruppierung nach Bezeichnung, Reihenfolge des ersten Vorkommens
  const uebersicht = new Map<string, AufstellungKostenzeile[]>();
  for (const z of imJahrSortiert) {
    const liste = uebersicht.get(z.bezeichnung) ?? [];
    liste.push(z);
    uebersicht.set(z.bezeichnung, liste);
  }
  const jahresuebersicht = [...uebersicht.entries()].map(([buchung, zeilen]) => ({ buchung, summe: summenVon(zeilen) }));

  const hinweise: string[] = [LEITSATZ];
  const gebuchtePauschale = pauschale && pauschale.betrag > 0 ? pauschale : null;
  const hatKosten = imJahr.length + ohneZahlung.length > 0;

  // #3523 Abzugsmethode: nur bei tatsächlichen Kosten bzw. nur bei Pauschale; vor 2023 trägt der Hinweis unten den Grund.
  // Sind beide gebucht (gesperrter Fehlerfall), trägt der Leitsatz den Trenn-Satz.
  if (jahr >= 2023 && !(gebuchtePauschale && hatKosten)) {
    if (gebuchtePauschale) {
      hinweise.push(
        `Gewählte Abzugsmethode für ${jahr}: Jahrespauschale nach § 4 Abs. 5 Satz 1 Nr. 6b EStG; tatsächliche Aufwendungen werden nicht angesetzt.`,
      );
    } else if (hatKosten) {
      hinweise.push(
        `Gewählte Abzugsmethode für ${jahr}: Tatsächliche Aufwendungen gemäß § 4 Abs. 5 Satz 1 Nr. 6b EStG. Die Jahrespauschale wird nicht in Anspruch genommen.`,
      );
    }
  }

  hinweise.push(
    "Ein Anteil, der als Miete für Geschäftsräume gebucht ist, steht in der Zeile E6003201 und deshalb nicht auf diesem Blatt: Hier stehen nur Aufwendungen der Kategorie Häusliches Arbeitszimmer.",
  );
  // Der Satz, der die fehlende Handeingabe ersetzt (#3000): Die Monate mit Mittelpunkt stehen bei tatsächlichen Kosten nirgends
  hinweise.push(
    "Welche Monate das Zimmer Mittelpunkt der gesamten betrieblichen Tätigkeit war, führt dieses Blatt bei tatsächlichen Kosten nicht: Die Monate mit Mittelpunkt stehen nur an der Pauschalenbuchung (§ 4 Abs. 7 EStG führt die Aufzeichnungen der Betrieb).",
  );

  // Die Jahrespauschale gibt es erst ab 2023; ohne den Satz sucht man in einem älteren Jahr vergeblich nach ihr
  if (jahr < 2023 && pauschale === null)
    hinweise.push(`Die Jahrespauschale gibt es erst ab 2023. Für ${jahr} zeigt das Blatt deshalb nur die tatsächlichen Aufwendungen.`);

  if (ausserhalb.length > 0) {
    const jahre = [...new Set(ausserhalb.map((z) => jahrVon(z.datum!)))].sort((a, b) => a - b);
    hinweise.push(
      `Aufwendungen mit Zahlungsdatum in ${jahre.join(", ")} stehen in einem eigenen Block: Sie liegen außerhalb des Jahres ${jahr} und gehören nicht in dessen Halbjahre. ` +
        "In die Zeile E6003101 gehören nur Aufwendungen des Jahres; Zahlungsdatum und Jahr prüfen.",
    );
  }

  // Eine Pauschale über 0,00 € ist keine: Sie stünde als Zeile über null Euro mit dem vollen Gesetzestext auf dem Blatt.
  if (pauschale !== null && gebuchtePauschale === null)
    hinweise.push(
      `Für ${jahr} ist keine Jahrespauschale über 0,00 € gebucht: Ohne Betrag steht sie nicht auf diesem Blatt, und in die Zeile E6003101 gehören die tatsächlichen Kosten.`,
    );

  if (imJahr.length === 0 && ohneZahlung.length === 0)
    hinweise.push(
      "Für das Arbeitszimmer sind in diesem Jahr keine Aufwendungen gebucht. Steht der Anteil noch in der Zeile der Miete, gehört er nicht hierher.",
    );

  if (ohneZahlung.length > 0) {
    // Je Beleg einmal, mit Kennung, Referenz und Betrag; das Datum der Belegbuchung steht bewusst nicht dabei (die Belege
    // haben kein Zahlungsdatum, und die Belegbuchung ist keine Zahlung nach § 11 Abs. 2 EStG)
    const jeBeleg = new Map<string, { referenz: string; betrag: number }>();
    for (const z of ohneZahlung) {
      const vorhanden = jeBeleg.get(z.belegId);
      if (vorhanden) vorhanden.betrag += z.betrieblich;
      else jeBeleg.set(z.belegId, { referenz: z.referenz, betrag: z.betrieblich });
    }
    const teile = [...jeBeleg.entries()].map(([id, w]) => `${id} (${w.referenz}) über ${formatEuro(Math.abs(w.betrag))}`);
    hinweise.push(
      `Ohne Zahlung gebucht: ${teile.join(", ")}. Diese Belege stehen ohne Datum im Block „Ohne Zahlung“ und zählen in keine Summe dieses Blattes: Nach § 11 Abs. 2 EStG zählen Aufwendungen erst mit der Zahlung.`,
    );
  }

  const ausserhalbBlock = ausserhalb.length > 0 ? { titel: `Außerhalb des Jahres ${jahr}`, zeilen: sortiertNachDatum(ausserhalb) } : null;

  return {
    kopf: {
      jahr,
      titel: `Jahresaufstellung Arbeitszimmer ${jahr}`,
      zeilen: imJahr.length,
      von,
      bis,
      zeitraum,
    },
    zusammenfassung,
    konten,
    flaechen,
    zeilenOhneFlaeche,
    halbjahre: [halbjahr(1, 6, imJahrSortiert), halbjahr(7, 12, imJahrSortiert)],
    ausserhalb: ausserhalbBlock,
    ohneZahlung,
    jahresuebersicht,
    belege,
    pauschale: gebuchtePauschale ? { ...gebuchtePauschale, satz: PAUSCHALE_SATZ } : null,
    hinweise,
  };
}
