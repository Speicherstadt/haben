import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAIL_TEMPLATES,
  invoiceTemplateKind,
  mailTemplateChoices,
  mailTemplateFallback,
  namedMailTemplateProblem,
  resolveMailTemplate,
} from "./mail-templates.ts";

describe("resolveMailTemplate", () => {
  it("eigene Vorlage der Art, sonst die allgemeine derselben Sprache, sonst der Standardtext; Betreff und Text einzeln", () => {
    const templates = {
      "rechnung:de": { subject: "R {nummer}", body: "Allgemein" },
      "schluss:de": { subject: "S {nummer}", body: "" },
      "rechnung:en": { subject: "", body: "General" },
    };
    expect(resolveMailTemplate(templates, "schluss", "de")).toEqual({ subject: "S {nummer}", body: "Allgemein" });
    expect(resolveMailTemplate(templates, "storno", "de")).toEqual({ subject: "R {nummer}", body: "Allgemein" });
    // Die deutsche Vorlage gilt nicht für Englisch
    expect(resolveMailTemplate(templates, "storno", "en")).toEqual({ subject: DEFAULT_MAIL_TEMPLATES.rechnung.en!.subject, body: "General" });
    expect(resolveMailTemplate({}, "angebot", "en")).toEqual(DEFAULT_MAIL_TEMPLATES.angebot.en);
    // Nur Leerzeichen zählt als leer
    expect(resolveMailTemplate({ "angebot:de": { subject: "  ", body: "" } }, "angebot", "de")).toEqual(DEFAULT_MAIL_TEMPLATES.angebot.de);
  });

  it("Mahnungen nur auf Deutsch: Stufe, dann allgemeine Mahnung", () => {
    const templates = { "mahnung:de": { subject: "{stufe}", body: "Text" } };
    expect(resolveMailTemplate(templates, "mahnung-2", "en")).toEqual({ subject: "{stufe}", body: "Text" });
    expect(resolveMailTemplate(null, "mahnung-1", "de")).toEqual(DEFAULT_MAIL_TEMPLATES.mahnung.de);
  });

  it("Hinweis zum Rückfall und Art einer Rechnung", () => {
    expect(mailTemplateFallback({ "rechnung:en": { subject: "Inv", body: "" } }, "abschlag", "en", "subject")).toEqual({
      text: "Inv",
      source: { kind: "rechnung" },
    });
    expect(mailTemplateFallback({ "rechnung:en": { subject: "Inv", body: "" } }, "abschlag", "en", "body").source).toBe("standard");
    expect(mailTemplateFallback({}, "rechnung", "de", "subject")).toEqual({ text: DEFAULT_MAIL_TEMPLATES.rechnung.de!.subject, source: "standard" });
    expect(invoiceTemplateKind({ kind: "rechnung", variant: null })).toBe("rechnung");
    expect(invoiceTemplateKind({ kind: "rechnung", variant: "schluss" })).toBe("schluss");
    expect(invoiceTemplateKind({ kind: "korrektur", variant: null })).toBe("korrektur");
  });
});

describe("mailTemplateChoices (#2501)", () => {
  const templates = { "rechnung:de": { subject: "Rechnung {nummer}", body: "Guten Tag, anbei Rechnung {nummer}." } };
  const named = [
    { id: "w", name: "Wartung", kind: "rechnung" as const, language: "de" as const, subject: "", body: "Die Wartung umfasst {nummer}." },
    { id: "a", name: "Abnahme", kind: "abschlag" as const, language: "de" as const, subject: "Abschlag {nummer}", body: "Bitte zur Abnahme." },
    { id: "e", name: "Maintenance", kind: "rechnung" as const, language: "en" as const, subject: "Invoice", body: "Maintenance" },
    { id: "q", name: "Angebot Webdesign", kind: "angebot" as const, language: "de" as const, subject: "Angebot", body: "Webdesign" },
  ];

  it("zuerst die Vorgabe, dann die benannten der Art und ihrer allgemeinen Vorlage in der Sprache, nach Name", () => {
    expect(mailTemplateChoices(templates, named, "abschlag", "de")).toEqual([
      { id: null, name: "Standard", ...resolveMailTemplate(templates, "abschlag", "de") },
      { id: "a", name: "Abnahme", subject: "Abschlag {nummer}", body: "Bitte zur Abnahme." },
      // leerer Betreff: der der Vorgabe
      { id: "w", name: "Wartung", subject: "Rechnung {nummer}", body: "Die Wartung umfasst {nummer}." },
    ]);
  });

  it("eine Vorlage der spezielleren Art gilt nicht für die allgemeine, eine andere Sprache oder Gruppe nicht", () => {
    expect(mailTemplateChoices(templates, named, "rechnung", "de").map((c) => c.id)).toEqual([null, "w"]);
    expect(mailTemplateChoices(templates, named, "rechnung", "en").map((c) => c.id)).toEqual([null, "e"]);
    expect(mailTemplateChoices(templates, named, "angebot", "de").map((c) => c.id)).toEqual([null, "q"]);
  });

  it("ohne benannte Vorlagen nur die Vorgabe", () => {
    expect(mailTemplateChoices(templates, undefined, "storno", "de")).toEqual([
      { id: null, name: "Standard", ...resolveMailTemplate(templates, "storno", "de") },
    ]);
  });

  it("Mahnungen gibt es nur auf Deutsch, auch für benannte Vorlagen", () => {
    const mahnung = [{ id: "m", name: "Freundlich", kind: "mahnung" as const, language: "de" as const, subject: "", body: "Kurz erinnert" }];
    expect(mailTemplateChoices({}, mahnung, "mahnung-1", "en").map((c) => c.id)).toEqual([null, "m"]);
  });
});

describe("namedMailTemplateProblem (#2501)", () => {
  const t = (id: string, name: string, kind: "rechnung" | "abschlag" | "angebot" = "rechnung", language: "de" | "en" = "de") => ({
    id,
    name,
    kind,
    language,
    subject: "",
    body: "",
  });
  it("verlangt einen Namen, nicht „Standard“, und je Gruppe und Sprache jeden Namen einmal", () => {
    expect(namedMailTemplateProblem(t("a", " "), [])).toBe("Name fehlt.");
    expect(namedMailTemplateProblem(t("a", "standard"), [])).toMatch(/Standard/);
    expect(namedMailTemplateProblem(t("a", "Wartung", "abschlag"), [t("b", "wartung")])).toMatch(/schon/);
    expect(namedMailTemplateProblem(t("a", "Wartung", "angebot"), [t("b", "Wartung")])).toBeNull();
    expect(namedMailTemplateProblem(t("a", "Wartung", "rechnung", "en"), [t("b", "Wartung")])).toBeNull();
    expect(namedMailTemplateProblem(t("a", "Wartung"), [t("a", "Wartung")])).toBeNull();
  });
});
