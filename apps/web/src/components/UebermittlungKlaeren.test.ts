import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { UebermittlungKlaeren } from "./UebermittlungKlaeren.tsx";

vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ invalidate: async () => {} }) }));
vi.mock("../server/functions/elster-klaerung.ts", () => ({ klaereElsterUebermittlung: {} }));

const UNKLAR = { id: "j", titel: "Zusammenfassende Meldung 3. Quartal 2026", am: new Date("2026-11-13T09:12:00Z") };
const html = (props: Parameters<typeof UebermittlungKlaeren>[0]) => renderToStaticMarkup(createElement(UebermittlungKlaeren, props));

// Das Klären selbst: e2e/elster-hintergrund.spec.ts
describe("UebermittlungKlaeren (#2941)", () => {
  it("nennt Zeitpunkt und Empfänger und bietet nur das Klären an", () => {
    const markup = html({ unklar: UNKLAR, beim: "beim Bundeszentralamt für Steuern" });
    expect(markup).toContain('role="alert"');
    expect(markup).toContain("Übermittlung vom 13.11.2026, 10:12 Uhr unklar.");
    expect(markup).toContain("ob sie beim Bundeszentralamt für Steuern angekommen ist");
    expect(markup.match(/<button/g)).toHaveLength(1);
    expect(markup).toContain(">Klären</button>");
  });

  it("zeigt ohne unklare Übermittlung nichts", () => {
    expect(html({ unklar: null })).toBe("");
  });
});
