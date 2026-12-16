/*
 * Buchungstag, Wertstellung und Saldotag stehen in CAMT als Dt oder DtTm, nach der DK-Anlage 3 (V26.11, Kap. 2.3.4) xs:date
 * und xs:dateTime. Beide erlauben einen Offset; in einem Beispiel der comdirect stehen Dt als 2025-12-10+01:00 und DtTm als
 * 2025-12-10T00:00:00.000+01:00 (lib-fints 3f2c65af6, src/tests/camtParser.test.ts; das -01:00 dort kam erst mit 6554b99 in
 * den Test). Gemeint ist der Tag, der dasteht: xs:date mit Offset ist der Kalendertag in dieser Zeitzone (XML Schema Teil 2,
 * 3.2.9).
 *
 * lib-fints (1.7.0, dist/camtParser.js) macht daraus einen Zeitpunkt. Auf einem Server in UTC, wie im Container, ist das noch
 * der Vortag, und den Offset gibt es danach nicht mehr. Bei einem Saldo liest es nur Dt und setzt statt DtTm das heutige Datum.
 */
const TAG_MIT_ZUSATZ = /<(\w+:)?(?:Dt|DtTm)>(\d{4}-\d{2}-\d{2})(?:T[^<]*|Z|[+-]\d{2}:\d{2})<\/(?:\w+:)?(?:Dt|DtTm)>/g;

/** CAMT-Nachricht, in der jedes Dt und DtTm nur den Tag nennt, den die Bank schreibt; parseDate liest ihn aus einer Datei genauso */
export function camtTageOhneZone(xml: string): string {
  return xml.replace(TAG_MIT_ZUSATZ, (_, prefix: string | undefined, tag: string) => `<${prefix ?? ""}Dt>${tag}</${prefix ?? ""}Dt>`);
}
