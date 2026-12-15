import { Message, type Segment } from "lib-fints";
import { afterEach, expect, it, vi } from "vitest";
import { fintsClient, fintsSynchronisieren } from "./sitzung.ts";

const PRODUKT = { id: "TESTPRODUKT0123456789ABCD", version: "0.11" };
const ZUGANG = { url: "https://fints.testbank.example/fints", blz: "12030000", benutzer: "testperson", pin: "test-pin" };
const OK = "HIRMG:{n}:2+0010::Nachricht entgegengenommen.";
const BPD = [
  "HIBPA:{n}:3+1+280:12030000+Testbank+1+1+300",
  "HITANS:{n}:7+1+1+0+J:N:0:921:2:pushTAN:Decoupled::pushTAN:::Freigabe:2048:N:2:N:0:0:N:N:00:2:N:1:60:1:1:J:J",
  "HIPINS:{n}:1+1+1+0+5:20:6:Anmeldename:Kunden-ID:HKIDN:J:HKTAB:N",
  "HITABS:{n}:5+1+1+0",
];
const ANMELDUNG = [OK, "HIRMS:{n}:2+0020::Auftrag ausgeführt.+3920::Erlaubt.:921", ...BPD, "HISYN:{n}:4+TEST-SYSTEM"];

function antwort(segmente: string[], msgNr: number): Response {
  const rumpf = [...segmente.map((s, i) => s.replace("{n}", String(i + 2))), `HNHBS:${segmente.length + 2}:1+${msgNr}`].join("'") + "'";
  const kopf = (laenge: number) => `HNHBK:1:3+${String(laenge).padStart(12, "0")}+300+TEST-DIALOG+${msgNr}+TEST-DIALOG:${msgNr}'`;
  const text = kopf(Buffer.byteLength(kopf(0) + rumpf, "latin1")) + rumpf;
  return new Response(Buffer.from(text, "latin1").toString("base64"));
}

/** Bank, die die Anmeldung annimmt; den Medienabruf beantwortet `medien` */
function bank(medien: (msgNr: number) => Response): string[][] {
  const auftraege: string[][] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const nachricht = Message.decode(Buffer.from(String(init?.body), "base64").toString("latin1"));
    const ids = nachricht.segments.map((s: Segment) => s.header.segId).filter((id) => id.startsWith("HK"));
    auftraege.push(ids);
    const msgNr = (nachricht.segments.find((s) => s.header.segId === "HNHBK") as Segment & { msgNr?: number }).msgNr ?? 1;
    if (ids.includes("HKIDN")) return antwort(ANMELDUNG, msgNr);
    if (ids.includes("HKTAB")) return medien(msgNr);
    return antwort([OK], msgNr);
  });
  return auftraege;
}

async function mitVerfahren() {
  const client = fintsClient(PRODUKT, ZUGANG);
  expect((await fintsSynchronisieren(client)).art).toBe("ok");
  client.selectTanMethod(921);
  return client;
}

afterEach(() => vi.restoreAllMocks());

it("verbindet, wenn die Bank nach der Anmeldung den Abruf der TAN-Medien ablehnt", async () => {
  const auftraege = bank((msgNr) => antwort(["HIRMG:{n}:2+9050::Nachricht fehlerhaft.", "HIRMS:{n}:2+9010::Auftrag nicht verarbeitet."], msgNr));
  const client = await mitVerfahren();
  const vorher = auftraege.length;

  const antwortDerBank = await fintsSynchronisieren(client);

  expect(antwortDerBank.art).toBe("ok");
  expect(auftraege.slice(vorher)).toEqual([["HKIDN", "HKVVB", "HKTAN"], ["HKTAB"]]);
  expect(client.config.bankingInformation.systemId).toBe("TEST-SYSTEM");
});

it("wirft weiter, wenn der Medienabruf am Austausch mit der Bank scheitert", async () => {
  bank(() => new Response("kaputt", { status: 500 }));
  const client = await mitVerfahren();

  await expect(fintsSynchronisieren(client)).rejects.toThrow(/500/);
});
