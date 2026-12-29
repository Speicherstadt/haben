import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ErledigteFristen, OffeneFristen } from "./-fristen-tabelle.tsx";

type Frist = Parameters<typeof OffeneFristen>[0]["fristen"][number];

const HEUTE = "2026-12-17";
const frist = (titel: string, felder: Partial<Frist> = {}): Frist => ({
  id: titel,
  art: "erklaerung",
  datum: "2027-08-02",
  titel,
  detail: "Abgabefrist ohne Steuerberater",
  status: "offen",
  link: "/jahreserklaerung/2026",
  ...felder,
});
const ustva = (zeitraum: string, felder: Partial<Frist> = {}) =>
  frist(`Umsatzsteuer-Voranmeldung ${zeitraum}`, { art: "ustva", detail: "Abgabe und Zahlung der Zahllast", ...felder });
const offene = (...fristen: Frist[]) => renderToStaticMarkup(createElement(OffeneFristen, { fristen, today: HEUTE }));
const zeilen = (html: string) => html.split('class="fristen-zeile"').length - 1;

describe("Tabelle der Fristen (#3383)", () => {
  it("bis sechs Zeilen je Abschnitt stehen alle da, ab sieben die ersten fünf und „n weitere“", () => {
    const viele = (n: number) => Array.from({ length: n }, (_, i) => frist(`Frist ${i}`));
    expect(zeilen(offene(...viele(6)))).toBe(6);
    expect(offene(...viele(6))).not.toContain("weitere");
    expect(zeilen(offene(...viele(7)))).toBe(5);
    expect(offene(...viele(7))).toContain(">2 weitere<");
  });

  it("überfällige Termine stehen einzeln, auch drei gleiche", () => {
    const html = offene(
      ...["August", "September", "Oktober"].map((m) => ustva(`${m} 2026`, { datum: `2026-${m === "August" ? "09" : m === "September" ? "10" : "11"}-10` })),
    );
    expect(zeilen(html)).toBe(3);
    expect(html).not.toContain("UStVA August bis Oktober 2026");
  });

  it("überfällige Termine stehen alle ohne Klick da, auch mehr als sechs (wie vor #3383)", () => {
    // Sieben Monate keine Voranmeldung abgegeben: Mai bis November 2026, je am 10. des Folgemonats fällig
    const monate = ["Mai", "Juni", "Juli", "August", "September", "Oktober", "November"];
    const html = offene(...monate.map((m, i) => ustva(`${m} 2026`, { datum: `2026-${String(i + 6).padStart(2, "0")}-10` })));
    expect(zeilen(html)).toBe(7);
    expect(html).not.toContain("weitere");
  });

  it("die nächsten 30 Tage stehen alle ohne Klick da, auch mehr als sechs (wie vor #3383)", () => {
    const bald = Array.from({ length: 7 }, (_, i) => frist(`Frist ${i}`, { datum: `2027-01-0${i + 1}` }));
    expect(zeilen(offene(...bald))).toBe(7);
  });

  it("zwei Aktionen stehen mit Leerzeichen dazwischen, sonst läse der Screenreader sie als ein Wort", () => {
    expect(offene(ustva("Januar 2027", { datum: "2027-02-10" }))).toMatch(/Abgabe<\/span> <span[^>]*>Zahlung/);
  });

  it("eine Serie steht zugeklappt in einer Zeile, ihre Termine fehlen bis zum Klick", () => {
    const html = offene(ustva("Januar 2027"), ustva("Februar 2027"), ustva("März 2027"));
    expect(zeilen(html)).toBe(1);
    expect(html).toContain("UStVA Januar bis März 2027");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("<a ");
  });

  it("Klartext und Detail stehen hinter dem Fragezeichen, außer bei der Voranmeldung; die Sondervorauszahlung hat sie", () => {
    expect(offene(frist("Anlage EÜR 2026"))).toContain("Steuererklärung für das ganze Jahr: Abgabefrist ohne Steuerberater");
    expect(offene(ustva("Januar 2027"))).not.toContain("Erklärung zu");
    const sonder = offene(frist("Sondervorauszahlung 2027 (Dauerfristverlängerung)", { art: "ustva", detail: "ein Elftel der Vorauszahlungen des Vorjahres" }));
    expect(sonder).toContain("Umsatzsteuer melden und zahlen: ein Elftel der Vorauszahlungen des Vorjahres");
  });

  it("die Voranmeldung eines Kleinunternehmers nennt hinter dem Fragezeichen, warum sie nötig ist (§ 18 Abs. 4a UStG)", () => {
    const grund = "nötig, weil du in diesem Zeitraum selbst Umsatzsteuer schuldest";
    const html = offene(ustva("3. Quartal 2026", { detail: `Abgabe und Zahlung der Zahllast; ${grund}`, grund }));
    expect(html).toContain("Erklärung zu UStVA 3. Quartal 2026");
    expect(html).toContain("Umsatzsteuer melden und zahlen: nötig, weil du in diesem Zeitraum selbst Umsatzsteuer schuldest");
  });

  it("Erledigtes nennt keine Aktion mehr, sonst läse sich „Zahlung“ wie bezahlt", () => {
    expect(offene(ustva("Januar 2027"))).toContain(">Zahlung<");
    const html = renderToStaticMarkup(createElement(ErledigteFristen, { fristen: [ustva("Oktober 2026", { status: "erledigt" })], today: HEUTE }));
    expect(html).toContain("UStVA Oktober 2026");
    expect(html).not.toContain(">Zahlung<");
  });
});
