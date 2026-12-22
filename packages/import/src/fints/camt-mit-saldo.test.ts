import type { FinTSClient } from "lib-fints";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { formatMerken } from "./lesefehler.ts";
import { fintsStatement } from "./map.ts";
import { fintsClient, fintsKonten, fintsSynchronisieren, fintsUmsaetze } from "./sitzung.ts";
import { camtBericht, type FintsTestbank, startFintsTestbank } from "./testbank.ts";

const PRODUKT = { id: "TESTPRODUKT0123456789ABCD", version: "0.9" };
const IBAN = "DE02120300000000202051";
const UMSATZ = { tag: "2026-10-05", betrag: "100,00", name: "Muster GmbH", zweck: "Rechnung RE-2026-0042", ref: "R1" };
const TELEFON = { tag: "2026-10-06", betrag: "-49,99", name: "Telekom", zweck: "Telefon 10/2026", ref: "R2" };

const bal = (art: string, betrag: string) =>
  `<Bal><Tp><CdOrPrtry><Cd>${art}</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${betrag}</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-10-05</Dt></Dt></Bal>`;
const mitSalden = (...salden: string[]) => camtBericht(IBAN, { buchungen: [UMSATZ] }).replace("</Acct>", `</Acct>${salden.join("")}`);
/** Anfangssaldo 0,00, Endsaldo 50,01 zum 31.10. */
const MIT_SALDO = camtBericht(IBAN, { saldo: true, buchungen: [UMSATZ, TELEFON] });
const RUNDUNGSREST =
  '<Ntry><Amt Ccy="EUR">7.950000000004</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2026-10-05</Dt></BookgDt><AcctSvcrRef>R3</AcctSvcrRef></Ntry></Rpt>';
const ohneTag = (xml: string, tag: string, ...felder: string[]) => felder.reduce((x, feld) => x.replace(`<${feld}><Dt>${tag}</Dt></${feld}>`, ""), xml);

/** Was lib-fints aus CAMT mit Saldo falsch liest, auf dem ganzen Weg von der Antwort der Bank bis zum Kontoauszug */
describe("CAMT mit Saldo", () => {
  let bank: FintsTestbank;

  beforeAll(async () => {
    bank = await startFintsTestbank({ produktId: PRODUKT.id, konten: [{ iban: IBAN, nummer: "0000202051", name: "Girokonto" }] });
    bank.zustand.camt = true;
  });

  afterAll(() => bank.schliessen());

  async function auszug(...nachrichten: string[]) {
    bank.zustand.camtXml[IBAN] = nachrichten;
    const client = fintsClient(PRODUKT, { url: bank.url, blz: "12030000", benutzer: "max", pin: "12345" });
    await fintsSynchronisieren(client);
    client.selectTanMethod(921);
    await fintsSynchronisieren(client);
    const antwort = await fintsUmsaetze(client, fintsKonten(client).abrufbar[0]!, "2026-10-01", "2026-10-31");
    if (antwort.art !== "ok") throw new Error("Umsätze erwartet");
    return fintsStatement({ iban: IBAN, statements: antwort.wert, dateFrom: "2026-10-01", dateTo: "2026-10-31" });
  }

  it("nimmt den gebuchten Endsaldo (CLBD), nicht den verfügbaren (CLAV) mit Kreditlinie", async () => {
    // Reihenfolge wie im Beispiel der DK (Anlage 3 V26.11, S. 710): OPBD, CLBD, CLAV
    const gelesen = await auszug(mitSalden(bal("OPBD", "0.00"), bal("CLBD", "100.00"), bal("CLAV", "5100.00")));
    expect(gelesen).toMatchObject({ openingBalance: 0, closingBalance: 10000, warnings: [] });
  });

  it.each(["OPBD", "CLAV", "ITAV"])("nennt keinen Kontostand, wenn die Bank nur %s schickt, und übernimmt die Umsätze", async (art) => {
    const gelesen = await auszug(mitSalden(bal(art, "50.00")));
    expect(gelesen.closingBalance).toBeUndefined();
    expect(gelesen.transactions).toMatchObject([{ amount: 10000, bookingDate: "2026-10-05" }]);
  });

  describe("mehrere Berichte an einem Tag", () => {
    const endsaldo = async (salden: string[], aendern: (xml: string) => string = (xml) => xml) =>
      (await auszug(aendern(mitSalden(...salden)), mitSalden(bal("CLBD", "200.00")))).closingBalance;

    it.each(["OPBD", "PRCD"])("nimmt den Endsaldo aus dem letzten Teil, wenn der erste nur den Anfangssaldo (%s) nennt", async (art) => {
      expect(await endsaldo([bal(art, "0.00")])).toBe(20000);
    });

    it("nimmt keinen Endsaldo, wenn ein Bericht mit Umsätzen dieses Tages nur einen verfügbaren Saldo nennt", async () => {
      expect(await endsaldo([bal("CLAV", "1.00")])).toBeUndefined();
      // Auch wenn der Tag nur aus der Wertstellung folgt
      expect(await endsaldo([bal("CLAV", "1.00")], (xml) => ohneTag(xml, UMSATZ.tag, "BookgDt"))).toBeUndefined();
    });
  });

  it.each(["PDNG", "INFO", "FUTR"])("übernimmt einen Umsatz mit dem Status %s nicht", async (sts) => {
    const gelesen = await auszug(MIT_SALDO.replace("<Cd>BOOK</Cd>", `<Cd>${sts}</Cd>`));
    expect(gelesen.transactions).toMatchObject([{ amount: -4999 }]);
    // Der gebuchte Saldo gilt weiter, der Anfangssaldo folgt aus den gebuchten Umsätzen
    expect(gelesen).toMatchObject({ openingBalance: 10000, closingBalance: 5001 });
  });

  it("überspringt einen Umsatz mit unbekanntem Status mit Hinweis", async () => {
    const gelesen = await auszug(MIT_SALDO.replace("<Cd>BOOK</Cd>", "<Prtry>offen</Prtry>"));
    expect(gelesen.transactions).toMatchObject([{ amount: -4999 }]);
    expect(gelesen.warnings).toEqual(["Umsatz R1 mit unbekanntem Status übersprungen."]);
  });

  it("berichtigt eine Nachricht auch neben einer mit leerem Bericht", async () => {
    const leer = camtBericht(IBAN).replace(/<Rpt>.*<\/Rpt>/, "<Rpt/>");
    const vorgemerkt = mitSalden(bal("CLBD", "100.00"), bal("CLAV", "5100.00")).replace("<Cd>BOOK</Cd>", "<Cd>PDNG</Cd>");
    expect(await auszug(leer, vorgemerkt)).toMatchObject({ closingBalance: 10000, transactions: [] });
  });

  it("nimmt ohne Buchungstag die Wertstellung", async () => {
    const gelesen = await auszug(ohneTag(MIT_SALDO, UMSATZ.tag, "BookgDt"));
    expect(gelesen.transactions).toMatchObject([
      { bookingDate: "2026-10-05", valueDate: "2026-10-05", amount: 10000 },
      { bookingDate: "2026-10-06", amount: -4999 },
    ]);
    expect(gelesen).toMatchObject({ closingBalance: 5001, warnings: [] });
  });

  it("nimmt auch ohne Saldo die Wertstellung", async () => {
    const gelesen = await auszug(ohneTag(camtBericht(IBAN, { buchungen: [UMSATZ, TELEFON] }), UMSATZ.tag, "BookgDt"));
    expect(gelesen.transactions.map((t) => t.bookingDate)).toEqual(["2026-10-05", "2026-10-06"]);
    expect(gelesen.warnings).toEqual([]);
  });

  it("lehnt eine Antwort ab, wenn neben einem verfügbaren Saldo ein Betrag fehlt, statt 0 € zu buchen", async () => {
    const ohneBetrag = mitSalden(bal("CLAV", "50.00")).replace(/(<Ntry>)<Amt .*?<\/Amt>/, "$1");
    await expect(auszug(ohneBetrag)).rejects.toThrow("CAMT ohne gebuchten Saldo, Umsatz 1 in Bericht 1: Amt fehlt");
  });

  it("überspringt einen Betrag mit Rundungsrest, auch wenn der Saldo einen hat, und liest die übrigen", async () => {
    // Salden wie 101.960000000017 zeigt das Beispiel der comdirect in lib-fints 1.7.0 (dist/tests/camtParser.test.js)
    const gelesen = await auszug(mitSalden(bal("CLBD", "100.000000000004")).replace("</Rpt>", RUNDUNGSREST));
    expect(gelesen.transactions).toMatchObject([{ amount: 10000 }]);
    expect(gelesen.warnings).toEqual(["Umsatz R3 ohne gültiges Datum oder Betrag übersprungen."]);
  });

  it("übernimmt nichts, wenn nur lib-fints die Antwort lesen kann", async () => {
    // Nachgestellt mit einem Auftrag, der jede Antwort liest
    const auftrag = { segId: "HKCAZ", handleResponse: () => {} };
    const client = { startCustomerOrderInteraction: async (a: typeof auftrag) => a };
    formatMerken(client as unknown as FinTSClient);
    await client.startCustomerOrderInteraction(auftrag);
    const lesen = auftrag.handleResponse as (message: object, response: object) => void;
    const antwort = (xml: string) => ({ findAllSegments: () => [{ bookedTransactions: [xml] }] });
    expect(() => lesen(antwort("kein XML"), { statements: [] })).toThrow("CAMT ist kein lesbarer Kontobericht");
    expect(() => lesen(antwort(camtBericht(IBAN, { saldo: true })), { statements: [{ transactions: [] }] })).not.toThrow();
  });

  it("überspringt einen Umsatz ohne beide Tage mit Hinweis und liest die übrigen", async () => {
    const gelesen = await auszug(ohneTag(MIT_SALDO, UMSATZ.tag, "BookgDt", "ValDt"));
    expect(gelesen.transactions).toMatchObject([{ bookingDate: "2026-10-06" }]);
    expect(gelesen.warnings).toEqual(["Umsatz R1 ohne gültiges Datum oder Betrag übersprungen."]);
    expect(gelesen.closingBalance).toBe(5001);
  });

  it("liest einen Bericht mit leerem Ntry und Saldo weiter als Bericht ohne Umsatz", async () => {
    const leer = camtBericht(IBAN, { saldo: "12,34" }).replace("</Rpt>", "<Ntry/></Rpt>");
    expect(await auszug(leer)).toMatchObject({ closingBalance: 1234, transactions: [] });
  });

  it("liest denselben Umsatz mit und ohne Saldo gleich, damit er denselben Hash bekommt", async () => {
    const mit = await auszug(MIT_SALDO);
    const ohne = await auszug(camtBericht(IBAN, { buchungen: [UMSATZ, TELEFON] }));
    expect(mit.transactions).toEqual(ohne.transactions);
  });
});
