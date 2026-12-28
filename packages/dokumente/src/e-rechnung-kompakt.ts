import { marke, tooltip } from "./e-rechnung-marke.ts";
import type { ERechnungAbschnitt, ERechnungAnsicht, ERechnungPosition, ERechnungZeile } from "./e-rechnung-ansicht.ts";

/*
 * Die Ansicht einer E-Rechnung zum Lesen verschlankt: Positionen als Tabelle, Beteiligte als Anschriftenblock, die Steuer in
 * den Summen, Doppeltes einmal. Was seltener gebraucht wird, bekommt `kurz` und steht zugeklappt. Alle Codes bleiben in den
 * Tooltips; es entfallen nur Werte, die schon dastehen (etwa der Zahlbetrag gleich dem Gesamtbetrag).
 */

/** Verkäufer, Käufer, Zahlungsempfänger, Steuervertreter */
const BETEILIGTE = new Set(["BG-4", "BG-7", "BG-10", "BG-11"]);
const NAMEN = new Set(["BT-27", "BT-28", "BT-44", "BT-45", "BT-59", "BT-62"]);
const ANSCHRIFT = ["Straße", "PLZ, Ort", "Land"];
const ADRESSEN = new Set(["BT-34", "BT-49"]);
const KONTAKT = new Set(["BT-41", "BT-42", "BT-43", "BT-56", "BT-57", "BT-58"]);
/** Steuernummer und USt-IdNr. ohne eigene Art, falls die Rechnung keine nennt */
const STEUERNUMMERN: Record<string, string> = { "BT-31": "USt-IdNr.", "BT-32": "Steuernummer", "BT-48": "USt-IdNr.", "BT-63": "USt-IdNr." };

const alleZeilen = (abschnitt: ERechnungAbschnitt): ERechnungZeile[] => [...abschnitt.zeilen, ...abschnitt.abschnitte.flatMap(alleZeilen)];
const bezeichnet = (zeile: ERechnungZeile) => `${zeile.name}: ${zeile.wert}`;

/** „Lindenstraße 12, 10969 Berlin, Deutschland“ */
function anschriftZeile(zeilen: ERechnungZeile[]): string {
  return ANSCHRIFT.flatMap((name) => zeilen.filter((zeile) => zeile.name === name))
    .map((zeile) => zeile.wert.replaceAll("\n", ", "))
    .join(", ");
}

/** „wert · Art“ aus einer Kennung mit schemeID */
const mitArt = (wert: string): [string, string | undefined] => wert.split(" · ") as [string, string | undefined];

/** Ein Beteiligter in wenigen Zeilen: Namen, Anschrift, Erreichbarkeit, Steuernummern, dann der Rest mit Namen */
function beteiligter(abschnitt: ERechnungAbschnitt): ERechnungAbschnitt {
  const zeilen = alleZeilen(abschnitt);
  // Der Rechtsname (BT-27, BT-44) vor dem Handelsnamen; UBL nennt sie andersherum
  const benannt = zeilen.filter((zeile) => NAMEN.has(zeile.bt ?? "")).sort((a, b) => Number(a.bt?.slice(3)) - Number(b.bt?.slice(3)));
  const namen = new Set(benannt.map((zeile) => zeile.wert));
  const elektronisch = zeilen.filter((zeile) => ADRESSEN.has(zeile.bt ?? "")).map((zeile) => mitArt(zeile.wert));
  // E-Mail-Adressen stehen allein, ihre Art im Tooltip; andere Arten nennt die Zeile
  const adressen = elektronisch.map(([adresse, art]) =>
    art && tooltip(art).endsWith("(EM)") ? marke(adresse, tooltip(art)) : [adresse, art].filter(Boolean).join(" · "),
  );
  // Was als Name oder elektronische Adresse dasteht, steht beim Ansprechpartner nicht noch einmal
  const schonDa = new Set([...namen, ...elektronisch.map(([adresse]) => adresse)]);
  const erreichbar = new Set(adressen);
  const nummern: string[] = [];
  const rest: string[] = [];
  for (const zeile of zeilen) {
    const bt = zeile.bt ?? "";
    if (NAMEN.has(bt) || ADRESSEN.has(bt) || ANSCHRIFT.includes(zeile.name)) continue;
    if (KONTAKT.has(bt)) {
      if (!schonDa.has(zeile.wert)) erreichbar.add(zeile.wert);
    } else if (STEUERNUMMERN[bt]) {
      // „DE123456789 · USt-IdNr.“ wird „USt-IdNr. DE123456789“
      const [nummer, art = STEUERNUMMERN[bt]] = mitArt(zeile.wert);
      nummern.push(`${art} ${nummer}`);
    } else rest.push(bezeichnet(zeile));
  }
  const text = [...namen, anschriftZeile(zeilen), ...erreichbar, ...nummern, ...rest].filter((teil) => teil !== "");
  return { titel: abschnitt.titel, ...(abschnitt.bg ? { bg: abschnitt.bg } : {}), zeilen: [], abschnitte: [], text, kurz: [...namen][0] ?? "" };
}

/** Eine Position: Nummer, Bezeichnung und Betrag, darunter Menge × Preis und Steuer und was sie sonst nennt */
/** BG-27 und BG-28: Betrag, Grundbetrag, Prozentsatz, Grund und sein Code */
const NACHLASS = { "BG-27": ["BT-136", "BT-137", "BT-138", "BT-139", "BT-140"], "BG-28": ["BT-141", "BT-142", "BT-143", "BT-144", "BT-145"] };

/** „Nachlass 180,00 € (15 % auf 1.200,00 €) · Rabatt · Code des Grunds 95“; was sonst in der Gruppe steht, folgt mit Namen */
function nachlassZeile(gruppe: ERechnungAbschnitt): string {
  const zeilen = alleZeilen(gruppe);
  const terme = NACHLASS[gruppe.bg as keyof typeof NACHLASS];
  const gefunden = terme.map((bt) => zeilen.find((zeile) => zeile.bt === bt));
  const [betrag, basis, prozent, grund, code] = gefunden;
  const anteil = [prozent?.wert, basis && `auf ${basis.wert}`].filter(Boolean).join(" ");
  const teile = [
    [gruppe.titel, betrag?.wert, anteil && `(${anteil})`].filter(Boolean).join(" "),
    grund?.wert,
    code && `${code.name} ${code.wert}`,
    ...zeilen.filter((zeile) => !gefunden.includes(zeile)).map(bezeichnet),
  ];
  return teile.filter(Boolean).join(" · ");
}

/** Bezieht sich der Preis nicht auf 1 (BT-149), gehört das in die Rechnung; verschiedene Basen am Brutto- und Nettopreis bleiben unten */
function preisbasis(zeilen: ERechnungZeile[], genutzt: Set<ERechnungZeile>): string | undefined {
  const mengen = zeilen.filter((zeile) => zeile.bt?.startsWith("BT-149"));
  // Ohne eigene Zeile steht die Einheit schon hinter der Menge
  const einheiten = zeilen.filter((zeile) => zeile.bt === "BT-150");
  const gleich = (liste: ERechnungZeile[]) => new Set(liste.map((zeile) => zeile.wert)).size <= 1;
  const [menge] = mengen;
  if (!menge || !gleich(mengen) || !gleich(einheiten) || /^1( |$)/.test(menge.wert)) return undefined;
  for (const zeile of [...mengen, ...einheiten]) genutzt.add(zeile);
  return [menge.wert, einheiten[0]?.wert].filter(Boolean).join(" ");
}

function position(abschnitt: ERechnungAbschnitt): ERechnungPosition {
  // Nachlässe und Zuschläge bleiben je eine Zeile unter ihrem Namen
  const gruppen = abschnitt.abschnitte.filter((inneres) => inneres.bg === "BG-27" || inneres.bg === "BG-28");
  const zeilen = alleZeilen({ ...abschnitt, abschnitte: abschnitt.abschnitte.filter((inneres) => !gruppen.includes(inneres)) });
  const genutzt = new Set<ERechnungZeile>();
  const nimm = (passt: (bt: string) => boolean) => {
    const zeile = zeilen.find((z) => !genutzt.has(z) && passt(z.bt ?? ""));
    if (zeile) genutzt.add(zeile);
    return zeile?.wert;
  };
  const nummer = nimm((bt) => bt === "BT-126") ?? "";
  const name = nimm((bt) => bt === "BT-153") ?? "";
  const betrag = nimm((bt) => bt === "BT-131") ?? "";
  const menge = nimm((bt) => bt.startsWith("BT-129"));
  const preis = nimm((bt) => bt === "BT-146");
  const steuer = nimm((bt) => /BT-15[12]/.test(bt));
  const basis = preis ? preisbasis(zeilen, genutzt) : undefined;
  const mengePreis = [menge, basis ? `${preis} je ${basis}` : preis].filter(Boolean).join(" × ");
  const rechnung = [mengePreis, steuer].filter(Boolean).join(" · ");
  const weitere = [...zeilen.filter((zeile) => !genutzt.has(zeile)).map(bezeichnet), ...gruppen.map(nachlassZeile)];
  return { nummer, name, betrag, rechnung, weitere };
}

/** Die Steuer eines Satzes als Zeilen der Summen: „Umsatzsteuer 19 %“ */
function steuerZeilen(gruppe: ERechnungAbschnitt, mitBasis: boolean, netto: string | undefined): ERechnungZeile[] {
  const zeilen = alleZeilen(gruppe);
  const betrag = zeilen.find((zeile) => zeile.bt === "BT-117");
  const basis = zeilen.find((zeile) => zeile.bt === "BT-116");
  const satz = zeilen.find((zeile) => /BT-11[89]/.test(zeile.bt ?? ""));
  if (!betrag) return zeilen;
  const auf = mitBasis && basis ? ` auf ${basis.wert}` : "";
  const name = `Umsatzsteuer${satz ? ` ${satz.wert}` : ""}${auf}`;
  // Eine Bemessungsgrundlage, die nicht der Nettobetrag ist, bleibt sichtbar
  const eigeneBasis = !mitBasis && basis && basis.wert !== netto ? [basis] : [];
  return [...eigeneBasis, { ...betrag, name }, ...zeilen.filter((zeile) => zeile !== betrag && zeile !== basis && zeile !== satz)];
}

/** Summen wie auf einer Rechnung, die Steuer je Satz darin, gleiche Beträge nur einmal */
function summen(abschnitt: ERechnungAbschnitt | undefined, saetze: ERechnungAbschnitt[]): ERechnungAbschnitt {
  const zeilen = abschnitt ? alleZeilen(abschnitt) : [];
  // Einmal nachschlagen: Eine Suche je Zeile liefe bei vielen gleichen Angaben quadratisch
  const erste = new Map(zeilen.toReversed().map((zeile) => [zeile.bt, zeile.wert]));
  const wert = (bt: string) => erste.get(bt);
  const gesamt = wert("BT-112");
  // Mit Vorauszahlung (BT-113) oder Rundung (BT-114) sagt der Zahlbetrag auch dann etwas, wenn er dem Gesamtbetrag gleicht
  const nurGesamt = wert("BT-113") === undefined && wert("BT-114") === undefined;
  const netto = wert("BT-109");
  const steuern = saetze.flatMap((gruppe) => steuerZeilen(gruppe, saetze.length > 1, netto));
  const einzeln = saetze.length === 1 ? alleZeilen(saetze[0] as ERechnungAbschnitt).find((zeile) => zeile.bt === "BT-117")?.wert : undefined;
  const doppelt = (zeile: ERechnungZeile) =>
    (zeile.bt === "BT-106" && zeile.wert === netto) ||
    (zeile.bt === "BT-110" && zeile.wert === einzeln) ||
    (zeile.bt === "BT-115" && nurGesamt && zeile.wert === gesamt);
  const benannt: Record<string, string> = { "BT-109": "Netto", "BT-110": "Umsatzsteuer gesamt", "BT-112": "Gesamt" };
  const bleibt = zeilen.filter((zeile) => !doppelt(zeile)).map((zeile) => ({ ...zeile, name: benannt[zeile.bt ?? ""] ?? zeile.name }));
  // Die Steuer steht vor der Gesamtsumme der Steuer und dem Gesamtbetrag
  const vor = bleibt.findIndex((zeile) => /^BT-11[012]$/.test(zeile.bt ?? ""));
  const stelle = vor === -1 ? bleibt.length : vor;
  return { titel: "Summen", bg: "BG-22", zeilen: bleibt.toSpliced(stelle, 0, ...steuern), abschnitte: [], summen: true };
}

/** Lieferung zugeklappt; dieselbe Anschrift wie beim Käufer steht nicht noch einmal da */
function lieferung(abschnitt: ERechnungAbschnitt, kaeuferAnschrift: string): ERechnungAbschnitt {
  const anschrift = abschnitt.abschnitte.find((inneres) => inneres.bg === "BG-15");
  const ziel = anschrift ? anschriftZeile(anschrift.zeilen) : "";
  const wieKaeufer = ziel !== "" && ziel === kaeuferAnschrift;
  if (!anschrift || !wieKaeufer) return { ...abschnitt, kurz: ziel };
  const uebrig = anschrift.zeilen.filter((zeile) => !ANSCHRIFT.includes(zeile.name));
  const rest = [...abschnitt.abschnitte.filter((inneres) => inneres !== anschrift)];
  return {
    ...abschnitt,
    zeilen: [...abschnitt.zeilen, ...uebrig],
    abschnitte: rest,
    text: ["Lieferanschrift wie beim Käufer"],
    kurz: "wie Käufer",
  };
}

/** Der Abrechnungszeitraum (BG-14) wird eine Zeile der Rechnung vor der Fälligkeit (BT-9) */
function mitZeitraum(alles: ERechnungAbschnitt): ERechnungAbschnitt {
  const istZeitraum = (abschnitt: ERechnungAbschnitt) => abschnitt.bg === "BG-14";
  const zeitraum = [...alles.abschnitte, ...alles.abschnitte.flatMap((abschnitt) => abschnitt.abschnitte)].find(istZeitraum);
  if (!zeitraum) return alles;
  const zeilen = alleZeilen(zeitraum);
  const von = zeilen.find((zeile) => zeile.bt === "BT-73");
  const bis = zeilen.find((zeile) => zeile.bt === "BT-74");
  const wert = von && bis ? `${von.wert} – ${bis.wert}` : von ? `ab ${von.wert}` : bis ? `bis ${bis.wert}` : "";
  const neu = [
    ...(wert ? [{ name: "Abrechnungszeitraum", wert, bt: (von ?? bis)?.bt ?? "BT-73" }] : []),
    ...zeilen.filter((zeile) => zeile !== von && zeile !== bis),
  ];
  const faellig = alles.zeilen.findIndex((zeile) => zeile.bt === "BT-9");
  const abschnitte = alles.abschnitte
    .filter((abschnitt) => abschnitt !== zeitraum)
    .map((abschnitt) => ({ ...abschnitt, abschnitte: abschnitt.abschnitte.filter((inneres) => inneres !== zeitraum) }))
    // Eine Lieferung, die nur den Zeitraum nannte, entfällt
    .filter((abschnitt) => abschnitt.bg !== "BG-13" || abschnitt.zeilen.length + abschnitt.abschnitte.length > 0);
  return { ...alles, zeilen: alles.zeilen.toSpliced(faellig === -1 ? alles.zeilen.length : faellig, 0, ...neu), abschnitte };
}

/** Die Gruppen einer Rechnung verschlankt, in ihrer bisherigen Reihenfolge */
function gruppen(abschnitte: ERechnungAbschnitt[]): ERechnungAbschnitt[] {
  const positionen = abschnitte.filter((abschnitt) => abschnitt.bg === "BG-25");
  const saetze = abschnitte.filter((abschnitt) => abschnitt.bg === "BG-23");
  const summe = abschnitte.find((abschnitt) => abschnitt.bg === "BG-22");
  // Einmal für alle Lieferungen: Ein Absender wiederholt sie sonst und lässt die Anschrift je Lieferung neu bauen
  const kaeufer = abschnitte.find((abschnitt) => abschnitt.bg === "BG-7");
  const kaeuferAnschrift = kaeufer ? anschriftZeile(alleZeilen(kaeufer)) : "";
  // Summen stehen, wo die erste ihrer Gruppen stand
  const summenStelle = abschnitte.find((abschnitt) => abschnitt.bg === "BG-23" || abschnitt.bg === "BG-22");
  return abschnitte.flatMap((abschnitt): ERechnungAbschnitt[] => {
    if (abschnitt === summenStelle) return [summen(summe, saetze)];
    // Weitere Summenblöcke (schemawidrig) bleiben, wie sie sind: Nichts darf verschwinden
    if (abschnitt.bg === "BG-23" || abschnitt === summe) return [];
    if (abschnitt.bg === "BG-25") {
      if (abschnitt !== positionen[0]) return [];
      return [{ titel: "Positionen", bg: "BG-25", zeilen: [], abschnitte: [], positionen: positionen.map(position) }];
    }
    if (BETEILIGTE.has(abschnitt.bg ?? "")) return [beteiligter(abschnitt)];
    if (abschnitt.bg === "BG-13") return [lieferung(abschnitt, kaeuferAnschrift)];
    return [abschnitt];
  });
}

export function verschlankt(ansicht: ERechnungAnsicht): ERechnungAnsicht {
  const alles = mitZeitraum(ansicht.alles);
  return {
    ...ansicht,
    alles: { ...alles, abschnitte: gruppen(alles.abschnitte) },
    prozess: ansicht.prozess.map((abschnitt) => ({ ...abschnitt, kurz: "" })),
  };
}
