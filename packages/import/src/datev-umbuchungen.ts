import {
  ACCOUNTS,
  filingPeriodOfMonth,
  frequencyAt,
  isCustomRate,
  istSteuerkonto,
  monthOfDate,
  periodKey,
  revenueTaxCode,
  type Kontenrahmen,
  type VatFrequencySetting,
} from "@haben/core";
import { datevAutomatik } from "./datev-automatikkonten.ts";
import type { DatevExportEntry as Buchung, DatevExportLine as Zeile } from "./datev-export.ts";

const saldo = (l: Zeile) => l.debit - l.credit;

export const andererSatz = (datum: string) => isCustomRate(1900, datum) || isCustomRate(700, datum);

interface Anteil {
  buchung: Buchung;
  grundlage: boolean;
  richtung: number;
}

// § 18 Abs. 2 UStG: Das Kalenderquartal kann vom gewählten Exportquartal abweichen.
// https://www.gesetze-im-internet.de/ustg_1980/__18.html
function gruppen(journal: readonly Buchung[], kr: Kontenrahmen, fristen: readonly VatFrequencySetting[]) {
  const a = ACCOUNTS[kr];
  const zwischen = new Set<string>([a.vorsteuerNochNichtAbziehbar, ...Object.values(a.ustNichtFaellig)]);
  const result = new Map<string, Anteil[]>();
  for (const e of journal) {
    if (!e.steuerVorgang || andererSatz(e.date)) continue;
    const konto = e.lines.find((l) => zwischen.has(l.account));
    if (!konto) continue;
    const monat = monthOfDate(e.date);
    const zeitraum = filingPeriodOfMonth(monat, frequencyAt(fristen, monat));
    if (!zeitraum) continue;
    // Storno und Rechnung gehören zum selben Vorgang. Auf dem Zwischenkonto laufen sie in entgegengesetzte Richtungen.
    const { id, art } = e.steuerVorgang;
    const grundlage = art === "beleg" || (art === "rechnung" && e.lines.some((l) => l.account === a.forderungen));
    const richtung = Math.sign(saldo(konto)) * (grundlage ? 1 : -1);
    const key = `${id}|${periodKey(zeitraum)}`;
    const gruppe = result.get(key) ?? [];
    gruppe.push({ buchung: e, grundlage, richtung });
    result.set(key, gruppe);
  }
  return result.values();
}

/** Bei früher Zahlung storniert Haben die Freigabe am Leistungstag. Nur ein vollständiges, am selben Tag
 * ausgeglichenes Paar darf mit der dazugehörigen Steuerumbuchung entfallen, auch in einem späteren Monat. */
function freigabePaare(journal: readonly Buchung[], kr: Kontenrahmen) {
  const freigaben = new Map<string, Buchung>();
  const paare = new Set<Buchung>();
  for (const e of journal) {
    if (e.id && e.steuerVorgang?.art === "freigabe" && e.lines.every((l) => istSteuerkonto(kr, l.account))) freigaben.set(e.id, e);
  }
  for (const e of freigaben.values()) {
    const original = e.reversesId && freigaben.get(e.reversesId);
    if (!original || original.date !== e.date || original.steuerVorgang?.id !== e.steuerVorgang?.id) continue;
    if (steuerSalden([...original.lines, ...e.lines]).length) continue;
    paare.add(original);
    paare.add(e);
  }
  return paare;
}

/** Auf dem Zwischenkonto trägt die Erlösabgrenzung keinen Steuercode. Deshalb dort je Konto saldieren. */
function steuerSalden(zeilen: Zeile[]) {
  const summen = new Map<string, number>();
  for (const l of zeilen) summen.set(l.account, (summen.get(l.account) ?? 0) + saldo(l));
  return [...summen].flatMap(([account, betrag]) => {
    if (!betrag) return [];
    const codes = new Set(zeilen.filter((l) => l.account === account).map((l) => l.taxCode));
    return [{ account, debit: Math.max(betrag, 0), credit: Math.max(-betrag, 0), taxCode: codes.size === 1 ? ([...codes][0] ?? null) : null }];
  });
}

// Bei der Erlösabgrenzung steht der Satz am Automatikkonto. Bei § 13b Abs. 1 UStG steht der Code
// bis zur Zahlung oder Ausführung am Zwischenkonto (https://www.gesetze-im-internet.de/ustg_1980/__13b.html).
// Die BU-Schlüssel und die Gegenprobe kommen in beiden Fällen aus datev-export-steuer.ts wie bei #4328.
function mitSteuercode(kr: Kontenrahmen, basis: Buchung, sach: Zeile[]) {
  const a = ACCOUNTS[kr];
  const eu = basis.lines.some((l) => l.account === a.ustRcNochNichtEntstanden && l.taxCode === "RC13bEU");
  return sach.map((l) => {
    if (l.taxCode) return l;
    if (eu && l.account !== a.verbindlichkeiten) return { ...l, taxCode: "RC13bEU" };
    const automatik = datevAutomatik(kr, l.account);
    if (basis.steuerVorgang?.art !== "rechnung" || !automatik || automatik === "unbekannt" || automatik.art !== "ust") return l;
    return { ...l, taxCode: revenueTaxCode(automatik.rate) };
  });
}

/** Nur für „Mit Steuerschlüssel“ (#4471). Von der Zahlung bleibt z. B. Verbindlichkeiten an Bank stehen.
 * Stimmen Grundlage und sämtliche Steuerkonten beim Rückimport nicht überein, bleibt die ganze Gruppe unberührt. */
export function steuerUmbuchungen(
  journal: readonly Buchung[],
  kr: Kontenrahmen,
  fristen: readonly VatFrequencySetting[],
  zusammenfassen: (kr: Kontenrahmen, sach: Zeile[], steuern: Zeile[]) => Zeile[] | null,
) {
  const ersatz = new Map<Buchung, Zeile[]>();
  const erledigt = new Set<string>();
  const paare = freigabePaare(journal, kr);
  const sach = (e: Buchung) => e.lines.filter((l) => !istSteuerkonto(kr, l.account));
  for (const gruppe of gruppen(journal, kr, fristen)) {
    const aktiv = gruppe.filter(({ buchung }) => !paare.has(buchung));
    const aenderungen = new Map<Buchung, Zeile[]>();
    // Eine nachträglich erfasste Anzahlung nimmt die Steuer vom Leistungstag zurück und bucht sie am Zahlungstag.
    // Bei genau einer Rechnung im Zeitraum gehört auch die Gegenbewegung zu ihr. Storno und Rechnung getrennt prüfen.
    const eineRechnung = aktiv.every((a) => a.buchung.steuerVorgang?.art === "rechnung") && aktiv.filter((a) => a.grundlage).length === 1;
    const teile = eineRechnung ? [aktiv] : [1, -1].map((richtung) => aktiv.filter((a) => a.richtung === richtung));
    for (const anteile of teile) {
      const grundlagen = anteile.filter((a) => a.grundlage);
      const basis = grundlagen[0]?.buchung;
      const umbuchungen = anteile.filter((a) => !a.grundlage).map((a) => a.buchung);
      if (!basis || grundlagen.length !== 1 || !umbuchungen.length) continue;
      if (umbuchungen.some((e) => sach(e).reduce((sum, l) => sum + saldo(l), 0) !== 0)) continue;
      const steuer = [basis, ...umbuchungen].flatMap((e) => e.lines.filter((l) => istSteuerkonto(kr, l.account)));
      const lines = zusammenfassen(kr, mitSteuercode(kr, basis, sach(basis)), steuerSalden(steuer));
      if (!lines) continue;
      aenderungen.set(basis, lines);
      for (const e of umbuchungen) aenderungen.set(e, sach(e));
    }
    // Eine nachträglich zugeordnete Anzahlung kann die Steuer der Leistung wieder zurücknehmen.
    // Nie nur eine Richtung übernehmen und die Gegenbewegung im Stapel stehen lassen.
    if (aenderungen.size !== aktiv.length) continue;
    for (const [e, lines] of aenderungen) {
      ersatz.set(e, lines);
      erledigt.add(e.steuerVorgang!.id);
    }
  }
  for (const e of paare) if (erledigt.has(e.steuerVorgang!.id)) ersatz.set(e, []);
  return ersatz;
}
