import { describe, expect, it } from "vitest";
import type { KartenStatus } from "./kontenkarten.ts";
import { hinweisText, ibanKurz, loesungFuer, nachDringlichkeit, sammelHinweis, statusOhneKonto, WAHL_OFFEN } from "./verbindungen.ts";

/* Knopf und Hinweis zum Status eines Kontos (#1951): Bankseite und Seite Verbindungen bieten dasselbe an */

const status = (text: string, teil: Partial<KartenStatus> = {}): KartenStatus => ({ text, tone: "warn", emphasis: "notice", detail: null, ...teil });
const bank = { art: "enablebanking" as const, verbindungId: "eb" };
const fints = { art: "fints" as const, verbindungId: "f" };
const psp = { art: "psp" as const, verbindungId: "p" };
const vivid = { art: "vivid" as const, verbindungId: "v" };

describe("loesungFuer", () => {
  it("ohne Status kein Knopf", () => {
    expect(loesungFuer({ status: null, zugang: psp })).toBeNull();
  });

  it("Konflikt klären, Freigabe über einen neuen Abruf", () => {
    expect(loesungFuer({ status: status("Konflikt"), zugang: psp })).toEqual({ art: "klaeren", label: "Klären" });
    expect(loesungFuer({ status: status("Freigabe nötig"), zugang: fints })).toEqual({ art: "abrufen", label: "Jetzt abrufen" });
  });

  it("nach einem Fehlschlag ruft man neu ab, wenn Haben es selbst wieder versucht, sonst ändert man den Zugang", () => {
    for (const zugang of [bank, fints, vivid]) {
      expect(loesungFuer({ status: status("Fehlgeschlagen"), zugang: { ...zugang, versuchtWieder: true } })?.label).toBe("Jetzt abrufen");
    }
    for (const zugang of [fints, psp, vivid]) expect(loesungFuer({ status: status("Fehlgeschlagen"), zugang })?.label).toBe("Zugang ändern");
  });

  it("Enable Banking meldet man vor und nach dem Ablauf neu an, sonst ändert man den Zugang", () => {
    for (const text of ["Abgelaufen", "Läuft ab"]) expect(loesungFuer({ status: status(text), zugang: bank })?.label).toBe("Neu anmelden");
    for (const zugang of [fints, psp, vivid]) {
      for (const text of ["Abgelaufen", "Läuft ab"]) expect(loesungFuer({ status: status(text), zugang })?.label).toBe("Zugang ändern");
    }
  });

  it("veraltet: mit Verbindung abrufen, ohne eine Datei importieren", () => {
    expect(loesungFuer({ status: status("Veraltet"), zugang: fints })?.art).toBe("abrufen");
    expect(loesungFuer({ status: status("Veraltet"), zugang: null })).toEqual({ art: "datei", label: "Datei importieren" });
  });

  it("fehlender Auszug: Datei importieren, auch mit Verbindung, denn ein Abruf reicht nicht so weit zurück (#4343)", () => {
    for (const zugang of [fints, null]) expect(loesungFuer({ status: status("Auszug fehlt"), zugang })?.label).toBe("Datei importieren");
    expect(loesungFuer({ status: status("Auszug fehlt"), zugang: null, externeQuelle: true })).toBeNull();
    expect(loesungFuer({ status: status("Auszug fehlt"), zugang: null, ohneDatei: true })).toBeNull();
  });

  it("offene Wahl nach der Rückleitung der Bank: Konten wählen (#2168)", () => {
    expect(loesungFuer({ status: status(WAHL_OFFEN), zugang: bank })).toEqual({ art: "waehlen", label: "Konten wählen" });
  });
});

describe("hinweisText", () => {
  const karte = { name: "Mollie", fehler: null, zugang: psp };

  it("nennt den Fehler des Abrufs im Wortlaut", () => {
    expect(hinweisText({ ...karte, status: status("Fehlgeschlagen", { tone: "danger" }), fehler: "Schlüssel abgelehnt" })).toBe(
      "Der letzte Abruf ist fehlgeschlagen: Schlüssel abgelehnt.",
    );
  });

  it("sagt dazu, wenn Haben es selbst wieder versucht; nach einer Kürzung folgt kein Punkt", () => {
    const text = (fehler: string) =>
      hinweisText({ ...karte, zugang: { ...fints, versuchtWieder: true }, status: status("Fehlgeschlagen", { tone: "danger" }), fehler });
    const wieder = "Haben versucht es beim nächsten planmäßigen Abruf wieder.";
    expect(text("HTTP 503: Wartung")).toBe(`Der letzte Abruf ist fehlgeschlagen: HTTP 503: Wartung. ${wieder}`);
    expect(text("HTTP 503: War…")).toBe(`Der letzte Abruf ist fehlgeschlagen: HTTP 503: War… ${wieder}`);
    // Sonst stünde nebeneinander, dass die Person und dass Haben es wieder versucht
    expect(text("Vivid antwortet nicht. Versuche es später noch einmal.")).toBe(`Der letzte Abruf ist fehlgeschlagen: Vivid antwortet nicht. ${wieder}`);
  });

  it("wiederholt „fehlgeschlagen“ nicht, wenn der Fehler schon so beginnt (FinTS und Zahlungsdienstleister schreiben „Abruf fehlgeschlagen: …“)", () => {
    expect(hinweisText({ ...karte, status: status("Fehlgeschlagen", { tone: "danger" }), fehler: "Abruf fehlgeschlagen: Schlüssel abgelehnt" })).toBe(
      "Der letzte Abruf ist fehlgeschlagen: Schlüssel abgelehnt.",
    );
  });

  it("Ablauf: Zustimmung bei Enable Banking, sonst der Zugang", () => {
    expect(hinweisText({ ...karte, zugang: bank, status: status("Läuft ab", { detail: "in 12 Tagen" }) })).toBe(
      "Die Zustimmung bei der Bank läuft in 12 Tagen ab. Danach ruft Haben nichts mehr ab.",
    );
    expect(hinweisText({ ...karte, status: status("Abgelaufen") })).toBe("Der Zugang ist abgelaufen. Bis du ihn erneuerst, ruft Haben nichts mehr ab.");
    expect(hinweisText({ ...karte, zugang: bank, status: status("Abgelaufen") })).toBe(
      "Die Zustimmung bei der Bank ist abgelaufen. Bis du sie erneuerst, ruft Haben nichts mehr ab.",
    );
  });

  it("Konflikt mit Zahl, veraltet je nachdem, ob das Konto verbunden ist", () => {
    expect(hinweisText({ ...karte, status: status("Konflikt", { detail: "3 Umsätze" }) })).toBe(
      "Der Abruf liefert 3 Umsätze anders als beim ersten Mal. Bis du entscheidest, übernimmt Haben davon nichts.",
    );
    expect(hinweisText({ ...karte, zugang: null, status: status("Veraltet", { detail: "13.11." }) })).toBe(
      "Der letzte Stand ist vom 13.11. Importiere eine neuere Datei oder verbinde das Konto.",
    );
  });

  it("fehlender Auszug: sagt, was dem Kontostand fehlt und wer ihn ergänzt (#4343)", () => {
    const text = (teil: object) => hinweisText({ ...karte, ...teil, status: status("Auszug fehlt", { detail: "Stand 14.12." }) });
    const satz = "Nach dem letzten Kontostand der Bank fehlt ein Auszug. Haben rechnet die Umsätze danach erst ein, wenn";
    // Bei einem Konto mit Abruf überspringt der Import Tage, die der Abruf schon kennt
    expect(text({})).toBe(`${satz} du ihn importierst. Nimm nur die fehlenden Tage; überspringt Haben sie, wähle in der Meldung „Trotzdem übernehmen“.`);
    expect(text({ zugang: null })).toBe(`${satz} du ihn importierst.`);
    expect(text({ externeQuelle: true })).toBe(`${satz} die externe Quelle ihn nachliefert.`);
    expect(text({ zugang: null, ohneDatei: true })).toBe(`${satz} ein Abruf ihn nachliefert.`);
  });

  it("offene Wahl: Haben ruft erst nach der Wahl ab", () => {
    expect(hinweisText({ ...karte, zugang: bank, status: status(WAHL_OFFEN) })).toBe(
      "Die Bank hat die Konten freigegeben. Haben ruft ab, sobald du gewählt hast, welche es übernimmt.",
    );
  });
});

describe("nachDringlichkeit und sammelHinweis", () => {
  const karten = [
    { name: "Shop DE", status: null, zugang: psp, fehler: null },
    { name: "PayPal", status: status("Konflikt"), zugang: psp, fehler: null },
    { name: "eBay-Shop", status: status("Läuft ab", { emphasis: "urgent" }), zugang: psp, fehler: null },
    { name: "Mollie", status: status("Fehlgeschlagen", { tone: "danger", emphasis: "urgent" }), zugang: psp, fehler: null },
    { name: "SumUp", status: null, zugang: psp, fehler: null },
  ];

  it("fehlgeschlagen vor dringend vor Hinweis, sonst wie vorher", () => {
    expect(nachDringlichkeit(karten).map((k) => k.name)).toEqual(["Mollie", "eBay-Shop", "PayPal", "Shop DE", "SumUp"]);
  });

  it("zählt die Konten mit Status, das Dringendste zuerst; ohne Status kein Hinweis", () => {
    expect(sammelHinweis(karten)).toBe("3 Konten brauchen dich: Mollie (Fehlgeschlagen), eBay-Shop (Läuft ab) und PayPal (Konflikt).");
    expect(sammelHinweis([karten[1]!])).toBe("Ein Konto braucht dich: PayPal (Konflikt).");
    expect(sammelHinweis([karten[0]!])).toBeNull();
  });
});

describe("ibanKurz", () => {
  it("Land und Prüfziffer, dann die letzten vier Ziffern", () => {
    expect(ibanKurz("DE12 5001 0517 0648 4898 90")).toBe("DE12 …9890");
    expect(ibanKurz(null)).toBeNull();
  });
});

describe("statusOhneKonto", () => {
  it("Zustimmung ohne Konto in Haben: offene Wahl, abgelaufen oder fehlgeschlagen, sonst kein Status", () => {
    expect(statusOhneKonto("wahl")).toEqual(status(WAHL_OFFEN));
    // Auch eine offene Wahl nach Ablauf (#2168): nicht „Aktiv“, sondern mit dem Knopf „Neu anmelden“
    expect(statusOhneKonto("abgelaufen")).toEqual(status("Abgelaufen", { emphasis: "urgent" }));
    expect(loesungFuer({ status: statusOhneKonto("abgelaufen"), zugang: bank })?.label).toBe("Neu anmelden");
    expect(statusOhneKonto("fehler")).toEqual(status("Fehlgeschlagen", { tone: "danger", emphasis: "urgent" }));
    expect(statusOhneKonto("aktiv")).toBeNull();
  });
});
