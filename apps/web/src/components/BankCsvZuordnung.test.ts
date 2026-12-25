import { BANK_CSV_FIELDS, type BankCsvMapping } from "@haben/import/bank-zuordnung";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DublettenHinweis, VorzeichenFeld } from "./BankCsvVorzeichen.tsx";
import {
  hinweiseZurZuordnung,
  kontoNachladen,
  mitSpalte,
  richtungenText,
  spalteWaehlen,
  vorzeichenZaehlt,
  zeigtZurueckgesetzt,
  type ZuordnungStart,
  zuordnungBeginnen,
  zuordnungFuerKonto,
  zuordnungNachladen,
} from "./bank-csv-zuordnung-start.ts";

const RECORDS = [
  { line: 1, cells: ["Buchungstag", "Gegenpartei", "Text", "Betrag"] },
  { line: 2, cells: ["2026-10-01", "Hafen Immobilien", "Miete Oktober", "-1190,00"] },
];

const STORED: BankCsvMapping = {
  header: ["Buchungstag", "Gegenpartei", "Text", "Betrag"],
  columns: {
    bookingDate: 0,
    amount: 3,
    counterpartyName: 1,
    purpose: 2,
  },
  amountFormat: "de",
};

describe("zuordnungNachladen", () => {
  it("übernimmt eine nachträglich geladene Zuordnung am Konto, solange im Dialog nichts geändert wurde", () => {
    const anfang = zuordnungNachladen(null, RECORDS, null, false);
    expect(anfang.saved).toBe(false);

    const nachgeladen = zuordnungNachladen(anfang, RECORDS, STORED, false);
    expect(nachgeladen.saved).toBe(true);
    expect(nachgeladen.mapping.columns.purpose).toBe(2);
  });

  it("überschreibt Änderungen des Nutzers nicht mehr", () => {
    const anfang = zuordnungNachladen(null, RECORDS, null, false);
    const geaendert = { ...anfang, mapping: { ...anfang.mapping, columns: { ...anfang.mapping.columns, purpose: null } }, saved: false };

    const danach = zuordnungNachladen(geaendert, RECORDS, STORED, true);
    expect(danach).toBe(geaendert);
  });

  it("behält den bisherigen Stand, wenn die nachgeladene Zuordnung nicht zur Kopfzeile passt", () => {
    const anfang = zuordnungNachladen(null, RECORDS, null, false);
    const fremd: BankCsvMapping = { ...STORED, header: ["Datum", "Wert"] };

    const danach = zuordnungNachladen(anfang, RECORDS, fremd, false);
    expect(danach).toBe(anfang);
  });

  it("übernimmt eine aktualisierte gespeicherte Zuordnung, wenn der Dialog vor router.invalidate() noch den alten Stand sah", () => {
    const alt = zuordnungNachladen(null, RECORDS, STORED, false);
    expect(alt.saved).toBe(true);
    expect(alt.mapping.columns.purpose).toBe(2);

    const aktualisiert: BankCsvMapping = {
      ...STORED,
      columns: { ...STORED.columns, purpose: null },
    };
    const danach = zuordnungNachladen(alt, RECORDS, aktualisiert, false);
    expect(danach.saved).toBe(true);
    expect(danach.mapping.columns.purpose).toBeNull();
  });
});

/*
 * Regel: Nach dem Wechsel auf Konto B zeigt der Dialog, was er zeigte, wäre B zuerst gewählt worden. Was die Person im
 * Dialog selbst gewählt hat, bleibt; was aus der Zuordnung von Konto A kam, geht.
 */
describe("Konto im Dialog wechseln (#521)", () => {
  // Haben schlägt für diese Kopfzeile Buchungstag, Name der Gegenseite, Zweck, Betrag und die Richtung vor
  const DATEI = [
    { line: 1, cells: ["Buchungstag", "Name", "Zweck", "Betrag", "S/H", "Notiz"] },
    { line: 2, cells: ["01.10.2026", "Hafen Immobilien", "Miete Oktober", "1190,00", "S", "privat"] },
  ];
  const HEADER = DATEI[0]!.cells;
  /** Zuordnung von Konto A: ohne Richtung, umgekehrt, der Zweck aus „Notiz“ */
  const KONTO_A: BankCsvMapping = { header: HEADER, columns: { bookingDate: 0, amount: 3, purpose: 5 }, amountFormat: "en", invertSign: true };
  const ANDERE_KOPFZEILE: BankCsvMapping = { ...KONTO_A, header: ["Datum", "Wert"], columns: { bookingDate: 0, amount: 1 } };
  const ohneKonto = () => zuordnungBeginnen(DATEI, null);
  const beiA = () => zuordnungBeginnen(DATEI, KONTO_A);

  it.each([
    ["ohne gespeicherte Zuordnung", null],
    ["mit einer Zuordnung für eine andere Kopfzeile", ANDERE_KOPFZEILE],
  ])("Konto %s: Satz, Haken, Spalten und Zahlenformat von Konto A sind weg", (_fall, stored) => {
    expect(beiA()).toMatchObject({ saved: true, mapping: KONTO_A });
    const danach = zuordnungFuerKonto(beiA(), DATEI, stored);
    expect(danach).toEqual({ ...zuordnungBeginnen(DATEI, stored), zurueckgesetzt: true });
    expect(danach.saved).toBe(false);
    expect(danach.mapping).toMatchObject({ amountFormat: "de", columns: { purpose: 2, direction: 4 } });
    expect(danach.mapping.invertSign ?? false).toBe(false);
  });

  it("Konto mit Zuordnung für dieselbe Kopfzeile: es gilt seine, auch über eigene Änderungen hinweg", () => {
    const kontoB: BankCsvMapping = { ...KONTO_A, columns: { bookingDate: 0, amount: 3, direction: 4 }, amountFormat: "de", invertSign: false };
    for (const bisher of [beiA(), spalteWaehlen(beiA(), "purpose", 2), ohneKonto()]) {
      const danach = zuordnungFuerKonto(bisher, DATEI, kontoB);
      expect(danach).toEqual(zuordnungBeginnen(DATEI, kontoB));
      expect(danach).toMatchObject({ saved: true, mapping: kontoB });
    }
  });

  it("Konto mit Zuordnung für dieselbe Kopfzeile: auch der Hinweis, dass der Haken entfällt, bleibt beim vorigen Konto", () => {
    const kontoB: BankCsvMapping = { ...KONTO_A, columns: { bookingDate: 0, amount: 3 }, amountFormat: "de" };
    const entfallen = spalteWaehlen(beiA(), "direction", 4);
    expect(entfallen.umkehrenEntfallen).toBe(true);
    expect(zuordnungFuerKonto(entfallen, DATEI, kontoB)).toEqual(zuordnungBeginnen(DATEI, kontoB));
  });

  it("gewechselt, während die Datei noch gelesen wird: es gilt die Zuordnung des neuen Kontos", () => {
    const kontoB: BankCsvMapping = { ...KONTO_A, columns: { bookingDate: 0, amount: 3, direction: 4 }, amountFormat: "de", invertSign: false };
    expect(zuordnungNachladen(null, DATEI, kontoB, true)).toMatchObject({ saved: true, mapping: kontoB });
    expect(zuordnungNachladen(null, DATEI, null, true)).toEqual(ohneKonto());
  });

  describe.each([
    ["Betrag und Richtung", ["debit", "credit"]],
    ["Soll und Haben", ["amount", "direction"]],
  ])("Konto A mit einer eigenen Spalte für jedes Feld, %s", (_fall, ohne) => {
    // Vorn je Feld eine Spalte mit bekanntem Namen, dahinter die von Konto A, zuletzt die, die man selbst wählt
    const bekannt = ["Buchungstag", "Wertstellung", "Betrag", "S/H", "Soll", "Haben", "Währung", "Name", "IBAN", "Zweck", "Umsatzart", "Referenz"];
    const datei = [
      { line: 1, cells: [...bekannt, ...bekannt.map((name) => `${name} von A`), "Selbst gewählt"] },
      { line: 2, cells: ["01.10.2026", "01.10.2026", "5,00", "S", ...Array.from({ length: 21 }, () => "x")] },
    ];
    const felder = BANK_CSV_FIELDS.map(({ key }) => key).filter((key) => !ohne.includes(key));
    const kontoA: BankCsvMapping = {
      header: datei[0]!.cells,
      columns: Object.fromEntries(felder.map((key, i) => [key, bekannt.length + i])),
      amountFormat: "de",
    };
    const vorschlag = {
      bookingDate: 0,
      valueDate: 1,
      amount: 2,
      direction: 3,
      debit: null,
      credit: null,
      currency: 6,
      counterpartyName: 7,
      counterpartyIban: 8,
      purpose: 9,
      type: 10,
      bankReference: 11,
    };

    it("nimmt keine davon mit", () => {
      expect(zuordnungFuerKonto(zuordnungBeginnen(datei, kontoA), datei, null).mapping.columns).toEqual(vorschlag);
    });

    it.each(felder)("behält nur die selbst gewählte für %s", (key) => {
      const { mapping } = zuordnungFuerKonto(spalteWaehlen(zuordnungBeginnen(datei, kontoA), key, 24), datei, null);
      expect(mapping.columns).toEqual({ ...vorschlag, [key]: 24 });
    });
  });

  it("zählt ein zurückgestelltes Feld nicht als eigene Änderung, auch wenn es in der Zuordnung von Konto A fehlt", () => {
    const zurueck = spalteWaehlen(spalteWaehlen(beiA(), "counterpartyName", 5), "counterpartyName", null);
    const danach = zuordnungFuerKonto(spalteWaehlen(zurueck, "purpose", null), DATEI, null);
    expect(danach.mapping.columns).toMatchObject({ counterpartyName: 1, purpose: null });
  });

  describe("sagt, dass die vorige Zuordnung weg ist", () => {
    it("nach dem Wechsel auf ein Konto ohne passende Zuordnung, auch mit eigenen Änderungen", () => {
      expect(zuordnungFuerKonto(beiA(), DATEI, null).zurueckgesetzt).toBe(true);
      const geaendert = zuordnungFuerKonto(spalteWaehlen(beiA(), "purpose", null), DATEI, null);
      expect(geaendert.zurueckgesetzt).toBe(true);
      // Es gilt auch für das nächste Konto ohne Zuordnung und nach einer weiteren Änderung
      expect(zuordnungFuerKonto(spalteWaehlen(geaendert, "purpose", 5), DATEI, ANDERE_KOPFZEILE).zurueckgesetzt).toBe(true);
    });

    it("nicht, wenn sich nichts geändert hat: Zuordnung des neuen Kontos, nur Vorschlag und eigene Wahl, oder der Vorschlag ist gleich", () => {
      expect(zuordnungFuerKonto(zuordnungFuerKonto(beiA(), DATEI, null), DATEI, KONTO_A).zurueckgesetzt ?? false).toBe(false);
      expect(zuordnungFuerKonto(spalteWaehlen(ohneKonto(), "purpose", 5), DATEI, null).zurueckgesetzt ?? false).toBe(false);
      const wieVorschlag = zuordnungBeginnen(DATEI, ohneKonto().mapping);
      expect(wieVorschlag.saved).toBe(true);
      const danach = zuordnungFuerKonto(wieVorschlag, DATEI, null);
      expect({ saved: danach.saved, zurueckgesetzt: danach.zurueckgesetzt ?? false }).toEqual({ saved: false, zurueckgesetzt: false });
      // Auch nicht, wenn man daran etwas geändert hat: Die Änderung bleibt, der Rest war schon der Vorschlag
      const eigene = zuordnungFuerKonto(spalteWaehlen(wieVorschlag, "purpose", 5), DATEI, null);
      expect({ purpose: eigene.mapping.columns.purpose, zurueckgesetzt: eigene.zurueckgesetzt ?? false }).toEqual({ purpose: 5, zurueckgesetzt: false });
    });
  });

  describe("Hinweis am Konto: „keine Zuordnung gespeichert“", () => {
    const zurueckgesetzt = zuordnungFuerKonto(beiA(), DATEI, null);

    it("steht da, solange das gewählte Konto keine für diese Datei hat, auch nach einer eigenen Änderung", () => {
      for (const start of [zurueckgesetzt, spalteWaehlen(zurueckgesetzt, "purpose", null)]) {
        expect(zeigtZurueckgesetzt(start, "konto-b", DATEI, null)).toBe(true);
        expect(zeigtZurueckgesetzt(start, "konto-b", DATEI, ANDERE_KOPFZEILE)).toBe(true);
      }
    });

    it("verschwindet, sobald die Kontenliste doch eine für diese Datei bringt", () => {
      // Gewechselt, bevor die Liste nach dem Import neu geladen war: Der Dialog lädt nichts nach, der Satz wäre aber falsch
      const bleibt = zuordnungNachladen(zurueckgesetzt, DATEI, KONTO_A, true);
      expect(bleibt.zurueckgesetzt).toBe(true);
      expect(zeigtZurueckgesetzt(bleibt, "konto-a", DATEI, KONTO_A)).toBe(false);
    });

    it("fehlt ohne Konto und wenn sich nichts geändert hat", () => {
      expect(zeigtZurueckgesetzt(zurueckgesetzt, "", DATEI, null)).toBe(false);
      expect(zeigtZurueckgesetzt(ohneKonto(), "konto-b", DATEI, null)).toBe(false);
      expect(zeigtZurueckgesetzt(null, "konto-b", null, null)).toBe(false);
    });
  });

  it("zurück auf Konto A: wieder dessen Zuordnung", () => {
    expect(zuordnungFuerKonto(zuordnungFuerKonto(beiA(), DATEI, null), DATEI, KONTO_A)).toEqual(beiA());
  });

  it("behält, was man ohne gespeicherte Zuordnung selbst gewählt hat, auch den Haken", () => {
    const vonHand = spalteWaehlen(spalteWaehlen(ohneKonto(), "direction", null), "purpose", 5);
    const mitHaken = { ...vonHand, mapping: { ...vonHand.mapping, invertSign: true } };
    expect(zuordnungFuerKonto(mitHaken, DATEI, null)).toBe(mitHaken);
    expect(zuordnungFuerKonto(mitHaken, DATEI, ANDERE_KOPFZEILE)).toBe(mitHaken);
  });

  it("behält eigene Änderungen an der Zuordnung von Konto A, aber nicht deren Rest", () => {
    const geaendert = spalteWaehlen(beiA(), "counterpartyName", 5);
    const danach = zuordnungFuerKonto(spalteWaehlen(geaendert, "purpose", null), DATEI, null);
    // Wie Konto B zuerst gewählt und dort dieselben Felder geändert
    const erwartet = spalteWaehlen(spalteWaehlen(ohneKonto(), "counterpartyName", 5), "purpose", null);
    expect(danach.mapping).toEqual(erwartet.mapping);
    expect(danach.mapping).toMatchObject({ amountFormat: "de", columns: { counterpartyName: 5, purpose: null, direction: 4 } });
    expect(danach.mapping.invertSign ?? false).toBe(false);
  });

  it("behält ein selbst gewähltes Zahlenformat", () => {
    const deutsch: BankCsvMapping = { ...KONTO_A, amountFormat: "de" };
    const start = zuordnungBeginnen(DATEI, deutsch);
    const danach = zuordnungFuerKonto({ ...start, saved: false, mapping: { ...start.mapping, amountFormat: "en" } }, DATEI, null);
    expect(danach.mapping).toMatchObject({ amountFormat: "en", columns: { purpose: 2 } });
  });

  it("behält einen selbst gesetzten Haken, wenn das Vorzeichen beim neuen Konto noch zählt", () => {
    const ohneHaken: BankCsvMapping = { ...KONTO_A, invertSign: false };
    const gesetzt = (start: ZuordnungStart) => ({ ...start, saved: false, mapping: { ...start.mapping, invertSign: true } });
    // Der Vorschlag bringt hier die Richtung mit; beides zusammen lehnte der Server ab
    const mitRichtung = zuordnungFuerKonto(gesetzt(zuordnungBeginnen(DATEI, ohneHaken)), DATEI, null);
    const { columns, invertSign = false } = mitRichtung.mapping;
    expect({ direction: columns.direction, invertSign }).toEqual({ direction: 4, invertSign: false });
    // Der Dialog sagt es wie beim Zuordnen einer Spalte: „Vorzeichen umkehren“ entfällt
    expect(mitRichtung.umkehrenEntfallen).toBe(true);
    const ohneRichtung = DATEI.map(({ line, cells }) => ({ line, cells: cells.map((cell, i) => (i === 4 ? "" : cell)) }));
    const stored: BankCsvMapping = { ...ohneHaken, header: ohneRichtung[0]!.cells };
    const ohne = zuordnungFuerKonto(gesetzt(zuordnungBeginnen(ohneRichtung, stored)), ohneRichtung, null);
    expect(ohne.mapping).toMatchObject({ invertSign: true, columns: { direction: null } });
    expect(ohne.umkehrenEntfallen ?? false).toBe(false);
  });

  it("behält den selbst gesetzten Haken, wenn man dafür die Richtung selbst weggenommen hat", () => {
    // Auch Haben schlägt die Richtung vor; dass sie hier nicht gilt, hat die Person entschieden
    const ohneRichtung = spalteWaehlen(
      zuordnungBeginnen(DATEI, { ...KONTO_A, columns: { ...KONTO_A.columns, direction: 4 }, invertSign: false }),
      "direction",
      null,
    );
    const danach = zuordnungFuerKonto({ ...ohneRichtung, mapping: { ...ohneRichtung.mapping, invertSign: true } }, DATEI, null);
    expect(danach.mapping).toMatchObject({ invertSign: true, columns: { direction: null } });
    expect(danach.umkehrenEntfallen ?? false).toBe(false);
  });

  it("setzt keinen Haken und nennt keinen, den niemand gesetzt hat", () => {
    const ohneHaken: BankCsvMapping = { ...KONTO_A, invertSign: false };
    const ohneRichtung = DATEI.map(({ line, cells }) => ({ line, cells: cells.map((cell, i) => (i === 4 ? "" : cell)) }));
    for (const datei of [DATEI, ohneRichtung]) {
      const start = zuordnungBeginnen(datei, { ...ohneHaken, header: datei[0]!.cells });
      const danach = zuordnungFuerKonto(spalteWaehlen(start, "purpose", null), datei, null);
      expect(danach.mapping.columns.purpose).toBeNull();
      expect({ haken: danach.mapping.invertSign ?? false, entfallen: danach.umkehrenEntfallen ?? false }).toEqual({ haken: false, entfallen: false });
    }
  });

  it("lässt den selbst gesetzten Haken weg und sagt es, wenn der Vorschlag Soll und Haben mitbringt", () => {
    const datei = [
      { line: 1, cells: ["Buchungstag", "Soll", "Haben"] },
      { line: 2, cells: ["01.10.2026", "5,00", ""] },
    ];
    const start = zuordnungBeginnen(datei, { header: datei[0]!.cells, columns: { bookingDate: 0, amount: 1 }, amountFormat: "de" });
    const danach = zuordnungFuerKonto({ ...start, saved: false, mapping: { ...start.mapping, invertSign: true } }, datei, null);
    expect(danach).toMatchObject({ umkehrenEntfallen: true, mapping: { columns: { amount: null, debit: 1, credit: 2 } } });
    expect(danach.mapping.invertSign ?? false).toBe(false);
  });

  it("nimmt den Haken von Konto A auch dann nicht mit, wenn man dort schon etwas anderes geändert hat", () => {
    const ohneRichtung = DATEI.map(({ line, cells }) => ({ line, cells: cells.map((cell, i) => (i === 4 ? "" : cell)) }));
    const start = zuordnungBeginnen(ohneRichtung, { ...KONTO_A, header: ohneRichtung[0]!.cells });
    const danach = zuordnungFuerKonto(spalteWaehlen(start, "purpose", 2), ohneRichtung, null);
    expect(danach.mapping.columns).toMatchObject({ purpose: 2, direction: null });
    expect(danach.mapping.invertSign ?? false).toBe(false);
  });

  it("sagt nach dem Wechsel nicht mehr, dass der Haken von Konto A entfällt", () => {
    const mitRichtung = spalteWaehlen(beiA(), "direction", 4);
    expect(mitRichtung.umkehrenEntfallen).toBe(true);
    const danach = zuordnungFuerKonto(mitRichtung, DATEI, null);
    expect(danach.umkehrenEntfallen ?? false).toBe(false);
    expect(danach.mapping.columns.direction).toBe(4);
  });

  describe("steht die Kopfzeile von Konto A in einer anderen Zeile als der Vorschlag", () => {
    // Haben schlägt Zeile 1 vor (mehr gefüllte Zellen), Konto A hat Zeile 2 gespeichert
    const zeilen = [
      { line: 1, cells: ["Auszug", "Musterbank", "Girokonto", "EUR"] },
      { line: 2, cells: ["Buchungstag", "Zweck", "Betrag"] },
      { line: 3, cells: ["01.10.2026", "Miete", "-5,00"] },
    ];
    const stored: BankCsvMapping = { header: zeilen[1]!.cells, columns: { bookingDate: 0, amount: 2 }, amountFormat: "de" };

    it("gilt ohne eigene Änderung die vorgeschlagene Zeile", () => {
      expect(zuordnungBeginnen(zeilen, null).headerRow).toBe(0);
      expect(zuordnungFuerKonto(zuordnungBeginnen(zeilen, stored), zeilen, null)).toEqual({ ...zuordnungBeginnen(zeilen, null), zurueckgesetzt: true });
    });

    it("heißt es nicht „keine Zuordnung gespeichert“, wenn die nachgeladene des Kontos für eine andere Zeile der Datei gilt als die gezeigte", () => {
      const start = zuordnungFuerKonto(zuordnungBeginnen(zeilen, stored), zeilen, null);
      expect(start).toMatchObject({ headerRow: 0, zurueckgesetzt: true });
      expect(zeigtZurueckgesetzt(start, "konto-b", zeilen, null)).toBe(true);
      expect(zeigtZurueckgesetzt(start, "konto-b", zeilen, stored)).toBe(false);
    });

    it("gilt bei einem Konto mit eigener Zuordnung dessen Zeile", () => {
      const kontoB: BankCsvMapping = { header: zeilen[0]!.cells, columns: { bookingDate: 0, amount: 2 }, amountFormat: "de" };
      expect(zuordnungFuerKonto(zuordnungBeginnen(zeilen, stored), zeilen, kontoB)).toMatchObject({ headerRow: 0, saved: true, mapping: kontoB });
    });

    it("bleibt auch die erste Zeile der Datei, wenn man sie selbst gewählt hat", () => {
      // Hier steht die Tabelle oben, und Haben schlägt die breitere Zeile darunter vor
      const datei = [
        zeilen[1]!,
        zeilen[2]!,
        { line: 4, cells: ["Kontostand", "alt", "neu", "EUR"] },
        { line: 5, cells: ["31.10.2026", "5,00", "0,00", "EUR"] },
      ];
      expect(zuordnungBeginnen(datei, null).headerRow).toBe(2);
      expect(zuordnungFuerKonto(zuordnungBeginnen(datei, stored, 0), datei, null)).toMatchObject({ headerRow: 0, saved: false });
    });

    it("bleibt die Zeile, wenn man sie selbst gewählt oder an ihren Spalten etwas geändert hat", () => {
      const gewaehlt = zuordnungFuerKonto(zuordnungBeginnen(zeilen, stored, 1), zeilen, null);
      expect(gewaehlt).toMatchObject({ headerRow: 1, saved: false, mapping: { columns: { purpose: 1 } } });
      const geaendert = zuordnungFuerKonto(spalteWaehlen(zuordnungBeginnen(zeilen, stored), "valueDate", 0), zeilen, null);
      expect(geaendert).toMatchObject({ headerRow: 1, saved: false, mapping: { columns: { valueDate: 0, purpose: 1 } } });
    });
  });

  it("lässt die frühere Zuordnung des Kontos nicht stehen, wenn erst nach dem Öffnen eine für eine andere Kopfzeile eintrifft", () => {
    // Das Konto merkt sich nur eine Zuordnung; inzwischen gilt sie für eine andere Kopfzeile
    expect(zuordnungNachladen(beiA(), DATEI, ANDERE_KOPFZEILE, false)).toEqual({ ...ohneKonto(), zurueckgesetzt: true });
    const bearbeitet = spalteWaehlen(beiA(), "purpose", null);
    expect(zuordnungNachladen(bearbeitet, DATEI, ANDERE_KOPFZEILE, true)).toBe(bearbeitet);
  });
});

describe("Hinweise zu einer geänderten Zuordnung (#521)", () => {
  const mitDatum = (mapping: BankCsvMapping): BankCsvMapping => ({ ...mapping, columns: { ...mapping.columns, bookingDate: 1 } });
  const mitRichtung = (mapping: BankCsvMapping): BankCsvMapping => ({ ...mapping, columns: { ...mapping.columns, direction: 2, purpose: null } });
  const umgekehrt: BankCsvMapping = { ...STORED, invertSign: true };

  it("ändern sich Vorzeichen und Buchungstag zugleich, gelten beide Hinweise", () => {
    expect(hinweiseZurZuordnung(STORED, mitDatum(umgekehrt))).toEqual({ dubletten: true, vorzeichen: true });
    expect(hinweiseZurZuordnung(umgekehrt, mitDatum(STORED))).toEqual({ dubletten: true, vorzeichen: true });
    expect(hinweiseZurZuordnung(STORED, mitRichtung(STORED))).toEqual({ dubletten: true, vorzeichen: true });
    expect(hinweiseZurZuordnung(STORED, { ...umgekehrt, amountFormat: "en" })).toEqual({ dubletten: true, vorzeichen: true });
  });

  it("gelten beide auch, wenn zum Vorzeichen eine andere Spalte für den Betrag kommt", () => {
    expect(hinweiseZurZuordnung(STORED, { ...umgekehrt, columns: { ...STORED.columns, amount: 2 } })).toEqual({ dubletten: true, vorzeichen: true });
    const getrennt: BankCsvMapping = { ...STORED, columns: { bookingDate: 0, debit: 2, credit: 3 } };
    const betragMitRichtung: BankCsvMapping = { ...STORED, columns: { bookingDate: 0, amount: 2, direction: 3 } };
    expect(hinweiseZurZuordnung(getrennt, betragMitRichtung)).toEqual({ dubletten: true, vorzeichen: true });
  });

  it("ändert sich nur das Vorzeichen, genügt die Warnung dazu: Sie nennt die Dubletten schon", () => {
    expect(hinweiseZurZuordnung(STORED, umgekehrt)).toEqual({ dubletten: false, vorzeichen: true });
    const richtung = { ...STORED, columns: { ...STORED.columns, direction: 2 } };
    expect(hinweiseZurZuordnung(richtung, { ...richtung, columns: { ...richtung.columns, direction: null } })).toEqual({ dubletten: false, vorzeichen: true });
  });

  it("ändert sich nur der Buchungstag, steht nur der allgemeine Hinweis; ohne Änderung keiner", () => {
    expect(hinweiseZurZuordnung(STORED, mitDatum(STORED))).toEqual({ dubletten: true, vorzeichen: false });
    expect(hinweiseZurZuordnung(STORED, { ...STORED, invertSign: false })).toEqual({ dubletten: false, vorzeichen: false });
  });

  it("vergleicht nur mit einer Zuordnung für dieselbe Kopfzeile", () => {
    expect(hinweiseZurZuordnung(null, umgekehrt)).toBeNull();
    expect(hinweiseZurZuordnung({ ...STORED, header: ["Datum", "Wert"] }, umgekehrt)).toBeNull();
  });
});

describe("Vorzeichen umkehren im Dialog (#521)", () => {
  const umgekehrt: BankCsvMapping = { ...STORED, invertSign: true };

  it("steht nur zur Wahl, solange weder Richtung noch Soll oder Haben zugeordnet sind", () => {
    expect(vorzeichenZaehlt(STORED)).toBe(true);
    for (const key of ["direction", "debit", "credit"] as const) {
      expect(vorzeichenZaehlt({ ...STORED, columns: { ...STORED.columns, [key]: 2 } })).toBe(false);
    }
  });

  it("fällt weg, sobald eine Spalte dazukommt, mit der es sich ausschließt, und kommt nicht unbemerkt zurück", () => {
    for (const key of ["direction", "debit", "credit"] as const) {
      const mitSpalteDazu = mitSpalte(umgekehrt, key, 2);
      expect(mitSpalteDazu).toMatchObject({ columns: { [key]: 2 }, invertSign: false });
      expect(mitSpalte(mitSpalteDazu, key, null).invertSign).toBe(false);
    }
  });

  it("bleibt bei jeder anderen Änderung stehen, auch wenn der Betrag kurz ohne Spalte ist", () => {
    expect(mitSpalte(umgekehrt, "purpose", null)).toEqual({ ...umgekehrt, columns: { ...umgekehrt.columns, purpose: null } });
    expect(mitSpalte(mitSpalte(umgekehrt, "amount", null), "amount", 3)).toEqual(umgekehrt);
  });
});

describe("Ansagen zum Vorzeichen im Dialog (#521)", () => {
  const start = { headerRow: 0, mapping: { ...STORED, invertSign: true }, saved: true };

  it("merkt sich, dass ein gesetzter Haken mit der neuen Spalte entfällt, bis das Vorzeichen wieder zählt", () => {
    const mitRichtung = spalteWaehlen(start, "direction", 2);
    expect(mitRichtung).toMatchObject({ saved: false, umkehrenEntfallen: true, mapping: { invertSign: false, columns: { direction: 2 } } });
    // Weitere Änderungen lassen den Hinweis stehen
    expect(spalteWaehlen(mitRichtung, "purpose", null).umkehrenEntfallen).toBe(true);
    expect(spalteWaehlen(mitRichtung, "direction", null).umkehrenEntfallen).toBe(false);
  });

  it("sagt nichts, wenn kein Haken gesetzt war oder er bleibt", () => {
    expect(spalteWaehlen({ ...start, mapping: STORED }, "direction", 2).umkehrenEntfallen).toBe(false);
    expect(spalteWaehlen(start, "purpose", null)).toMatchObject({ umkehrenEntfallen: false, mapping: { invertSign: true } });
  });

  it("nennt Ausgänge und Eingänge, damit ein umgekehrtes Vorzeichen auch ohne Blick auf die Beträge auffällt", () => {
    expect(richtungenText([-100, 200, -300])).toBe("2 Ausgänge, 1 Eingang");
    expect(richtungenText([100, -200, 300])).toBe("1 Ausgang, 2 Eingänge");
    expect(richtungenText([100])).toBe("0 Ausgänge, 1 Eingang");
  });
});

describe("Hinweise unter „Vorzeichen umkehren“ (#521)", () => {
  const html = (props: { geaendert?: boolean; entfallen?: boolean; offen?: string | null; mapping?: BankCsvMapping }) =>
    renderToStaticMarkup(createElement(VorzeichenFeld, { mapping: STORED, geaendert: false, entfallen: false, offen: null, onInvertSign: () => {}, ...props }));

  it("hält die Live-Region leer bereit, damit der Screenreader einen neuen Hinweis ansagt", () => {
    expect(html({})).toContain('aria-live="polite"></div>');
    expect(html({})).toContain("Vorzeichen umkehren");
  });

  it("zeigt den Haken so, wie er in der Zuordnung steht", () => {
    expect(html({})).not.toMatch(/<input[^>]* checked/);
    expect(html({ mapping: { ...STORED, invertSign: true } })).toMatch(/<input[^>]* checked/);
  });

  it("warnt im Warnton, ohne den früheren Import falsch zu nennen, und führt zur Doku", () => {
    const warnung = html({ geaendert: true });
    expect(warnung).toMatch(/aria-live="polite"><div class="banner">/);
    expect(warnung).toContain("Schon importierte Umsätze ändert Haben nicht");
    expect(warnung).toContain("stell die Einstellung wieder zurück");
    expect(warnung).toContain('href="https://haben.app/bank-spaltenzuordnung.html#mit-falschem-vorzeichen-importiert"');
  });

  it("sagt mit Richtung, dass der Haken entfällt, und zeigt ihn nicht mehr", () => {
    const mitRichtung = html({ entfallen: true, mapping: { ...STORED, columns: { ...STORED.columns, direction: 2 } } });
    expect(mitRichtung).not.toContain("checkbox");
    // Auch nach dem Kontowechsel richtig: Dort bringt der Vorschlag die Spalte mit, nicht die Person
    expect(mitRichtung).toContain("„Vorzeichen umkehren“ entfällt: Eine zugeordnete Spalte sagt schon, was ein Ausgang ist.");
  });
});

describe("Spalte „Soll/Haben-Kennzeichen“ im Dialog (#521)", () => {
  const html = (offen: string | null, geaendert = false) =>
    renderToStaticMarkup(createElement(VorzeichenFeld, { mapping: STORED, geaendert, entfallen: false, offen, onInvertSign: () => {} }));

  it("warnt mit dem Namen der Spalte, solange sie nicht zugeordnet ist, und führt zur Doku", () => {
    const warnung = html("Soll-/Haben-Kennzeichen");
    expect(warnung).toMatch(/aria-live="polite"><div class="banner">/);
    expect(warnung).toContain("wähle „Soll-/Haben-Kennzeichen“ als Richtung");
    expect(warnung).toContain("DATEV-Buchungsstapel");
    expect(warnung).toContain('href="https://haben.app/bank-spaltenzuordnung.html#richtung-und-vorzeichen"');
    expect(html(null)).not.toContain("DATEV");
  });

  it("nennt zuerst, was zu prüfen ist, und erklärt S", () => {
    expect(html("Soll/Haben-Kennzeichen")).toMatch(/>Prüfe die Vorschau: Ohne Richtung können Ausgänge als Eingänge ankommen\./);
    expect(html("Soll/Haben-Kennzeichen")).toContain("„S“ (Soll) steht dort üblicherweise für einen Ausgang.");
  });

  it("hat eine id für das Feld „Richtung“, ohne den Link", () => {
    expect(html("Soll/Haben-Kennzeichen")).toMatch(/<span id="csv-zuordnung-kennzeichen">Prüfe [^<]*Kontoauszug\.<\/span>/);
  });

  it("rät beim Buchungsstapel zum Kontoauszug und sagt, warum", () => {
    expect(html("Soll/Haben-Kennzeichen")).toContain("In einem DATEV-Buchungsstapel kann „S“ auch ein Eingang sein: Importiere dann lieber den Kontoauszug.");
  });

  it("steht neben der Warnung zum Vorzeichen, etwa wenn man die gespeicherte Richtung wegnimmt", () => {
    const beide = html("Soll/Haben-Kennzeichen", true);
    expect(beide).toContain("wähle „Soll/Haben-Kennzeichen“ als Richtung");
    expect(beide).toContain("Richtung oder Vorzeichen sind anders als beim letzten Import in dieses Konto.");
  });
});

describe("Hinweis zu Dubletten (#521)", () => {
  const html = (vorzeichen: boolean) => renderToStaticMarkup(createElement(DublettenHinweis, { vorzeichen }));

  it("sagt neben der Warnung zum Vorzeichen, dass er etwas anderes meint", () => {
    expect(html(true)).toContain("Außer Richtung oder Vorzeichen ist noch etwas geändert");
    expect(html(true)).toContain("auch wenn du das Vorzeichen zurückstellst");
    expect(html(false)).toContain("Geändert gegenüber der gespeicherten Zuordnung");
    for (const vorzeichen of [true, false]) expect(html(vorzeichen)).toContain("erkennt Haben dann nicht mehr als Dubletten");
  });
});

describe("kontoNachladen", () => {
  it("wählt das Konto nach, sobald die verzögert geladene Kontenliste es enthält", () => {
    const anfang = kontoNachladen("", "konto-1", [], false);
    expect(anfang).toBe("");
    expect(kontoNachladen(anfang, "konto-1", [{ id: "konto-1" }], false)).toBe("konto-1");
  });

  it("überschreibt keine manuell gewählte Kontenauswahl, wenn die Liste eintrifft", () => {
    expect(kontoNachladen("konto-2", "konto-1", [{ id: "konto-1" }, { id: "konto-2" }], true)).toBe("konto-2");
  });

  it("wartet weiter, wenn das gewählte Konto noch nicht in der Liste ist", () => {
    expect(kontoNachladen("", "konto-1", [{ id: "konto-2" }], false)).toBe("");
  });
});
