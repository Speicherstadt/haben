import type { Cents } from "./money.ts";
import { words } from "./matching-text.ts";

interface Umsatz {
  bookingDate: string;
  amount: Cents;
  counterpartyName: string;
  counterpartyIban?: string | null;
  purpose: string;
}

type Dateiumsatz = Umsatz & { id: string };

const wortliste = (value: string) => [...words(value)].filter((wort) => /\p{L}/u.test(wort));
const text = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim();

function merkmale<T extends Umsatz>(umsatz: T) {
  const name = text(umsatz.counterpartyName);
  const zweck = text(umsatz.purpose);
  const namenswoerter = wortliste(name);
  return {
    umsatz,
    gruppe: `${umsatz.bookingDate}|${umsatz.amount}|`,
    iban: umsatz.counterpartyIban?.replace(/\s+/g, "").toUpperCase() ?? "",
    name,
    zweck,
    namenswoerter,
    ohneRechtsform: namenswoerter.join(" "),
    zweckwoerter: wortliste(zweck),
  };
}

type Merkmale = ReturnType<typeof merkmale>;
type Schluessel = (m: Merkmale) => string[];

/**
 * Vollständige und einmalige Erfassung (GoBD vom 28.11.2019, Rz. 36 und 41). Die Vergleichsregeln folgen #4419.
 * Jede Dateizeile höchstens einmal. Je Stufe alle Abrufzeilen prüfen, bevor eine schwächere Übereinstimmung zählt.
 * Auch bei vielen gleichen Beträgen nur die passenden Einträge nachschlagen, nicht alle Paare ausprobieren.
 */
export function mitDateienPaaren<T extends Umsatz>(abruf: readonly T[], datei: readonly Dateiumsatz[]): Map<T, string> {
  const paare = new Map<T, string>();
  if (!abruf.length || !datei.length) return paare;
  const zeilen = abruf.map(merkmale);
  const frei = new Set(datei.map(merkmale));

  function verbinde(bank: Schluessel, auszug = bank) {
    if (!frei.size || paare.size === zeilen.length) return;
    const index = new Map<string, typeof frei>();
    for (const eintrag of frei) {
      for (const wert of auszug(eintrag)) {
        const key = eintrag.gruppe + wert;
        const gruppe = index.get(key) ?? new Set();
        gruppe.add(eintrag);
        index.set(key, gruppe);
      }
    }
    for (const zeile of zeilen) {
      if (paare.has(zeile.umsatz)) continue;
      for (const wert of bank(zeile)) {
        const eintrag = index
          .get(zeile.gruppe + wert)
          ?.values()
          .next().value;
        if (!eintrag) continue;
        paare.set(zeile.umsatz, eintrag.umsatz.id);
        frei.delete(eintrag);
        for (const schluessel of auszug(eintrag)) index.get(eintrag.gruppe + schluessel)?.delete(eintrag);
        break;
      }
    }
  }

  verbinde(({ iban, zweck }) => (iban && zweck ? [`${iban}|${zweck}`] : []));
  verbinde(({ iban, name }) => (iban && name ? [`${iban}|${name}`] : []));
  verbinde(({ iban }) => (iban ? [iban] : []));

  // Ab hier muss auf mindestens einer Seite die IBAN fehlen. Zwei verschiedene IBANs widersprechen einander.
  function ohneWiderspruch(bank: Schluessel, auszug = bank) {
    verbinde(bank, (m) => (m.iban ? [] : auszug(m)));
    verbinde((m) => (m.iban ? [] : bank(m)), auszug);
  }

  function beidseitig(links: Schluessel, rechts: Schluessel) {
    ohneWiderspruch(links, rechts);
    ohneWiderspruch(rechts, links);
  }

  ohneWiderspruch(({ name, zweck }) => (name && zweck ? [`${name}|${zweck}`] : []));
  ohneWiderspruch(({ ohneRechtsform, zweck }) => (ohneRechtsform && zweck ? [`${ohneRechtsform}|${zweck}`] : []));
  ohneWiderspruch(({ name }) => (name ? [name] : []));
  // „Bäcker Nord“ und „Stromwerk Nord“ teilen nur den Zusatz. Zuerst den ganzen Namen ohne Rechtsform
  // vergleichen, einzelne Wörter nur bei einer Kurzform wie „Stromwerk“.
  ohneWiderspruch(({ ohneRechtsform }) => (ohneRechtsform ? [ohneRechtsform] : []));
  beidseitig(
    (m) => (m.namenswoerter.length === 1 ? m.namenswoerter : []),
    (m) => m.namenswoerter,
  );
  // Bei Karten steht der Händler manchmal nur im Zweck. Auch dort reicht ein einzelner Zusatz nicht.
  beidseitig(
    ({ namenswoerter }) => (namenswoerter.length ? [namenswoerter.slice(0, 2).join(" ")] : []),
    ({ zweckwoerter }) => zweckwoerter.flatMap((wort, i) => (i ? [wort, `${zweckwoerter[i - 1]} ${wort}`] : [wort])),
  );
  beidseitig(
    ({ zweck }) => (zweck ? [zweck] : []),
    ({ name, zweck }) => (!name && zweck ? [zweck] : []),
  );
  // Ohne vergleichbare Gegenseite bleibt der Abgleich nach Tag und Betrag erhalten.
  beidseitig(
    () => [""],
    ({ name }) => (name ? [] : [""]),
  );
  return paare;
}
