import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { FilingState } from "../../lib/elster.ts";
import { TaxReturnCard } from "./TaxReturnCard.tsx";

const OPEN: FilingState = { done: false, text: "Offen" };

const html = (state: FilingState | null, warnings: number, hints: number) => {
  const content: ReactNode = warnings + hints > 0 ? "Steuernummer fehlt" : null;
  return renderToStaticMarkup(
    createElement(TaxReturnCard, {
      id: "ust",
      name: "Umsatzsteuererklärung",
      title: "Umsatzsteuer",
      state,
      issues: { warnings, hints, content },
      result: { label: "Abschlusszahlung", value: "268,17 €" },
      submission: "Abgabe",
      figures: "Rechnung",
    }),
  );
};
/** Der sichtbare Status im Kopf: Text ohne Markup; als Knopf, wenn es etwas zu zeigen gibt */
const status = (markup: string) => {
  const head = markup
    .slice(markup.indexOf("</h2>"), markup.indexOf('<p class="tax-return-result"'))
    .replace(/<span class="visually-hidden">.*?<\/span>/g, "");
  const button = /<button.*?<\/button>/.exec(head)?.[0];
  return {
    button: button !== undefined,
    text: (button ?? head)
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  };
};

describe("TaxReturnCard", () => {
  it("nennt im Namen des Status die Erklärung, denn mehrere Karten haben „1 Warnung“", () => {
    expect(html(OPEN, 1, 0)).toContain('<span class="visually-hidden">(Offene Punkte: Umsatzsteuererklärung)</span>');
  });

  it("nennt statt „Offen“ die Zahl der Warnungen, die Punkte stehen im Popover daneben", () => {
    const markup = html(OPEN, 2, 1);
    expect(status(markup)).toEqual({ button: true, text: "2 Warnungen" });
    expect(markup).toContain("status-warn status-notice");
    expect(markup).toContain('role="dialog" aria-label="Offene Punkte: Umsatzsteuererklärung"');
    expect(markup).toContain("Steuernummer fehlt");
    expect(status(html(OPEN, 1, 0)).text).toBe("1 Warnung");
  });

  it("zählt Hinweise nur, wenn nichts sperrt, und bleibt dann ruhig", () => {
    const markup = html(OPEN, 0, 1);
    expect(status(markup)).toEqual({ button: true, text: "1 Hinweis" });
    expect(markup).not.toContain("status-notice");
  });

  it("ist ohne offene Punkte kein Knopf", () => {
    expect(html(OPEN, 0, 0)).not.toContain("<button");
    expect(html(OPEN, 0, 0)).toContain("Offen");
  });

  it("nennt nach der Abgabe den Tag, auch wenn noch Hinweise da sind", () => {
    const done: FilingState = { done: true, text: "Abgegeben", detail: "am 12.06.2026" };
    expect(html(done, 0, 0)).toContain("status-ok");
    const markup = html(done, 0, 2);
    expect(status(markup)).toEqual({ button: false, text: "Abgegeben am 12.06.2026" });
    // Was dann noch auffällt, etwa ein anderer Betrag im Protokoll, steht sichtbar darunter
    expect(markup.slice(markup.indexOf("tax-return-result"))).toMatch(/<button.*2 Hinweise/);
  });

  it("nennt das Ergebnis mit seinem Namen", () => {
    expect(html(OPEN, 0, 0)).toContain('<span>Abschlusszahlung:</span> <span class="amount">268,17 €</span>');
  });

  // Die Einkommensteuer gibt man in Mein ELSTER ab, ihren Stand kennt Haben nicht (#2739)
  it("behauptet ohne bekannten Stand kein „Offen“", () => {
    expect(status(html(null, 1, 1)).text).toBe("1 Warnung");
    expect(status(html(null, 0, 1)).text).toBe("1 Hinweis");
  });
});
