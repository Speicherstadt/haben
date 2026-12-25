import type { ERechnungAbschnitt, ERechnungAnsicht, ERechnungPosition, ERechnungZeile } from "./e-rechnung-ansicht.ts";

/*
 * Die Ansicht einer E-Rechnung zum Lesen verschlankt: Positionen als Tabelle, Beteiligte als Anschriftenblock, die Steuer in
 * den Summen, Doppeltes einmal. Was seltener gebraucht wird, bekommt `kurz` und steht zugeklappt. Keine Angabe entfällt, außer
 * sie steht wortgleich schon da.
 */

const REGELSATZ = " · Regelsatz (S) · Umsatzsteuer (VAT)";
/** Verkäufer, Käufer, Zahlungsempfänger, Steuervertreter */
const BETEILIGTE = new Set(["BG-4", "BG-7", "BG-10", "BG-11"]);
const NAMEN = new Set(["BT-27", "BT-28", "BT-44", "BT-45", "BT-59", "BT-62"]);
const ANSCHRIFT = ["Straße", "PLZ, Ort", "Land"];
const ADRESSEN = new Set(["BT-34", "BT-49"]);
const KONTAKT = new Set(["BT-41", "BT-42", "BT-43", "BT-56", "BT-57", "BT-58"]);
const STEUERNUMMERN: Record<string, string> = { "BT-31": "USt-IdNr.", "BT-32": "St.-Nr.", "BT-48": "USt-IdNr.", "BT-63": "USt-IdNr." };

const alleZeilen = (abschnitt: ERechnungAbschnitt): ERechnungZeile[] => [...abschnitt.zeilen, ...abschnitt.abschnitte.flatMap(alleZeilen)];
const bezeichnet = (zeile: ERechnungZeile) => `${zeile.name}: ${zeile.wert}`;
/** Teil vor einem angehängten „ · …“ oder „ (Code)“ */
const ohneZusatz = (wert: string) => wert.split(" · ")[0] ?? wert;
const ohneCode = (wert: string) => wert.replace(/ \([^()]*\)$/, "");

/** „Lindenstraße 12, 10969 Berlin, DE“ */
function anschriftZeile(zeilen: ERechnungZeile[]): string {
  return ANSCHRIFT.flatMap((name) => zeilen.filter((zeile) => zeile.name === name))
    .map((zeile) => (zeile.name === "Land" ? (/\(([A-Z]{2})\)$/.exec(zeile.wert)?.[1] ?? zeile.wert) : zeile.wert.replaceAll("\n", ", ")))
    .join(", ");
}

/** Ein Beteiligter in wenigen Zeilen: Namen, Anschrift, Erreichbarkeit, Steuernummern, dann der Rest mit Namen */
function beteiligter(abschnitt: ERechnungAbschnitt): ERechnungAbschnitt {
  const zeilen = alleZeilen(abschnitt);
  const namen = new Set(zeilen.filter((zeile) => NAMEN.has(zeile.bt ?? "")).map((zeile) => zeile.wert));
  const erreichbar = new Set<string>();
  const nummern: string[] = [];
  const rest: string[] = [];
  for (const zeile of zeilen) {
    const bt = zeile.bt ?? "";
    if (NAMEN.has(bt) || ANSCHRIFT.includes(zeile.name)) continue;
    // E-Mail-Adressen ohne „· E-Mail (EM)“, andere Arten samt ihrem Namen
    if (ADRESSEN.has(bt) && zeile.wert.endsWith(" · E-Mail (EM)")) erreichbar.add(ohneZusatz(zeile.wert));
    else if (KONTAKT.has(bt)) {
      if (!namen.has(zeile.wert)) erreichbar.add(zeile.wert);
    } else if (STEUERNUMMERN[bt]) nummern.push(`${STEUERNUMMERN[bt]} ${ohneZusatz(zeile.wert)}`);
    else rest.push(bezeichnet(zeile));
  }
  const text = [...namen, anschriftZeile(zeilen), [...erreichbar].join(" · "), nummern.join(" · "), ...rest].filter((teil) => teil !== "");
  return { titel: abschnitt.titel, ...(abschnitt.bg ? { bg: abschnitt.bg } : {}), zeilen: [], abschnitte: [], text, kurz: [...namen][0] ?? "" };
}

/** Eine Position: Nummer, Bezeichnung und Betrag, darunter „152 Stunde × 95,00 € · 19 %“ und was sie sonst nennt */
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
  const mengePreis = [menge && ohneCode(menge), preis].filter(Boolean).join(" × ");
  const rechnung = [mengePreis, steuer?.replace(REGELSATZ, "")].filter(Boolean).join(" · ");
  const weitere = [
    ...zeilen.filter((zeile) => !genutzt.has(zeile)).map(bezeichnet),
    ...gruppen.map((gruppe) => `${gruppe.titel}: ${alleZeilen(gruppe).map(bezeichnet).join(", ")}`),
  ];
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
  const name = `Umsatzsteuer${satz ? ` ${satz.wert.replace(REGELSATZ, "")}` : ""}${auf}`;
  // Eine Bemessungsgrundlage, die nicht der Nettobetrag ist, bleibt sichtbar
  const eigeneBasis = !mitBasis && basis && basis.wert !== netto ? [basis] : [];
  return [...eigeneBasis, { ...betrag, name }, ...zeilen.filter((zeile) => zeile !== betrag && zeile !== basis && zeile !== satz)];
}

/** Summen wie auf einer Rechnung, die Steuer je Satz darin, gleiche Beträge nur einmal */
function summen(abschnitt: ERechnungAbschnitt | undefined, saetze: ERechnungAbschnitt[]): ERechnungAbschnitt {
  const zeilen = abschnitt ? alleZeilen(abschnitt) : [];
  const wert = (bt: string) => zeilen.find((zeile) => zeile.bt === bt)?.wert;
  const netto = wert("BT-109");
  const steuern = saetze.flatMap((gruppe) => steuerZeilen(gruppe, saetze.length > 1, netto));
  const einzeln = saetze.length === 1 ? alleZeilen(saetze[0] as ERechnungAbschnitt).find((zeile) => zeile.bt === "BT-117")?.wert : undefined;
  const doppelt = (zeile: ERechnungZeile) =>
    (zeile.bt === "BT-106" && zeile.wert === netto) ||
    (zeile.bt === "BT-110" && zeile.wert === einzeln) ||
    (zeile.bt === "BT-115" && zeile.wert === wert("BT-112"));
  const benannt: Record<string, string> = { "BT-109": "Netto", "BT-110": "Umsatzsteuer gesamt", "BT-112": "Gesamt" };
  const bleibt = zeilen.filter((zeile) => !doppelt(zeile)).map((zeile) => ({ ...zeile, name: benannt[zeile.bt ?? ""] ?? zeile.name }));
  // Die Steuer steht vor der Gesamtsumme der Steuer und dem Gesamtbetrag
  const vor = bleibt.findIndex((zeile) => /^BT-11[012]$/.test(zeile.bt ?? ""));
  const stelle = vor === -1 ? bleibt.length : vor;
  return { titel: "Summen", bg: "BG-22", zeilen: bleibt.toSpliced(stelle, 0, ...steuern), abschnitte: [], summen: true };
}

/** Lieferung zugeklappt; dieselbe Anschrift wie beim Käufer steht nicht noch einmal da */
function lieferung(abschnitt: ERechnungAbschnitt, kaeufer: ERechnungAbschnitt | undefined): ERechnungAbschnitt {
  const anschrift = abschnitt.abschnitte.find((inneres) => inneres.bg === "BG-15");
  const ziel = anschrift ? anschriftZeile(anschrift.zeilen) : "";
  const wieKaeufer = ziel !== "" && kaeufer !== undefined && ziel === anschriftZeile(alleZeilen(kaeufer));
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
    .filter((abschnitt) => !istZeitraum(abschnitt))
    .map((abschnitt) => ({ ...abschnitt, abschnitte: abschnitt.abschnitte.filter((inneres) => !istZeitraum(inneres)) }))
    // Eine Lieferung, die nur den Zeitraum nannte, entfällt
    .filter((abschnitt) => abschnitt.bg !== "BG-13" || abschnitt.zeilen.length + abschnitt.abschnitte.length > 0);
  return { ...alles, zeilen: alles.zeilen.toSpliced(faellig === -1 ? alles.zeilen.length : faellig, 0, ...neu), abschnitte };
}

/** Die Gruppen einer Rechnung verschlankt, in ihrer bisherigen Reihenfolge */
function gruppen(abschnitte: ERechnungAbschnitt[]): ERechnungAbschnitt[] {
  const positionen = abschnitte.filter((abschnitt) => abschnitt.bg === "BG-25");
  const saetze = abschnitte.filter((abschnitt) => abschnitt.bg === "BG-23");
  const summe = abschnitte.find((abschnitt) => abschnitt.bg === "BG-22");
  const kaeufer = abschnitte.find((abschnitt) => abschnitt.bg === "BG-7");
  // Summen stehen, wo die erste ihrer Gruppen stand
  const summenStelle = abschnitte.find((abschnitt) => abschnitt.bg === "BG-23" || abschnitt.bg === "BG-22");
  return abschnitte.flatMap((abschnitt): ERechnungAbschnitt[] => {
    if (abschnitt === summenStelle) return [summen(summe, saetze)];
    if (abschnitt.bg === "BG-23" || abschnitt.bg === "BG-22") return [];
    if (abschnitt.bg === "BG-25") {
      if (abschnitt !== positionen[0]) return [];
      return [{ titel: "Positionen", bg: "BG-25", zeilen: [], abschnitte: [], positionen: positionen.map(position) }];
    }
    if (BETEILIGTE.has(abschnitt.bg ?? "")) return [beteiligter(abschnitt)];
    if (abschnitt.bg === "BG-13") return [lieferung(abschnitt, kaeufer)];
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
