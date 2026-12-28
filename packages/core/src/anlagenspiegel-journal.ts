import { ASSET_ACCOUNTS } from "./afa.ts";
import type { AnlagenspiegelZeile } from "./anlagenspiegel.ts";
import { ebilanzPosition } from "./ebilanz.ts";
import type { Cents } from "./money.ts";
import type { Kontenrahmen } from "./posting.ts";

/*
 * Anlagenspiegel aus Buchungen, für Jahre, die mit Anschaffung und AfA aus einer anderen Buchhaltung ins Journal
 * übernommen sind: Das Anlagenverzeichnis kennt eine Anlage erst ab ihrem ersten Tag in Haben.
 */

export interface AnlagenBuchung {
  date: string;
  lines: readonly { account: string; debit: Cents; credit: Cents }[];
}

const AFA = "is.netIncome.regular.operatingTC.deprAmort.";
const ANLAGEVERMOEGEN = "bs.ass.fixAss.";

interface Stand {
  kosten: Cents;
  afa: Cents;
  sonderAfa: Cents;
}

/**
 * Eine Zeile je Anlagekonto. Mit Abschreibung im Buchungssatz ist die Bewegung AfA, sonst ändert sie die
 * Anschaffungskosten. Abgänge (Restbuchwert) und Saldenvorträge nennen die Anschaffungskosten nicht: Konten damit
 * fehlen im Ergebnis, der Abgleich mit der Bilanz meldet sie.
 */
export function anlagenspiegelAusBuchungen(
  kontenrahmen: Kontenrahmen,
  buchungen: readonly AnlagenBuchung[],
  jahr: { von: string; bis: string },
): AnlagenspiegelZeile[] {
  const a = ASSET_ACCOUNTS[kontenrahmen];
  const ohneKosten = new Set<string>([a.restbuchwert, a.restbuchwertGewinn]);
  const sonder = new Set<string>([a.sonderAfa, a.sonderAfaKfz]);
  const konten = new Map<string, { position: string; vorher: Stand; imJahr: Stand }>();
  const unklar = new Set<string>();
  for (const { date, lines } of buchungen) {
    if (date > jahr.bis) continue;
    const istAfa = lines.some((l) => ebilanzPosition(kontenrahmen, l.account, 1)?.startsWith(AFA));
    const istSonderAfa = lines.some((l) => sonder.has(l.account));
    const kostenFehlen = lines.some((l) => ohneKosten.has(l.account) || (l.account.length === 4 && l.account.startsWith("9")));
    for (const { account, debit, credit } of lines) {
      const position = ebilanzPosition(kontenrahmen, account, 1);
      if (!position?.startsWith(ANLAGEVERMOEGEN)) continue;
      if (kostenFehlen) unklar.add(account);
      const konto = konten.get(account) ?? { position, vorher: { kosten: 0, afa: 0, sonderAfa: 0 }, imJahr: { kosten: 0, afa: 0, sonderAfa: 0 } };
      konten.set(account, konto);
      const stand = date < jahr.von ? konto.vorher : konto.imJahr;
      if (istAfa) stand.afa += credit - debit;
      else stand.kosten += debit - credit;
      if (istSonderAfa) stand.sonderAfa += credit - debit;
    }
  }
  return [...konten].flatMap(([account, { position, vorher, imJahr }]) => {
    if (unklar.has(account)) return [];
    // GWG und Sammelposten scheiden aus, sobald sie abgeschrieben sind (wie anlagenspiegelZeile)
    const scheidetAus = account === a.gwg || account === a.sammelposten;
    const anfang = scheidetAus && vorher.kosten === vorher.afa ? { kosten: 0, afa: 0 } : vorher;
    const kosten = anfang.kosten + imJahr.kosten;
    const afa = anfang.afa + imJahr.afa;
    if (kosten === 0 && afa === 0 && imJahr.afa === 0) return [];
    const gehtAb = scheidetAus && kosten === afa;
    return [
      {
        position,
        akAnfang: anfang.kosten,
        zugaenge: imJahr.kosten,
        abgaenge: gehtAb ? kosten : 0,
        afaAnfang: anfang.afa,
        afaJahr: imJahr.afa,
        ...(imJahr.sonderAfa ? { sonderAfa: imJahr.sonderAfa } : {}),
        afaAbgaenge: gehtAb ? afa : 0,
      },
    ];
  });
}

const spiegelBuchwert = (z: AnlagenspiegelZeile): Cents => z.akAnfang + z.zugaenge - z.abgaenge - (z.afaAnfang + z.afaJahr - z.afaAbgaenge);

/**
 * Zeilen aus dem Verzeichnis, je Position ergänzt um die aus Buchungen, wenn beide zusammen den Bilanzwert ergeben.
 * Sonst bleibt es beim Verzeichnis: Dann steht die übernommene Anlage dort schon.
 */
export function anlagenspiegelErgaenzt(
  verzeichnis: readonly AnlagenspiegelZeile[],
  ausBuchungen: readonly AnlagenspiegelZeile[],
  werte: Readonly<Record<string, Cents>>,
): AnlagenspiegelZeile[] {
  const buchwert = (zeilen: readonly AnlagenspiegelZeile[], position: string) =>
    zeilen.filter((z) => z.position === position).reduce((summe, z) => summe + spiegelBuchwert(z), 0);
  const passt = ({ position }: AnlagenspiegelZeile) => buchwert(verzeichnis, position) + buchwert(ausBuchungen, position) === (werte[position] ?? 0);
  return [...verzeichnis, ...ausBuchungen.filter(passt)];
}
