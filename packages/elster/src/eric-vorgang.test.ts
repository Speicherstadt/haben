import { describe, expect, it } from "vitest";
import { bearbeiteVorgang, fehlerText } from "./eric-vorgang.ts";

/**
 * ERiC als Fake: Puffer sind Objekte mit Inhalt, jede Freigabe wird gezählt. Die Serverantwort hat den Aufbau aus
 * serverantwort.test.ts (Beispielantworten von erica, digitalservicebund, MIT); die Texte sind erfunden.
 */
const serverFehler = (code: number, text: string) => `<?xml version="1.0" encoding="UTF-8"?>
<Elster xmlns="http://www.elster.de/elsterxml/schema/v11">
  <TransferHeader version="11">
    <RC><Rueckgabe><Code>${code}</Code><Text>${text}</Text></Rueckgabe><Stack><Code></Code><Text></Text></Stack></RC>
  </TransferHeader>
</Elster>`;

interface FakePuffer {
  inhalt: string;
}

function fakeEric(antwort: { code: number; serverantwort?: string; rueckgabe?: string; wirft?: boolean }) {
  const erzeugt: FakePuffer[] = [];
  const freigegeben: FakePuffer[] = [];
  const vorgang = (rueckgabe: FakePuffer, serverantwort: FakePuffer) => {
    if (antwort.wirft) throw new Error("ERiC abgestürzt");
    rueckgabe.inhalt = antwort.rueckgabe ?? "";
    serverantwort.inhalt = antwort.serverantwort ?? "";
    return antwort.code;
  };
  const eric = {
    EricRueckgabepufferErzeugen: () => {
      const puffer = { inhalt: "" };
      erzeugt.push(puffer);
      return puffer;
    },
    EricRueckgabepufferInhalt: (puffer: unknown) => (puffer as FakePuffer).inhalt,
    EricRueckgabepufferFreigeben: (puffer: unknown) => {
      freigegeben.push(puffer as FakePuffer);
      return 0;
    },
    EricHoleFehlerText: (code: number, puffer: unknown) => {
      (puffer as FakePuffer).inhalt = code === 0 ? "Verarbeitung fehlerfrei." : "Allgemeiner Fehlertext von ERiC.";
      return 0;
    },
    EricBearbeiteVorgang43: (_x: string, _d: string, _f: number, _dr: unknown, _c: unknown, _t: unknown, r: unknown, s: unknown) =>
      vorgang(r as FakePuffer, s as FakePuffer),
    EricBearbeiteVorgang: (_x: string, _d: string, _f: number, _dr: unknown, _c: unknown, r: unknown, s: unknown) => vorgang(r as FakePuffer, s as FakePuffer),
  };
  return { eric, erzeugt, freigegeben };
}

const anmeldung = { op: "send", xml: "<Elster/>", datenartVersion: "UStVA_2026" };
const bearbeite = (eric: ReturnType<typeof fakeEric>["eric"], request = anmeldung) => bearbeiteVorgang(eric, request, 0, null, null, false, false, request.xml);

describe("bearbeiteVorgang", () => {
  it("hängt bei einem Fehler die Meldung des Servers an den Text von ERiC (#525)", () => {
    const { eric } = fakeEric({ code: 610301200, serverantwort: serverFehler(610101210, "Die Steuernummer ist unbekannt.") });
    expect(bearbeite(eric).message).toBe(
      "Allgemeiner Fehlertext von ERiC. Antwort des ELSTER-Servers: Transferheader 610101210 – Die Steuernummer ist unbekannt.",
    );
  });

  it("nennt bei einer abgelehnten Prüfung den Grund aus dem Rückgabepuffer statt des allgemeinen Texts", () => {
    const rueckgabe =
      "<EricBearbeiteVorgang><FehlerRegelpruefung><Nutzdatenticket>1</Nutzdatenticket>" +
      "<Text>Feld '$/Elster[1]/DatenTeil[1]/Steuernummer[1]$': Sie haben eine ungültige Steuernummer angegeben.</Text>" +
      "</FehlerRegelpruefung></EricBearbeiteVorgang>";
    const { eric } = fakeEric({ code: 610001002, rueckgabe });
    expect(bearbeite(eric)).toMatchObject({
      code: 610001002,
      message: "Feld „Steuernummer“: Sie haben eine ungültige Steuernummer angegeben.",
      // Gespeichert wird der Puffer, wie ERiC ihn liefert
      responseXml: rueckgabe,
    });
  });

  it("gibt beim Postfach mit Testmerker den Rat zum Haken „Nur Testübermittlung“ (#1791)", () => {
    const { eric } = fakeEric({ code: 610301200, serverantwort: serverFehler(601015001, "Verfahrensprüfung fehlgeschlagen.") });
    const postfach = { op: "postfach", xml: "<Elster><Testmerker>700000001</Testmerker></Elster>", datenartVersion: "PostfachAnfrage_32" };
    expect(bearbeite(eric, postfach).message).toContain("Haken „Nur Testübermittlung“ ausschalten");
  });

  it("gibt Rückgabe- und Serverpuffer frei, auch wenn ERiC wirft", () => {
    const { eric, erzeugt, freigegeben } = fakeEric({ code: 0, wirft: true });
    expect(() => bearbeite(eric)).toThrow("ERiC abgestürzt");
    expect(erzeugt).toHaveLength(2);
    expect(freigegeben).toEqual(erzeugt);
  });

  it("gibt nach einem Vorgang jeden Puffer frei, auch den des Fehlertexts", () => {
    const { eric, erzeugt, freigegeben } = fakeEric({ code: 0, rueckgabe: "<Rueckgabe/>" });
    expect(bearbeite(eric)).toMatchObject({ code: 0, message: "Verarbeitung fehlerfrei.", responseXml: "<Rueckgabe/>" });
    expect(erzeugt).toHaveLength(3);
    expect(new Set(freigegeben)).toEqual(new Set(erzeugt));
  });
});

describe("fehlerText", () => {
  it("nennt den Code, wenn ERiC keinen Text liefert, und gibt den Puffer frei", () => {
    const { eric, erzeugt, freigegeben } = fakeEric({ code: 0 });
    eric.EricHoleFehlerText = () => 0;
    expect(fehlerText(eric, 610001050)).toBe("ERiC-Fehler 610001050");
    expect(freigegeben).toEqual(erzeugt);
  });
});
