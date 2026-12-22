import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fintsClient, fintsKonten, fintsSynchronisieren, fintsUmsaetze } from "./sitzung.ts";
import { camtBericht, type FintsTestbank, type FintsTestbankUmsatz, startFintsTestbank } from "./testbank.ts";

/*
 * Die Meldung eines Lesefehlers steht im Server-Log, im Abrufprotokoll und im Audit-Log, das niemand mehr ändert. Aus den
 * Umsätzen darf darin nichts stehen, auch wenn lib-fints die Stelle zitiert, an der es scheitert.
 */
const PRODUKT = { id: "TESTPRODUKT0123456789ABCD", version: "0.9" };
const IBAN = "DE02120300000000202051";
const UMSATZ = { tag: "2026-10-05", betrag: "-4711,08", name: "Geheimname", iban: "DE89370400440532013000", zweck: "Geheimzweck", ref: "R1" };
const GEHEIM = /Geheim|4711|DE8937/;

describe("Meldung, wenn lib-fints die Umsätze nicht lesen kann", () => {
  let bank: FintsTestbank;
  const mt940: FintsTestbankUmsatz[] = [];

  beforeAll(async () => {
    bank = await startFintsTestbank({ produktId: PRODUKT.id, konten: [{ iban: IBAN, nummer: "0000202051", name: "Girokonto" }], umsaetze: { [IBAN]: mt940 } });
  });
  afterAll(() => bank.schliessen());

  /** Fehler des Abrufs; seine Ursache (cause) schriebe das Log mit, deshalb hat er keine */
  async function lesefehler(): Promise<Error> {
    const client = fintsClient(PRODUKT, { url: bank.url, blz: "12030000", benutzer: "max", pin: "12345" });
    await fintsSynchronisieren(client);
    client.selectTanMethod(921);
    await fintsSynchronisieren(client);
    return fintsUmsaetze(client, fintsKonten(client).abrufbar[0]!, "2026-10-01", "2026-10-31").then(
      () => expect.unreachable("Der Abruf hätte scheitern müssen"),
      (error: Error) => error,
    );
  }

  const erwartet = (format: string, grund: string) =>
    `Die Bank hat die Umsätze von Konto …2051 als ${format} geschickt, Haben kann sie nicht lesen (lib-fints: ${grund}). Bleibt der Fehler, die fehlenden Umsätze als Datei aus dem Online-Banking importieren.`;

  const bericht = (zweck: string) => camtBericht(IBAN, { saldo: true, buchungen: [UMSATZ] }).replace("Geheimzweck", zweck);

  it.each([
    ["ein Wort wie ein Attribut", bericht("an <Geheimname Geheimort>"), "Invalid CAMT XML structure"],
    ["ein Wort wie ein Element", bericht("an <Geheimname> 4711,08"), "Invalid CAMT XML structure"],
    ["ein Wort hinter dem Ende", bericht("</Geheimname>"), "Invalid CAMT XML structure"],
    // Die XML in UTF-8: Den Zeilentrenner U+2028 im Wort gibt es in ISO-8859-1 nicht
    [
      "ein Zeilentrenner im Wort",
      Buffer.from(bericht("an <Geheimname\u2028Geheimort>").replace("ISO-8859-1", "UTF-8")).toString("latin1"),
      "Invalid CAMT XML structure",
    ],
    [
      "eine Entity mit dem Wort als Namen",
      bericht("Zweck").replace("<Document", '<!DOCTYPE Document [<!ENTITY Geheim+ort "x">]><Document'),
      "Failed to parse CAMT document",
    ],
  ])("nennt aus CAMT nur, woran es liegt, nicht den Text: %s", async (_, xml, grund) => {
    bank.zustand.camt = true;
    bank.zustand.camtXml[IBAN] = [xml];
    const error = await lesefehler();
    expect(error.message).toBe(erwartet("CAMT", grund));
    expect(error.cause).toBeUndefined();
  });

  it("nennt aus MT940 die Stelle, nicht den Betrag davor", async () => {
    bank.zustand.camt = false;
    // Zweiter Umsatz ohne Buchungsschlüssel hinter dem Betrag
    mt940.push({ ...UMSATZ, ref: "R1\r\n:61:2610051005D4711,08?" });
    const error = await lesefehler();
    expect(error.message).toMatch(/\(lib-fints: Expected TransactionType token at position \d+\)\. Bleibt der Fehler/);
    expect(error.message).not.toMatch(GEHEIM);
    expect(error.cause).toBeUndefined();
  });

  it("lässt eine Meldung ohne Zitat ganz", async () => {
    bank.zustand.camt = true;
    bank.zustand.camtXml[IBAN] = ["<Document><Anderes/></Document>"];
    expect((await lesefehler()).message).toBe(erwartet("CAMT", "No BkToCstmrAcctRpt element found in CAMT document"));
  });
});
