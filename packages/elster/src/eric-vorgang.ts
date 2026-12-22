import { testabruf } from "./postfach.ts";
import { mitPruefgrund } from "./rueckgabepuffer.ts";
import { mitServerMeldung } from "./serverantwort.ts";

const ERIC_OK = 0;

type Puffer = unknown;

interface EricVorgangApi {
  EricRueckgabepufferErzeugen: () => Puffer;
  EricRueckgabepufferInhalt: (puffer: Puffer) => string | null;
  EricRueckgabepufferFreigeben: (puffer: Puffer) => number;
  EricHoleFehlerText: (fehlerkode: number, puffer: Puffer) => number;
  EricBearbeiteVorgang43: (
    datenpuffer: string,
    datenartVersion: string,
    bearbeitungsFlags: number,
    druckParameter: object | null,
    cryptoParameter: object | null,
    transferHandle: number[] | null,
    rueckgabeXmlPuffer: Puffer,
    serverantwortXmlPuffer: Puffer,
  ) => number;
  EricBearbeiteVorgang: (
    datenpuffer: string,
    datenartVersion: string,
    bearbeitungsFlags: number,
    druckParameter: object | null,
    cryptoParameter: object | null,
    rueckgabeXmlPuffer: Puffer,
    serverantwortXmlPuffer: Puffer,
  ) => number;
}

interface EricVorgangRequest {
  op: string;
  xml: string;
  datenartVersion: string;
}

export function bearbeiteVorgang(
  eric: EricVorgangApi,
  request: EricVorgangRequest,
  flags: number,
  druck: object | null,
  crypto: object | null,
  mitTransferhandle: boolean,
  datenabholung: boolean,
  xml: string,
) {
  const rueckgabe = eric.EricRueckgabepufferErzeugen();
  const serverantwort = eric.EricRueckgabepufferErzeugen();
  try {
    const code = mitTransferhandle
      ? eric.EricBearbeiteVorgang43(xml, request.datenartVersion, flags, druck, crypto, datenabholung ? [0] : null, rueckgabe, serverantwort)
      : eric.EricBearbeiteVorgang(xml, request.datenartVersion, flags, druck, crypto, rueckgabe, serverantwort);
    const responseXml = eric.EricRueckgabepufferInhalt(rueckgabe) ?? "";
    const serverResponseXml = eric.EricRueckgabepufferInhalt(serverantwort) ?? "";
    const message = fehlerText(eric, code);
    return {
      code,
      // Bei einem Fehler nennt ERiC nur den allgemeinen Text; was seine Prüfregeln bemängeln, steht im Rückgabepuffer, was
      // der Server bemängelt, in seiner Antwort (#525)
      message:
        code === ERIC_OK ? message : mitServerMeldung(mitPruefgrund(message, responseXml, request.xml), serverResponseXml, testabruf(request.op, request.xml)),
      responseXml,
      serverResponseXml,
    };
  } finally {
    eric.EricRueckgabepufferFreigeben(rueckgabe);
    eric.EricRueckgabepufferFreigeben(serverantwort);
  }
}

export function fehlerText(eric: EricVorgangApi, code: number): string {
  const puffer = eric.EricRueckgabepufferErzeugen();
  try {
    eric.EricHoleFehlerText(code, puffer);
    return eric.EricRueckgabepufferInhalt(puffer) || `ERiC-Fehler ${code}`;
  } finally {
    eric.EricRueckgabepufferFreigeben(puffer);
  }
}
