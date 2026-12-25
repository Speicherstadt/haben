import type { ERechnungAbschnitt, ERechnungZeile } from "./e-rechnung-ansicht.ts";

/* Was zusammengehört, steht in der Ansicht einer E-Rechnung beieinander: Steuer, Anschrift, Menge, Verwendungszweck */

const KATEGORIEN = new Set(["BT-95", "BT-102", "BT-118", "BT-151"]);
export const STEUERSAETZE = new Set(["BT-96", "BT-103", "BT-119", "BT-152"]);
/** Steuersatz, Kategorie und Steuerart einer Gruppe in einer Zeile: „19 % · Regelsatz (S) · Umsatzsteuer (VAT)“ */
function steuerzeile(zeilen: ERechnungZeile[]): ERechnungZeile[] {
  const satz = zeilen.filter((zeile) => STEUERSAETZE.has(zeile.bt ?? ""));
  const kategorie = zeilen.filter((zeile) => KATEGORIEN.has(zeile.bt ?? ""));
  const art = zeilen.filter((zeile) => zeile.name === "Steuerart");
  const teile = [...satz, ...kategorie, ...art];
  // Stehen mehrere Sätze in einer Gruppe, bliebe unklar, was zusammengehört
  if (teile.length < 2 || [satz, kategorie, art].some((liste) => liste.length > 1)) return zeilen;
  const bt = teile.flatMap((zeile) => zeile.bt ?? []).join(", ");
  const eine = { name: satz.length > 0 ? "Steuersatz" : "Steuerkategorie", wert: teile.map((zeile) => zeile.wert).join(" · "), bt };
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

export const zusammengefasst = (abschnitt: ERechnungAbschnitt): ERechnungAbschnitt => ({
  ...abschnitt,
  zeilen: mengenzeile(anschrift(steuerzeile(abschnitt.zeilen))),
  abschnitte: abschnitt.abschnitte.map(zusammengefasst),
});

/** Der Verwendungszweck (BT-83) steht bei der Zahlung; CII nennt ihn außerhalb ihrer Gruppe */
export function zweckZurZahlung(alles: ERechnungAbschnitt): ERechnungAbschnitt {
  const zweck = alles.zeilen.filter((zeile) => zeile.bt === "BT-83");
  if (zweck.length === 0) return alles;
  const zeilen = alles.zeilen.filter((zeile) => zeile.bt !== "BT-83");
  const stelle = alles.abschnitte.findIndex((abschnitt) => abschnitt.bg === "BG-16");
  const abschnitte =
    stelle === -1
      ? [...alles.abschnitte, { titel: "Zahlung", bg: "BG-16", zeilen: zweck, abschnitte: [] }]
      : alles.abschnitte.map((abschnitt, nr) => (nr === stelle ? { ...abschnitt, zeilen: [...abschnitt.zeilen, ...zweck] } : abschnitt));
  return { ...alles, zeilen, abschnitte };
}
