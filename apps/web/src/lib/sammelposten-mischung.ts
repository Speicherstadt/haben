/*
 * Sammelposten und andere Abschreibung im selben Wirtschaftsjahr (#3923): Der Sammelposten gilt für alle in einem
 * Wirtschaftsjahr angeschafften, allein nutzbaren Wirtschaftsgüter über 250 € bis 1.000 € netto einheitlich (§ 6 Abs. 2a
 * Satz 5 EStG; BMF vom 30.09.2010, Rn. 6 und 7). Haben weist nur darauf hin: Ob etwas allein nutzbar ist, weiß es nicht.
 */

/** Betrieb der Anschaffung; null ohne eingeschaltete Betriebe */
type AnschaffungBetrieb = { id: string; name: string } | null;

/** Eine Anschaffung des Wirtschaftsjahres über 250 € bis 1.000 € netto, im Sammelposten oder anders abgesetzt */
export interface Anschaffung {
  name: string;
  sammelposten: boolean;
  betrieb: AnschaffungBetrieb;
}

/** Namen der Anschaffungen eines Betriebs im Sammelposten und daneben */
export interface SammelpostenMischung {
  betrieb: AnschaffungBetrieb;
  sammelposten: string[];
  anders: string[];
}

const namen = (anschaffungen: readonly Anschaffung[]) => [...new Set(anschaffungen.map((a) => a.name))];

/** Je Betrieb mit beidem ein Eintrag: Der Sammelposten wird je Bilanz bzw. EÜR gebildet (BMF vom 30.09.2010, Rn. 9) */
export function sammelpostenMischungen(anschaffungen: readonly Anschaffung[]): SammelpostenMischung[] {
  const betriebe = new Map(anschaffungen.map((a) => [a.betrieb?.id, a.betrieb]));
  return [...betriebe]
    .map(([id, betrieb]) => ({ betrieb, eigene: anschaffungen.filter((a) => a.betrieb?.id === id) }))
    .map(({ betrieb, eigene }) => ({
      betrieb,
      sammelposten: namen(eigene.filter((a) => a.sammelposten)),
      anders: namen(eigene.filter((a) => !a.sammelposten)),
    }))
    .filter((m) => m.sammelposten.length > 0 && m.anders.length > 0);
}

/** Bis sechs Namen alle, sonst fünf und die Zahl der übrigen, wie lange Listen (DESIGN.md) */
function aufzaehlung(liste: readonly string[]): string {
  const gezeigt = liste.length > 6 ? liste.slice(0, 5) : liste;
  const rest = liste.length - gezeigt.length;
  return `${gezeigt.map((name) => `„${name}“`).join(", ")}${rest > 0 ? ` und ${rest} weitere` : ""}`;
}

export function sammelpostenMischungText({ betrieb, sammelposten, anders }: SammelpostenMischung): string {
  return (
    `${betrieb ? `Betrieb „${betrieb.name}“: ` : ""}Im Sammelposten: ${aufzaehlung(sammelposten)}. Anders abgesetzt: ${aufzaehlung(anders)}. ` +
    "Ein Sammelposten gilt für alles aus dem Wirtschaftsjahr, was über 250 € bis 1.000 € netto kostet und allein nutzbar ist " +
    "(§ 6 Abs. 2a Satz 5 EStG). Ob das hier zutrifft, im Zweifel mit der Steuerberatung abstimmen."
  );
}
