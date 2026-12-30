import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({ Link: ({ children, to }: { children: ReactNode; to: string }) => createElement("a", { href: to }, children) }));

import { LexofficeVorlagen } from "./LexofficeVorlagen.tsx";

const text = (recurring: Parameters<typeof LexofficeVorlagen>[0]["recurring"]) =>
  renderToStaticMarkup(createElement(LexofficeVorlagen, { recurring })).replace(/<[^>]+>/g, "");

describe("Serienvorlagen aus Lexware Office in der Importkarte (#4518)", () => {
  it("zählt übernommene und schon bekannte zusammen und nennt beendete", () => {
    expect(text({ imported: 2, known: 1, ended: 1 })).toBe(
      "3 Vorlagen für wiederkehrende Rechnungen pausiert übernommen; prüfe und aktiviere sie dort. 1 Vorlage nicht übernommen, weil in Lexware Office beendet.",
    );
    expect(text({ imported: 0, known: 0, ended: 2 })).toBe("2 Vorlagen nicht übernommen, weil in Lexware Office beendet.");
  });

  it("fordert nach einem Abruf ohne neue Vorlagen nicht erneut zum Aktivieren auf", () => {
    expect(text({ imported: 0, known: 1, ended: 0 })).toBe("1 Vorlage für wiederkehrende Rechnungen schon früher übernommen.");
  });

  it("nennt die Lücke der Sicherung aus der Web-Oberfläche", () => {
    expect(text({ imported: 0, known: 0, ended: 0, unavailable: true })).toBe(
      "Die Sicherung enthält keine Serienvorlagen. Hast du welche, lege sie vor der Kündigung als wiederkehrende Rechnungen neu an und beende sie in Lexware Office, sonst kommt die nächste Rechnung nicht oder doppelt.",
    );
  });

  it("bleibt still ohne Vorlagen und bei Läufen von vor dem Feld", () => {
    expect(text({ imported: 0, known: 0, ended: 0 })).toBe("");
    expect(text(undefined)).toBe("");
  });
});
