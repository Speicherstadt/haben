import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DocumentStatus } from "./DocumentStatus.tsx";

const html = (props: Partial<Parameters<typeof DocumentStatus>[0]>) =>
  renderToStaticMarkup(createElement(DocumentStatus, { status: "neu", extractionStatus: "fertig", ...props }));

describe("DocumentStatus bei Vorlagegrundlagen (#3298)", () => {
  it("nennt „In Vorlage übernommen“ statt „Zu prüfen“", () => {
    const markup = html({ inVorlage: true });
    expect(markup).toContain("In Vorlage übernommen");
    expect(markup).toContain("über Dauerbeleg");
    expect(markup).not.toContain("Zu prüfen");
  });

  it("nennt „Abgelegt“ und lässt abgelegt vor in Vorlage gelten", () => {
    const markup = html({ abgelegtAm: "2026-12-16T10:00:00.000Z", inVorlage: true });
    expect(markup).toContain("Abgelegt");
    expect(markup).toContain("kein Buchungsbeleg");
    expect(markup).not.toContain("In Vorlage übernommen");
  });

  it("lässt Gebuchtes und den übrigen Alltag unberührt", () => {
    const gebucht = html({ status: "gebucht", inVorlage: true });
    expect(gebucht).toContain("Gebucht");
    expect(gebucht).not.toContain("In Vorlage übernommen");
    expect(html({})).toContain("Zu prüfen");
  });
});
