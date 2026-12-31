import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

/* Tabelle der Seite „Entwürfe freigeben“ (#2638) */

vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: { children: string }) => createElement("a", null, children) }));

const { FreigabeTabelle } = await import("./FreigabeTeile.tsx");

type Props = Parameters<typeof FreigabeTabelle>[0];
type Entwurf = Props["entwuerfe"][number];

const mit: Entwurf = {
  id: "mit",
  kunde: "Muster GmbH",
  kennung: "abo-1",
  net: 10_000,
  tax: 1_900,
  gross: 11_900,
  zahlungsart: "ueberweisung",
  taxTreatment: "regulaer",
};
const ohne: Entwurf = { ...mit, id: "ohne", kennung: "abo-2", tax: 0, gross: 10_000, taxTreatment: "kleinunternehmer" };

function tabelle(entwuerfe: Entwurf[], gewaehlt = entwuerfe) {
  const props: Props = { entwuerfe, gewaehlt: new Set(gewaehlt.map((e) => e.id)), onAlle: () => {}, onUmschalten: () => {} };
  return renderToStaticMarkup(createElement(FreigabeTabelle, props))
    .replace(/<[^>]+>/g, " ")
    .replace(/[\s\u00a0]+/g, " ")
    .trim();
}

it("zeigt nur den Gesamtbetrag, wenn kein Entwurf Umsatzsteuer ausweist (#4498)", () => {
  expect(tabelle([ohne])).toBe("Kunde Zahlungsart Gesamtbetrag Muster GmbH abo-2 Überweisung 100,00 €");
});

it("behält Netto, Steuer und Brutto bei einem gemischten Lauf, auch wenn nur Entwürfe ohne Umsatzsteuer gewählt sind (#4498)", () => {
  const spalten = "Kunde Zahlungsart Netto Steuer Brutto";
  expect(tabelle([ohne, mit])).toBe(
    `${spalten} Muster GmbH abo-2 Überweisung 100,00 € 0,00 € 100,00 € Muster GmbH abo-1 Überweisung 100,00 € 19,00 € 119,00 €`,
  );
  expect(tabelle([ohne, mit], [ohne])).toContain(spalten);
});

it("behält die Spalten beim Nullsteuersatz: Er ist ausgewiesen (#4498)", () => {
  expect(tabelle([{ ...ohne, taxTreatment: "regulaer" }])).toContain("Netto Steuer Brutto Muster GmbH abo-2 Überweisung 100,00 € 0,00 € 100,00 €");
});
