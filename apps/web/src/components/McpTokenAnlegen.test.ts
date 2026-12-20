import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";

vi.mock("../server/db/index.ts", async () => ({ db: {}, schema: await import("../server/db/schema.ts") }));

import { TOKEN_SCOPES, type TokenScope } from "../server/modules/mcp/index.ts";
import {
  alleAbgebildetenScopes,
  bereichStufe,
  erweiterteKurzstatus,
  kurzLabelFuerScope,
  rechteZaehlerText,
  REST_BEREICHE,
  scopesFuerVorlage,
  setzeBereichStufe,
  setzeScope,
  TOKEN_VORLAGEN,
} from "./mcp-token-rechte.ts";
import { TokenAnlegen } from "./McpTokenAnlegen.tsx";

describe("McpTokenAnlegen: Rechte-Ordnung und Vorlagen (#3585)", () => {
  test("jeder Scope aus TOKEN_SCOPES ist genau einmal in der Oberfläche abgebildet", () => {
    const abgebildet = alleAbgebildetenScopes();
    const eindeutig = new Set(abgebildet);

    const fehlend = TOKEN_SCOPES.filter((scope) => !eindeutig.has(scope));
    const doppelt = abgebildet.filter((scope, index) => abgebildet.indexOf(scope) !== index);
    const unbekannt = abgebildet.filter((scope) => !TOKEN_SCOPES.includes(scope));

    expect(fehlend).toEqual([]);
    expect(doppelt).toEqual([]);
    expect(unbekannt).toEqual([]);
    expect(abgebildet).toHaveLength(TOKEN_SCOPES.length);
  });

  test("Vorlagen setzen bekannte Rechte; Benutzerdefiniert ändert die Auswahl nicht", () => {
    for (const vorlage of TOKEN_VORLAGEN) {
      const scopes = scopesFuerVorlage(vorlage.id);
      if (vorlage.id === "benutzerdefiniert") {
        expect(scopes).toBeNull();
        continue;
      }
      expect(scopes).not.toBeNull();
      expect(scopes!.size).toBeGreaterThan(0);
      for (const scope of scopes!) {
        expect(TOKEN_SCOPES).toContain(scope);
      }
    }
    expect([...scopesFuerVorlage("mcp")!]).toEqual(["haben:lesen"]);
    expect([...scopesFuerVorlage("belegarchiv")!]).toEqual(["belege:anlegen"]);
  });

  test("Matrix-Mapping schaltet Stufen je Bereich ohne doppelte Lese-/Schreibrechte", () => {
    const kontakte = REST_BEREICHE.find((bereich) => bereich.id === "kontakte")!;
    const belege = REST_BEREICHE.find((bereich) => bereich.id === "belege")!;

    const leer = new Set<TokenScope>(["haben:lesen"]);
    expect(bereichStufe(leer, kontakte)).toBe("aus");

    const lesen = setzeBereichStufe(leer, kontakte, "kontakte:lesen");
    expect(bereichStufe(lesen, kontakte)).toBe("kontakte:lesen");
    expect([...lesen]).toEqual(["haben:lesen", "kontakte:lesen"]);

    const schreiben = setzeBereichStufe(lesen, kontakte, "kontakte:schreiben");
    expect(bereichStufe(schreiben, kontakte)).toBe("kontakte:schreiben");
    expect(schreiben.has("kontakte:lesen")).toBe(false);
    expect(schreiben.has("kontakte:schreiben")).toBe(true);

    const mitBelegen = setzeBereichStufe(schreiben, belege, "belege:anlegen");
    const ohneKontakte = setzeBereichStufe(mitBelegen, kontakte, "aus");
    expect(bereichStufe(ohneKontakte, kontakte)).toBe("aus");
    expect(bereichStufe(ohneKontakte, belege)).toBe("belege:anlegen");
  });

  test("Kurzstatus im Abschnitt der erweiterten Rechte nennt Anzahl und aktive Rechte", () => {
    expect(erweiterteKurzstatus(new Set())).toBe("Keine gewählt");
    expect(erweiterteKurzstatus(new Set(["haben:lesen", "kontakte:lesen"]))).toBe("Keine gewählt");
    expect(erweiterteKurzstatus(new Set(["rechnungen:festschreiben"]))).toBe("1 aktiv: Festschreiben");
    expect(erweiterteKurzstatus(new Set(["rechnungen:festschreiben", "webhooks:verwalten"]))).toBe("2 aktiv: Festschreiben, Webhooks");
  });

  test("setzeScope, Zählertext und kompakte Anzeige für TokenZeile", () => {
    const mit = setzeScope(new Set(["haben:lesen"]), "webhooks:verwalten", true);
    expect(mit.has("webhooks:verwalten")).toBe(true);
    const ohne = setzeScope(mit, "haben:lesen", false);
    expect(ohne.has("haben:lesen")).toBe(false);

    expect(rechteZaehlerText(0)).toBe("0 Rechte gewählt");
    expect(rechteZaehlerText(1)).toBe("1 Recht gewählt");
    expect(rechteZaehlerText(3)).toBe("3 Rechte gewählt");

    for (const scope of TOKEN_SCOPES) {
      const label = kurzLabelFuerScope(scope);
      expect(label).not.toMatch(/^API:/);
      expect(label).not.toBe(scope);
    }
    expect(kurzLabelFuerScope("unbekannt:scope")).toBe("unbekannt:scope");
  });

  test("rendert ohne natives <select>, mit Vorlage, MCP, REST-Matrix und EinklappAbschnitt", () => {
    const html = renderToStaticMarkup(createElement(TokenAnlegen, { quellen: ["testshop"], busy: false, onCreate: async () => true }));
    expect(html).not.toContain("<select");
    expect(html).toContain("Vorlage");
    expect(html).toContain("KI-Assistent (MCP)");
    expect(html).toContain("REST-API nach Bereich");
    expect(html).toContain("Erweiterte &amp; buchungsrelevante Rechte");
    expect(html).toContain("Keine gewählt");
    expect(html).toContain("1 Recht gewählt");
    expect(html).toContain("Token anlegen");
  });
});
