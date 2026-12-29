import { describe, expect, it } from "vitest";
import { xmlBytes } from "./xml-bytes.ts";

const ausgabe = (xml: string) => new TextDecoder("utf-8", { fatal: true }).decode(xmlBytes(xml));

describe("Bytes eines Rechnungs-XML (#4412)", () => {
  it.each([
    ['<?xml version="1.0" encoding="ISO-8859-1"?>', '<?xml version="1.0" encoding="UTF-8"?>'],
    ['<?xml version="1.0" encoding="UTF-16"?>', '<?xml version="1.0" encoding="UTF-8"?>'],
    ["<?xml version='1.0' encoding='windows-1252' standalone='yes'?>", "<?xml version='1.0' encoding='UTF-8' standalone='yes'?>"],
    ['<?xml version="1.0"\n  encoding = "ISO-8859-15" ?>', '<?xml version="1.0"\n  encoding = "UTF-8" ?>'],
    // Leerraum davor liest @speicherstadt/einvoice trotzdem als Deklaration
    ['\r\n <?xml version="1.0" encoding="ISO-8859-1"?>', '\r\n <?xml version="1.0" encoding="UTF-8"?>'],
  ])("nennt statt %j die Kodierung UTF-8", (kopf, erwartet) => {
    expect(ausgabe(`${kopf}<a>Bäckerei Müßig €</a>`)).toBe(`${erwartet}<a>Bäckerei Müßig €</a>`);
  });

  it.each([
    '<?xml version="1.0" encoding="utf-8"?><a>Müßig</a>',
    '<?xml version="1.0" encoding="UTF-8"?><a>Müßig</a>',
    '<?xml version="1.0"?><a encoding="ISO-8859-1">Müßig</a>',
    '<a><!-- <?xml version="1.0" encoding="ISO-8859-1"?> --></a>',
    '<?xml-stylesheet href="a.xsl" encoding="ISO-8859-1"?><a/>',
    '<?xml version="1.0"?><?pi encoding="ISO-8859-1"?><a/>',
  ])("lässt %j Byte für Byte", (xml) => {
    expect(xmlBytes(xml)).toEqual(new TextEncoder().encode(xml));
  });
});
