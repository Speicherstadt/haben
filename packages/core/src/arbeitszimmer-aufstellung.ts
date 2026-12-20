import { formatEuro } from "./money.ts";
import {
  belegReferenz,
  jahrVon,
  MONATE,
  monatVon,
  PAUSCHALE_SATZ,
  summenVon,
  TRENNSATZ,
  verzeichnis,
  zeitraumText,
  type AufstellungEingabe,
  type AufstellungFlaeche,
  type AufstellungHalbjahr,
  type AufstellungKostenzeile,
  type AufstellungMonat,
  type AufstellungZeile,
  type ArbeitszimmerAufstellung,
} from "./arbeitszimmer-aufstellung-teile.ts";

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

export type {
  AufstellungBeleg,
  AufstellungBelegQuelle,
  AufstellungEingabe,
  AufstellungFlaeche,
  AufstellungHalbjahr,
  AufstellungKostenzeile,
  AufstellungMonat,
  AufstellungPauschale,
  AufstellungSummen,
  AufstellungZeile,
  ArbeitszimmerAufstellung,
} from "./arbeitszimmer-aufstellung-teile.ts";
export { belegKennung, belegKurztext, belegReferenz, flaecheWorte, TRENNSATZ, zeitraumText } from "./arbeitszimmer-aufstellung-teile.ts";

/** Monate eines Halbjahres mit ihren Zeilen und Summen; Monate ohne Zeile fehlen, das leere Halbjahr bleibt leer */
function halbjahr(vonMonat: number, bisMonat: number, zeilen: readonly AufstellungKostenzeile[]): AufstellungHalbjahr {
  const titel = zeitraumText({ von: vonMonat, bis: bisMonat });
  const monate: AufstellungMonat[] = [];
  for (const m of Array.from({ length: bisMonat - vonMonat + 1 }, (_, i) => vonMonat + i)) {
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
            quelldokument: z.beleg,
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
  const zeilenOhneFlaeche = imJahrSortiert.filter((z) => z.flaeche === null).length;
  for (const z of imJahrSortiert) {
    if (z.flaeche === null) continue;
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

  const hinweise: string[] = [];
  const gebuchtePauschale = pauschale && pauschale.betrag > 0 ? pauschale : null;
  const hatKosten = imJahr.length + ohneZahlung.length > 0;

  // #3523, #3573 Abzugsmethode: Ein Kasten, der tatsächliche Kosten und Jahrespauschale nebeneinander behauptet, steht
  // nicht mehr über den Blöcken — die Pauschale wird erst gezeigt, wenn sie gebucht ist, und dann trägt der Pauschale-Block
  // sie. Vor 2023 trägt der Hinweis unten den Grund. Sind beide gebucht (gesperrter Fehlerfall), steht dort der Trenn-Satz.
  if (gebuchtePauschale && hatKosten) {
    hinweise.push(TRENNSATZ);
  } else if (jahr >= 2023) {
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

  // #3576 Kopfzahlen: Quelldokumente aus dem Verzeichnis; Buchungsvorgänge sind die eindeutigen Belege der Zeilen (je
  // Monatsausprägung eines Dauerbelegs einer); Buchungspositionen sind alle Zeilen auf dem Blatt
  const buchungsvorgaenge = new Set(alle.map((z) => z.beleg)).size;

  return {
    kopf: {
      jahr,
      titel: `Jahresaufstellung Arbeitszimmer ${jahr}`,
      zeilen: imJahr.length,
      von,
      bis,
      zeitraum,
      quelldokumente: belege.length,
      buchungsvorgaenge,
      buchungspositionen: alle.length,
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
