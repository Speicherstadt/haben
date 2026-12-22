/*
 * Hilfen für Tests zur Laufzeit, nur über `@haben/core/laufzeit-vergleich` und nicht über index.ts.
 */

const attribute = (anzahl: number) => Array.from({ length: anzahl }, (_, i) => ` a${i}="1"`).join("");
const langerName = "x".repeat(500_000);

/** XML-Stücke mit ungewöhnlichem Aufbau, je mit einem gewöhnlichen Gegenstück: Name, ungewöhnlich, gewöhnlich */
export const UNGEWOEHNLICHES_XML: [string, string, string][] = [
  ["langen Elementnamen", `<${langerName}>${"<a/>".repeat(20_000)}</${langerName}>`, `<x>${"<a/>".repeat(20_000)}</x>`],
  ["vielen Attributen", `<x${attribute(5000)}>${"b<a/>".repeat(10_000)}</x>`, `<x${attribute(1)}>${"b<a/>".repeat(10_000)}</x>`],
];

/**
 * Wie viel länger braucht lesen() für die eine Eingabe als für die andere? Beide Läufe finden auf demselben Rechner statt,
 * deshalb hängt das Ergebnis nicht an dessen Tempo. Die Eingaben wechseln sich ab, damit eine Pause beide trifft, und der
 * kürzeste von fünf Läufen zählt. Ein auffälliger Wert gilt nur, wenn er sich beim zweimaligen Nachmessen bestätigt: Bei
 * wenigen Millisekunden reicht sonst ein ausgelasteter Rechner.
 */
export function laufzeitVerhaeltnis<T>(lesen: (eingabe: T) => unknown, ungewoehnlich: T, gewoehnlich: T): number {
  const dauer = (eingabe: T) => {
    const start = performance.now();
    lesen(eingabe);
    return performance.now() - start;
  };
  const messung = () => {
    const laeufe = Array.from({ length: 5 }, () => ({ ungewoehnlich: dauer(ungewoehnlich), gewoehnlich: dauer(gewoehnlich) }));
    return Math.min(...laeufe.map((lauf) => lauf.ungewoehnlich)) / Math.min(...laeufe.map((lauf) => lauf.gewoehnlich));
  };
  const erste = messung();
  return erste < 5 ? erste : Math.min(erste, messung(), messung());
}
