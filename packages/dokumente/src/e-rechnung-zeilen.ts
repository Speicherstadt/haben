import type { ERechnungAbschnitt, ERechnungZeile } from "./e-rechnung-ansicht.ts";
import { bgName } from "./e-rechnung-begriffe.ts";
import { anzeige, marke, tooltip } from "./e-rechnung-marke.ts";

/* Was zusammengehört, steht in der Ansicht einer E-Rechnung beieinander: Steuer, Anschrift, Menge und lose Angaben */

const KATEGORIEN = new Set(["BT-95", "BT-102", "BT-118", "BT-151"]);
export const STEUERSAETZE = new Set(["BT-96", "BT-103", "BT-119", "BT-152"]);
/** Regelsatz, Nullsatz und Umsatzsteuer sagt der Satz schon, sie stehen dann nur im Tooltip */
const imSatzEnthalten = (wert: string) => /\((S|Z|VAT)\)$/.test(tooltip(wert));

/** Steuersatz, Kategorie und Steuerart einer Gruppe in einer Zeile: „19 %“, „0 % · Reverse Charge“ */
function steuerzeile(zeilen: ERechnungZeile[]): ERechnungZeile[] {
  const satz = zeilen.filter((zeile) => STEUERSAETZE.has(zeile.bt ?? ""));
  const kategorie = zeilen.filter((zeile) => KATEGORIEN.has(zeile.bt ?? ""));
  const art = zeilen.filter((zeile) => zeile.name === "Steuerart");
  const teile = [...satz, ...kategorie, ...art];
  // Stehen mehrere Sätze in einer Gruppe, bliebe unklar, was zusammengehört
  if (teile.length < 2 || [satz, kategorie, art].some((liste) => liste.length > 1)) return zeilen;
  const bt = teile.flatMap((zeile) => zeile.bt ?? []).join(", ");
  const codes = teile
    .map((zeile) => tooltip(zeile.wert))
    .filter(Boolean)
    .join(" · ");
  const gelesen = teile
    .filter((zeile) => satz.length === 0 || !imSatzEnthalten(zeile.wert))
    .map((zeile) => anzeige(zeile.wert))
    .join(" · ");
  const eine = { name: satz.length > 0 ? "Steuersatz" : "Steuerkategorie", wert: codes ? marke(gelesen, codes) : gelesen, bt };
  const stelle = zeilen.findIndex((zeile) => teile.includes(zeile));
  return zeilen.flatMap((zeile, nr) => (nr === stelle ? [eine] : teile.includes(zeile) ? [] : [zeile]));
}

/** Je Anschrift (Verkäufer, Käufer, Steuervertreter, Lieferung): Straße, weitere Zeilen, PLZ, Ort, Region, Land */
const ANSCHRIFTEN = [
  [35, 36, 162, 38, 37, 39, 40],
  [50, 51, 163, 53, 52, 54, 55],
  [64, 65, 164, 67, 66, 68, 69],
  [75, 76, 165, 78, 77, 79, 80],
].map((nummern) => nummern.map((n) => `BT-${n}`));

/** Eine Anschrift in drei Zeilen: Straße (mit weiteren Adresszeilen), PLZ und Ort (mit Region), Land */
function anschrift(zeilen: ERechnungZeile[]): ERechnungZeile[] {
  const terme = ANSCHRIFTEN.find((liste) => zeilen.some((zeile) => liste.includes(zeile.bt ?? "")));
  if (!terme) return zeilen;
  const [strasse, zweite, dritte, plz, ort, region, land] = terme;
  const zeile = (name: string, teile: (string | undefined)[], zwischen: (werte: string[]) => string): ERechnungZeile[] => {
    const gefunden = teile.flatMap((term) => zeilen.filter((z) => z.bt === term));
    if (gefunden.length === 0) return [];
    return [{ name, wert: zwischen(gefunden.map((z) => z.wert)), bt: gefunden.map((z) => z.bt).join(", ") }];
  };
  const hatRegion = zeilen.some((z) => z.bt === region);
  return [
    ...zeile("Straße", [strasse, zweite, dritte], (werte) => werte.join("\n")),
    ...zeile("PLZ, Ort", [plz, ort, region], (werte) => (hatRegion && werte.length > 1 ? `${werte.slice(0, -1).join(" ")}, ${werte.at(-1)}` : werte.join(" "))),
    ...zeile("Land", [land], (werte) => werte.join(" ")),
    ...zeilen.filter((z) => !terme.includes(z.bt ?? "")),
  ];
}

/** Menge und Einheit in einer Zeile: „1 Stück (H87)“, ebenso die Preisbasismenge */
function mengenzeile(zeilen: ERechnungZeile[]): ERechnungZeile[] {
  return [
    ["BT-129", "BT-130"],
    ["BT-149", "BT-150"],
  ].reduce((liste, [menge, einheit]) => {
    const zahlen = liste.filter((zeile) => zeile.bt === menge);
    const einheiten = liste.filter((zeile) => zeile.bt === einheit);
    // Die Preisbasis steht bei CII am Brutto- und am Nettopreis: dann bleibt jede Angabe für sich
    const [zahl, mass] = [zahlen[0], einheiten[0]];
    if (zahlen.length !== 1 || einheiten.length !== 1 || !zahl || !mass) return liste;
    const eine = { name: zahl.name, wert: `${zahl.wert} ${mass.wert}`, bt: `${menge}, ${einheit}` };
    return liste.flatMap((zeile) => (zeile === zahl ? [eine] : zeile === mass ? [] : [zeile]));
  }, zeilen);
}

/** Kontoinhaber, IBAN, BIC: CII nennt den BIC (BT-86) bei der Zahlung und den Inhaber (BT-85) hinter der IBAN */
function kontozeilen(abschnitt: ERechnungAbschnitt): ERechnungAbschnitt {
  const konto = abschnitt.abschnitte.find((inneres) => inneres.bg === "BG-17");
  if (abschnitt.bg !== "BG-16" || !konto) return abschnitt;
  const istBic = (zeile: ERechnungZeile) => zeile.bt === "BT-86";
  const von = (bt: string) => [...abschnitt.zeilen, ...konto.zeilen].filter((zeile) => zeile.bt === bt);
  const geordnet = ["BT-85", "BT-84", "BT-86"].flatMap(von);
  const zeilen = [...geordnet, ...konto.zeilen.filter((zeile) => !geordnet.includes(zeile))];
  return {
    ...abschnitt,
    zeilen: abschnitt.zeilen.filter((zeile) => !istBic(zeile)),
    abschnitte: abschnitt.abschnitte.map((inneres) => (inneres === konto ? { ...konto, zeilen } : inneres)),
  };
}

export function zusammengefasst(abschnitt: ERechnungAbschnitt): ERechnungAbschnitt {
  const { zeilen, abschnitte } = kontozeilen(abschnitt);
  return { ...abschnitt, zeilen: mengenzeile(anschrift(steuerzeile(zeilen))), abschnitte: abschnitte.map(zusammengefasst) };
}

/** Lose im Kopf stehende Angaben in ihre Gruppe stellen, die Umsatzsteuer dort vor den Gesamtbetrag mit ihr (BT-112) */
export function verschoben(alles: ERechnungAbschnitt, terme: string[], bg: string): ERechnungAbschnitt {
  const lose = alles.zeilen.filter((zeile) => terme.includes(zeile.bt ?? ""));
  if (lose.length === 0) return alles;
  const einfuegen = (abschnitt: ERechnungAbschnitt): ERechnungAbschnitt => {
    const vor = abschnitt.zeilen.findIndex((zeile) => zeile.bt === "BT-112");
    const stelle = vor === -1 ? abschnitt.zeilen.length : vor;
    return { ...abschnitt, zeilen: abschnitt.zeilen.toSpliced(stelle, 0, ...lose) };
  };
  // Nur in die erste Gruppe: In jeder wiederholt, vervielfachte ein Absender Zeilen mal Gruppen bis zum Speicherende
  const da = alles.abschnitte.find((abschnitt) => abschnitt.bg === bg);
  const ziel = da ?? { titel: bgName(bg) ?? bg, bg, zeilen: [], abschnitte: [] };
  const abschnitte = da ? alles.abschnitte : [...alles.abschnitte, ziel];
  return {
    ...alles,
    zeilen: alles.zeilen.filter((zeile) => !lose.includes(zeile)),
    abschnitte: abschnitte.map((abschnitt) => (abschnitt === ziel ? einfuegen(abschnitt) : abschnitt)),
  };
}
