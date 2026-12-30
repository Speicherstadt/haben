/** Die Angabe `encoding` in der XML-Deklaration am Anfang (XML 1.0, Produktionen [23], [80], [81]), auch nach Leerraum wie in einvoice */
const ENCODING = /^(\s*<\?xml\s[^>]*?\sencoding\s*=\s*)(["'])([A-Za-z][\w.-]*)\2/;

/**
 * Die Datei zu einem gespeicherten Rechnungs-XML: UTF-8, und die Deklaration sagt das auch. Eine übernommene E-Rechnung
 * ist dekodiert gespeichert, samt ihrer Angabe wie ISO-8859-1 oder UTF-16; ein Programm, das sich daran hält, läse die
 * UTF-8-Bytes sonst falsch (XML 1.0, 4.3.3). Nur diese Angabe ändert sich, der gespeicherte Text bleibt (GoBD, #4412).
 */
export function xmlBytes(xml: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(
    xml.replace(ENCODING, (angabe, davor: string, anfuehrung: string, name: string) =>
      name.toLowerCase() === "utf-8" ? angabe : `${davor}${anfuehrung}UTF-8${anfuehrung}`,
    ),
  );
}
