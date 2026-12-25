import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fintsVormerkungen } from "../vorgemerkt.ts";
import { fintsStatement } from "./map.ts";
import { fintsClient, fintsKonten, fintsSynchronisieren, fintsUmsaetze } from "./sitzung.ts";
import { camtBericht, type FintsTestbank, startFintsTestbank } from "./testbank.ts";

const PRODUKT = { id: "TESTPRODUKT0123456789ABCD", version: "0.9" };
const IBAN = "DE02120300000000202051";
const RECHNUNG = { tag: "2026-10-05", betrag: "100,00", name: "Muster GmbH", zweck: "Rechnung RE-2026-0042", ref: "R1" };
const TELEFON = { tag: "2026-10-06", betrag: "-49,99", name: "Telekom", zweck: "Telefon 10/2026", ref: "R2" };

/** Bericht mit Buchungen in diesem Status */
const mitStatus = (status: string, buchungen = [TELEFON]) => camtBericht(IBAN, { buchungen }).replaceAll("<Cd>BOOK</Cd>", `<Cd>${status}</Cd>`);

describe("vorgemerkte Umsätze aus CAMT (#1394)", () => {
  let bank: FintsTestbank;

  beforeAll(async () => {
    bank = await startFintsTestbank({ produktId: PRODUKT.id, konten: [{ iban: IBAN, nummer: "0000202051", name: "Girokonto" }] });
  });

  afterAll(() => bank.schliessen());

  beforeEach(() => {
    bank.zustand.camt = true;
  });

  /** Abruf mit den gebuchten Berichten der Bank und dem, was sie im Feld für nicht gebuchte Umsätze schickt */
  async function abrufen(gebucht: string[], nichtGebucht: string[] = []) {
    bank.zustand.camtXml = { [IBAN]: gebucht };
    bank.zustand.camtNichtGebucht = { [IBAN]: nichtGebucht };
    const client = fintsClient(PRODUKT, { url: bank.url, blz: "12030000", benutzer: "max", pin: "12345" });
    await fintsSynchronisieren(client);
    client.selectTanMethod(912);
    await fintsSynchronisieren(client);
    const antwort = await fintsUmsaetze(client, fintsKonten(client).abrufbar[0]!, "2026-10-01", "2026-10-31");
    if (antwort.art !== "ok") throw new Error("Umsätze erwartet");
    const statement = fintsStatement({ iban: IBAN, statements: antwort.wert, dateFrom: "2026-10-01", dateTo: "2026-10-31" });
    return {
      gebucht: statement.transactions.map((t) => t.counterpartyName),
      vorgemerkt: fintsVormerkungen(antwort.wert).map((v) => [v.date, v.amount, v.counterpartyName]),
      endsaldo: statement.closingBalance,
      warnungen: statement.warnings,
    };
  }

  it("behält PDNG neben den gebuchten, auch in einem Bericht ohne Saldo, INFO und FUTR nicht", async () => {
    const berichte = [camtBericht(IBAN, { buchungen: [RECHNUNG] }), mitStatus("PDNG"), mitStatus("INFO"), mitStatus("FUTR")];
    expect(await abrufen(berichte)).toMatchObject({ gebucht: ["Muster GmbH"], vorgemerkt: [["2026-10-06", -4999, "Telekom"]], warnungen: [] });
  });

  it("nennt keinen Tag, den lib-fints ergänzt hat", async () => {
    const ohneTage = mitStatus("PDNG")
      .replace(/<BookgDt>.*?<\/BookgDt>/, "")
      .replace(/<ValDt>.*?<\/ValDt>/, "");
    expect((await abrufen([ohneTage])).vorgemerkt).toEqual([[null, -4999, "Telekom"]]);
  });

  it.each([
    ["Betrag", /<Amt .*?<\/Amt>/],
    ["Richtung", /<CdtDbtInd>.*?<\/CdtDbtInd>/],
  ])("lässt eine Vormerkung ohne lesbare Angabe (%s) weg", async (_, feld) => {
    const berichte = [camtBericht(IBAN, { buchungen: [RECHNUNG] }), mitStatus("PDNG").replace(feld, "")];
    expect(await abrufen(berichte)).toMatchObject({ gebucht: ["Muster GmbH"], vorgemerkt: [] });
  });

  it("liest das eigene Feld für nicht gebuchte Umsätze und hält nichts daraus für gebucht", async () => {
    // Auch BOOK oder ein unbekannter Status steht dort für keine Buchung, und ein Saldo dort ist nicht der Kontostand
    const nichtGebucht = [mitStatus("PDNG"), camtBericht(IBAN, { saldo: "900,00", buchungen: [TELEFON] }), mitStatus("INFO"), mitStatus("XXXX")];
    expect(await abrufen([camtBericht(IBAN, { saldo: true, buchungen: [RECHNUNG] })], nichtGebucht)).toEqual({
      gebucht: ["Muster GmbH"],
      vorgemerkt: [["2026-10-06", -4999, "Telekom"]],
      endsaldo: 10000,
      warnungen: [],
    });
  });

  it.each([
    ["kein vollständiges XML", "<Document>"],
    ["kein XML", "kein XML"],
    ["XML mit überlanger Deklaration", `<?xml ${" ".repeat(300)}?>${mitStatus("PDNG")}`],
  ])("behält die gebuchten Umsätze und die lesbaren Vormerkungen, wenn in diesem Feld auch %s steht", async (_, unlesbar) => {
    expect(await abrufen([camtBericht(IBAN, { buchungen: [RECHNUNG] })], [unlesbar, mitStatus("PDNG")])).toMatchObject({
      gebucht: ["Muster GmbH"],
      vorgemerkt: [["2026-10-06", -4999, "Telekom"]],
    });
  });
});
