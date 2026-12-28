/*
 * Eine Angabe mit Code zeigt den lesbaren Namen, „Name (Code)“ steht im Tooltip. Beides reist als eine Zeichenkette durch die
 * Ansicht, getrennt durch Zeichen aus dem privaten Bereich von Unicode; die aus der Datei selbst werden vorher entfernt.
 */

// Keine Gruppe darf ein Markenzeichen enthalten: Sonst suchte der Ausdruck bei vielen offenen Marken quadratisch
const MARKE = /\uE000([^\uE000-\uE002]*)\uE001([^\uE000-\uE002]*)\uE002/g;

export const marke = (anzeige: string, tooltip: string): string => `\uE000${anzeige}\uE001${tooltip}\uE002`;

/** Ein Absender darf keine eigenen Marken setzen: Er versteckte sonst Text im Tooltip */
export const ohneMarken = (text: string): string => text.replace(/[\uE000-\uE002]/g, "");

/** Was man liest */
export const anzeige = (text: string): string => text.replace(MARKE, "$1");

/** Was der Tooltip sagt: „Name (Code)“ */
export const tooltip = (text: string): string => [...text.matchAll(MARKE)].map((treffer) => treffer[2]).join(" · ");

/** Der Text in Stücken, die mit Code tragen ihren Tooltip */
export function codeTeile(text: string): { text: string; tooltip?: string }[] {
  // split legt die Fundgruppen zwischen die Stücke: Text, Anzeige, Tooltip, Text, …
  const stuecke = text.split(MARKE);
  return stuecke.flatMap((stueck, nr) => {
    if (nr % 3 === 2 || stueck === "") return [];
    return [nr % 3 === 1 ? { text: stueck, tooltip: stuecke[nr + 1] ?? "" } : { text: stueck }];
  });
}
