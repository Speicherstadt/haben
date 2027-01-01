import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { ExtractionError } from "./extraction-schema.ts";
import { afterFailure, isTransient, nextAttempt } from "./extraction-retry.ts";

/*
 * Wiederholung der KI-Auslesung nach einem vorübergehenden Fehler (#3627): welche Fehler zählen, wann der nächste
 * Versuch kommt und was am Beleg steht. Das Einreihen über die Warteschlange prüft extraction-queue.test.ts.
 */

const JETZT = new Date("2026-12-21T13:30:00Z");
const RETRY = { minutes: 5, attempts: 3 };

describe("isTransient", () => {
  it.each(["http-429", "http-500", "http-502", "http-503", "zeitueberschreitung", "nicht-erreichbar", "pdf-ausgelastet", "schema-verfehlt"])(
    "%s ist vorübergehend",
    (reason) => {
      expect(isTransient(new ExtractionError("Meldung", reason))).toBe(true);
    },
  );

  // Schlüssel, Modell, unlesbares PDF, Grenze je Anfrage: Ein zweiter Versuch ändert nichts
  it.each([
    "http-401",
    "http-403",
    "http-404",
    "http-400",
    "http-413",
    "umleitung",
    "grenze",
    "schema",
    "unvollstaendig",
    "abgelehnt",
    "pdf-zeitueberschreitung",
    "kein-text",
    "auslesung",
  ])("%s ist dauerhaft", (reason) => {
    expect(isTransient(new ExtractionError("Meldung", reason))).toBe(false);
  });

  it("Anthropic: ausgelastet, keine Verbindung und Serverfehler sind vorübergehend, ein falscher Schlüssel nicht", () => {
    const headers = new Headers();
    expect(isTransient(new Anthropic.RateLimitError(429, {}, "Rate limit", headers))).toBe(true);
    expect(isTransient(new Anthropic.InternalServerError(529, {}, "Overloaded", headers))).toBe(true);
    expect(isTransient(new Anthropic.APIConnectionError({ message: "Verbindung" }))).toBe(true);
    expect(isTransient(new Anthropic.APIConnectionTimeoutError())).toBe(true);
    expect(isTransient(new Anthropic.AuthenticationError(401, {}, "Schlüssel", headers))).toBe(false);
    expect(isTransient(new Anthropic.BadRequestError(400, {}, "Anfrage", headers))).toBe(false);
  });

  it("andere Fehler (etwa der Datenbank) sind dauerhaft", () => {
    expect(isTransient(new Error("Verbindung zur Datenbank verloren"))).toBe(false);
  });
});

describe("afterFailure", () => {
  it("erster Fehlschlag: Versuch 1, der nächste nach der Wartezeit", () => {
    expect(afterFailure(null, RETRY, true, JETZT)).toEqual({ attempt: 1, retryAt: new Date("2026-12-21T13:35:00Z") });
  });

  it("zählt weiter und hört nach der Höchstzahl auf, den ersten Versuch mitgezählt", () => {
    expect(afterFailure(1, RETRY, true, JETZT)).toEqual({ attempt: 2, retryAt: new Date("2026-12-21T13:35:00Z") });
    expect(afterFailure(2, RETRY, true, JETZT)).toEqual({ attempt: 3, retryAt: null });
  });

  it("ein dauerhafter Fehler wird nicht wiederholt", () => {
    expect(afterFailure(null, RETRY, false, JETZT)).toEqual({ attempt: 1, retryAt: null });
  });

  it("ohne Einstellung wie bisher: keine Wiederholung", () => {
    expect(afterFailure(null, null, true, JETZT)).toEqual({ attempt: 1, retryAt: null });
  });
});

describe("nextAttempt", () => {
  const doc = { extractionStatus: "fehler" as const, extractionAttempt: 1, extractionRetryAt: new Date("2026-12-21T13:35:00Z") };

  it("nennt den nächsten Versuch mit Nummer, Höchstzahl und Zeitpunkt", () => {
    expect(nextAttempt(doc, RETRY)).toEqual({ attempt: 2, of: 3, at: new Date("2026-12-21T13:35:00Z") });
  });

  it("nichts, wenn keiner aussteht, der Beleg nicht mehr fehlgeschlagen ist oder die Einstellung fehlt", () => {
    expect(nextAttempt({ ...doc, extractionRetryAt: null }, RETRY)).toBeNull();
    expect(nextAttempt({ ...doc, extractionStatus: "wartet" }, RETRY)).toBeNull();
    expect(nextAttempt(doc, null)).toBeNull();
  });

  it("nichts, wenn die Höchstzahl inzwischen erreicht ist, etwa weil sie gesenkt wurde", () => {
    expect(nextAttempt({ ...doc, extractionAttempt: 3 }, RETRY)).toBeNull();
    expect(nextAttempt({ ...doc, extractionAttempt: 2 }, { minutes: 5, attempts: 2 })).toBeNull();
  });
});
