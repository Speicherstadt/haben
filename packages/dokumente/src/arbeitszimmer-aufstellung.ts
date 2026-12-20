import { join } from "node:path";
import { type ArbeitszimmerAufstellung, type AufstellungKostenzeile, formatHundredths, zeitraumText } from "@haben/core";
import { formatDate } from "./format.ts";
import { compileWith, getCompiler, PACKAGE_DIR } from "./typst-compiler.ts";

/*
 * Jahresaufstellung des häuslichen Arbeitszimmers als PDF/A-3b (#2934, #3538). Die Zahlen und Texte kommen fertig aus
 * `arbeitszimmerAufstellung` in @haben/core; hier wird nur formatiert, templates/arbeitszimmer-aufstellung.typ setzt. Die
 * Vorlage rechnet nichts: Jede Summe auf dem Blatt ist die Summe, die die reine Funktion geliefert hat.
 */

/** Die Anschrift des Betriebs aus den Firmendaten (`company.strasse`, `company.plz`, `company.ort`), Leerteile entfallen */
export interface AufstellungFirma {
  name: string;
  strasse: string;
  plz: string;
  ort: string;
}

const MILLIMETER_ZEICHEN = "m²";

/** Quadratmeter mit zwei Nachkommastellen: 14.77 → „14,77“; die Kernfunktion liefert Meter, keine Tausendstel */
const qm = (meter: number) => formatHundredths(Math.round(meter * 100));

/** Anschriftzeile: „Beispielweg 12, 12345 Musterstadt“; fehlende Teile fallen weg, alle leer ergibt leer */
function anschriftText(firma: AufstellungFirma): string {
  const strasse = firma.strasse.trim();
  const ort = [firma.plz.trim(), firma.ort.trim()].filter((t) => t !== "").join(" ");
  return [strasse, ort].filter((t) => t !== "").join(", ");
}

/** Eine Fläche in Worten: „Arbeitszimmer 15,00 m² / Wohnung 75,00 m²“ */
const flaecheWorte = (flaeche: NonNullable<AufstellungKostenzeile["flaeche"]>): string =>
  `Arbeitszimmer ${qm(flaeche.arbeitszimmer)} ${MILLIMETER_ZEICHEN} / Wohnung ${qm(flaeche.wohnung)} ${MILLIMETER_ZEICHEN}`;

/** Flächenangaben im Band: je Fläche eine Zeile mit Anteil und Zeitraum, dazu Zeilen ohne Fläche */
function flaechenZeilen(a: ArbeitszimmerAufstellung): string[] {
  const zeilen = a.flaechen.map((f) => {
    const basis = `${flaecheWorte(f.flaeche)} · Flächenanteil ${formatHundredths(f.flaeche.prozent)} %`;
    return a.flaechen.length > 1 ? `${basis} · ${zeitraumText({ von: f.von, bis: f.bis })}` : basis;
  });
  if (a.zeilenOhneFlaeche > 0) zeilen.push(`${a.zeilenOhneFlaeche} ${a.zeilenOhneFlaeche === 1 ? "Buchung" : "Buchungen"} ohne Fläche`);
  return zeilen;
}

/** Eine Zeile der Tabellen mit fertig formatierten Beträgen */
function tabellenZeile(z: AufstellungKostenzeile) {
  return {
    datum: z.datum ? formatDate(z.datum) : "–",
    id: z.belegId,
    buchung: z.bezeichnung,
    netto: formatHundredths(z.netto),
    steuer: formatHundredths(z.steuer),
    brutto: formatHundredths(z.brutto),
    privat: formatHundredths(z.privat),
    gesamt: formatHundredths(z.brutto + z.privat),
  };
}

/** Summenzeile mit fertig formatierten Beträgen */
function summenZeile(s: { netto: number; steuer: number; brutto: number; privat: number; gesamt: number }) {
  return {
    netto: formatHundredths(s.netto),
    steuer: formatHundredths(s.steuer),
    brutto: formatHundredths(s.brutto),
    privat: formatHundredths(s.privat),
    gesamt: formatHundredths(s.gesamt),
  };
}

/** Druckfertige Texte für templates/arbeitszimmer-aufstellung.typ */
export function arbeitszimmerAufstellungPdfData(a: ArbeitszimmerAufstellung, firma: AufstellungFirma, stand: string) {
  const betrag = (cents: number) => formatHundredths(cents);
  const anschrift = anschriftText(firma);
  const titel = "Häusliches Arbeitszimmer";
  const hatZeilen = a.kopf.zeilen > 0;
  // Abzugsmethode (#3523): eigener Satz, wenn vorhanden; sonst trägt der Leitsatz die Einordnung (beide gebucht, vor 2023)
  const abzugsmethode = a.hinweise.find((h) => h.startsWith("Gewählte Abzugsmethode")) ?? "";
  const kontoZeile =
    a.konten.length === 1
      ? `Konto ${a.konten[0]} / Anlage EÜR E6003101`
      : a.konten.length > 1
        ? `Konten ${a.konten.join(", ")} / Anlage EÜR E6003101`
        : "Anlage EÜR E6003101";
  const objektzeile = [anschrift, hatZeilen ? (a.kopf.zeitraum ?? "") : "", hatZeilen ? `${a.kopf.zeilen} ${a.kopf.zeilen === 1 ? "Zeile" : "Zeilen"}` : ""]
    .filter((t) => t !== "")
    .join(" / ");
  const vorsteuer = a.zusammenfassung.vorsteuerAbziehbar;
  // Die Spalte „USt betr.“ gibt es nur mit Zeilen; ein Jahr nur mit Pauschale hat keine Tabelle und keinen Hinweis dazu (N1, #3538).
  // Der Klammerzusatz behauptet einen Verzicht nur, wenn die Zeilen überhaupt Umsatzsteuer tragen und trotzdem keine Vorsteuer gebucht ist.
  const ustHinweis = !hatZeilen
    ? ""
    : vorsteuer === 0
      ? `Die Spalte „USt betr.“ zeigt die Umsatzsteuer auf den betrieblichen Anteil. Gebuchte Vorsteuer: 0,00 €${a.zusammenfassung.steuer === 0 ? "." : " (ohne Vorsteuerabzug gebucht)."}`
      : `Die Spalte „USt betr.“ zeigt die Umsatzsteuer auf den betrieblichen Anteil. Als Vorsteuer gebucht und abziehbar: ${betrag(vorsteuer)} € aus den Vorsteuerzeilen derselben Buchungen (nicht aus der USt-Spalte; bei einem Beleg mit Positionen außerhalb des Arbeitszimmers die ganze Vorsteuer des Belegs).`;

  const halbjahre = hatZeilen
    ? a.halbjahre.map((h) => ({
        titel: h.titel,
        leer: h.monate.length === 0,
        monate: h.monate.map((m) => ({
          name: m.name,
          zeilen: m.zeilen.map(tabellenZeile),
          summe: summenZeile(m.summe),
        })),
        summe: summenZeile(h.summe),
      }))
    : [];

  return {
    docTitle: `${a.kopf.titel} ${firma.name}`.trim(),
    kopfLinks: `${a.kopf.titel} / EÜR ${a.kopf.jahr}`,
    standText: `Stand ${formatDate(stand)}`,
    title: titel,
    objektzeile,
    firma: firma.name,
    objektAnschrift: anschrift,
    // Der Satz, der die beiden Wege trennt, steht als Leitsatz über den Blöcken
    leitung: a.hinweise[0] ?? "",
    betrieblicherAnteil: hatZeilen
      ? {
          titel: "BETRIEBLICHER ANTEIL NETTO",
          betrag: betrag(a.zusammenfassung.netto),
          flaechen: flaechenZeilen(a),
        }
      : null,
    abzugsmethode,
    kontoZeile,
    jahresuebersicht: hatZeilen
      ? {
          titel: "Jahresübersicht nach Kostenart",
          zeilen: a.jahresuebersicht.map((j) => ({ kostenart: j.buchung, ...summenZeile(j.summe) })),
          summe: { kostenart: "Summe in Euro", ...summenZeile(a.zusammenfassung) },
        }
      : null,
    ustHinweis,
    belegverzeichnis: {
      titel: "Belegverzeichnis",
      zeilen: a.belege.map((b) => ({ id: b.id, referenz: b.referenz, kurztext: b.kurztext })),
    },
    umfang: {
      titel: "Umfang der Aufstellung",
      text:
        "Dieses Blatt weist die gebuchten Aufwendungen des häuslichen Arbeitszimmers aus. Maßgeblich ist das Zahlungsdatum nach § 11 Abs. 2 EStG, nicht das Buchungsdatum; Belege ohne Zahlung stehen ohne Datum im Block „Ohne Zahlung“ und zählen in keine Summe. " +
        "§ 4 Abs. 7 EStG: „Der Steuerpflichtige hat die Aufwendungen für ein häusliches Arbeitszimmer einzeln und getrennt von den sonstigen Betriebsausgaben aufzuzeichnen.“",
    },
    pauschale: a.pauschale
      ? {
          titel: "Jahrespauschale statt tatsächlicher Kosten",
          zeile: `Jahrespauschale ${a.kopf.jahr}, gebuchte Monate: ${a.pauschale.monate.join(", ")}`,
          monate: a.pauschale.monate.join(", "),
          betrag: betrag(a.pauschale.betrag),
          satz: a.pauschale.satz,
        }
      : null,
    halbjahre,
    leerHalbjahr: "Keine Buchungen in diesem Halbjahr.",
    ohneZahlung: {
      titel: "Ohne Zahlung",
      zeilen: a.ohneZahlung.map(tabellenZeile),
    },
    ausserhalb: a.ausserhalb ? { titel: a.ausserhalb.titel, zeilen: a.ausserhalb.zeilen.map(tabellenZeile) } : null,
    // Der Leitsatz und die Abzugsmethode stehen oben; alles andere steht gesammelt unter den Tabellen
    hinweise: a.hinweise.slice(1).filter((h) => h !== abzugsmethode),
    hinweiseTitel: "Hinweise",
    fussnote: "Erstellt mit Haben. Betrieblich und privat stehen so im Journal; dieses Blatt rechnet nichts nach.",
    fussLinks: [titel, firma.ort.trim(), String(a.kopf.jahr)].filter((t) => t !== "").join(" / "),
    erstellt: `Erstellt am ${formatDate(stand)}`,
  };
}

/** Die Aufstellung als PDF/A-3b; `stand` ist das Datum, das die Fußzeile und der Zeitstempel tragen */
export function buildArbeitszimmerAufstellungPdf(a: ArbeitszimmerAufstellung, firma: AufstellungFirma, stand: string): Uint8Array {
  return compileWith(
    getCompiler(),
    join(PACKAGE_DIR, "templates", "arbeitszimmer-aufstellung.typ"),
    arbeitszimmerAufstellungPdfData(a, firma, stand),
    stand,
    "Die Jahresaufstellung",
  );
}
