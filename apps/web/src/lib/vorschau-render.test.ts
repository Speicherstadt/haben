import { describe, expect, it } from "vitest";
import { afterRender, errorApplies, nextStep, previewFailure, rememberSheet, renderDelay, rendersOnDemand } from "./vorschau-render.ts";

describe("Takt der echten Vorschau", () => {
  it("wartet mindestens eine halbe Sekunde", () => {
    expect(renderDelay(0)).toBe(500);
    expect(renderDelay(20)).toBe(500);
    expect(renderDelay(250)).toBe(500);
  });

  it("wartet bei langsamen Rechnern das Doppelte der letzten Renderzeit", () => {
    expect(renderDelay(600)).toBe(1200);
  });

  it("rendert erst über zwei Sekunden nur noch auf Knopfdruck", () => {
    expect(rendersOnDemand(2000)).toBe(false);
    expect(rendersOnDemand(2001)).toBe(true);
  });
});

describe("Hinweis auf einen veralteten Stand nach dem Rendern", () => {
  it("bleibt, wenn sich das Formular während eines langsamen Laufs geändert hat", () => {
    expect(afterRender("alt", "neu", 2500)).toBe("knopf");
  });

  it("verschwindet, wenn das Blatt zum Formular passt", () => {
    expect(afterRender("neu", "neu", 2500)).toBe("fertig");
  });

  it("setzt nach einem schnellen Lauf gleich neu, wenn das Formular weiter ist", () => {
    expect(afterRender("alt", "neu", 300)).toBe("neu");
  });
});

describe("Meldung, wenn das Blatt nicht gesetzt werden kann (#1147)", () => {
  it("nennt bei einem Netzfehler des Browsers einen deutschen Satz statt seines Textes", () => {
    // Chromium, Firefox, Safari
    for (const text of ["Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed"]) {
      expect(previewFailure(new TypeError(text))).toBe("Die Vorschau ließ sich nicht erzeugen. Haben ist gerade nicht erreichbar.");
    }
  });

  it("nennt bei einer Fehlerseite des Reverse Proxys (Haben startet neu) denselben Satz statt ihres Inhalts", () => {
    // TanStack Start wirft den Text einer Antwort ohne eigenes Format: nginx schickt HTML, Caddy (deploy/Caddyfile) einen
    // leeren 502 ohne Content-Type („Invariant failed“), Traefik den Statustext
    for (const text of [
      "<html>\r\n<head><title>502 Bad Gateway</title></head>\r\n<body>\r\n<center><h1>502 Bad Gateway</h1></center>\r\n</body>\r\n</html>",
      "Invariant failed",
      "Invariant failed: expected content-type header to be set",
      "Bad Gateway",
      "Service Unavailable",
      "Gateway Timeout",
    ]) {
      expect(previewFailure(new Error(text))).toBe("Die Vorschau ließ sich nicht erzeugen. Haben ist gerade nicht erreichbar.");
    }
  });

  it("erkennt auch Traefik, solange Haben startet und noch nicht gesund ist", () => {
    // Die Provider für Docker und Kubernetes lassen einen Container ohne Healthy oder einen Dienst ohne Endpunkte weg
    // (traefik v3.6, pkg/provider/docker/config.go, pkg/provider/kubernetes/ingress/kubernetes.go): Dann antwortet Go mit
    // http.NotFound, mit allowEmptyServices der Load Balancer (wrr.go) mit 503. http.Error hängt einen Zeilenumbruch an.
    for (const text of ["404 page not found\n", "no available server\n"]) {
      expect(previewFailure(new Error(text))).toBe("Die Vorschau ließ sich nicht erzeugen. Haben ist gerade nicht erreichbar.");
    }
  });

  it("hängt eine Meldung des Servers an den eigenen Satz", () => {
    expect(previewFailure(new Error("Das Layout „Eigenes“ braucht das Feld kunde.name."))).toBe(
      "Die Vorschau ließ sich nicht erzeugen. Das Layout „Eigenes“ braucht das Feld kunde.name.",
    );
    expect(previewFailure(new Error("Interner Fehler. Details stehen im Server-Log."))).toBe(
      "Die Vorschau ließ sich nicht erzeugen. Interner Fehler. Details stehen im Server-Log.",
    );
  });

  it("doppelt den Satz nicht, wenn der Server ihn schon nennt (renderPreview)", () => {
    expect(previewFailure(new Error("Die Vorschau ließ sich nicht erzeugen. Das PDF ist davon nicht betroffen."))).toBe(
      "Die Vorschau ließ sich nicht erzeugen. Das PDF ist davon nicht betroffen.",
    );
  });

  it("hält einen anderen TypeError nicht für einen Netzfehler", () => {
    expect(previewFailure(new TypeError("x is not a function"))).toBe("Die Vorschau ließ sich nicht erzeugen. x is not a function");
  });

  it("nennt ohne Meldung nur den eigenen Satz", () => {
    expect(previewFailure(new Error(""))).toBe("Die Vorschau ließ sich nicht erzeugen.");
    expect(previewFailure("kaputt")).toBe("Die Vorschau ließ sich nicht erzeugen.");
  });
});

describe("Zurück zu einem schon gesetzten Stand (Probe der Schrift zurückgenommen)", () => {
  it("verwirft einen Lauf, der nach der Rückkehr fertig wird, wenn das Blatt des jetzigen Stands schon gemerkt ist", () => {
    expect(afterRender("probe-lora", "gewaehlt", 2500, true)).toBe("discard");
    expect(afterRender("probe-lora", "gewaehlt", 300, true)).toBe("discard");
  });

  it("zeigt ihn wie bisher, solange für den jetzigen Stand nichts gemerkt ist", () => {
    expect(afterRender("probe-lora", "gewaehlt", 2500, false)).toBe("knopf");
    expect(afterRender("gewaehlt", "gewaehlt", 2500, true)).toBe("fertig");
  });

  it("merkt die jüngsten Blätter und gibt verdrängte zurück", () => {
    const remembered = new Map<string, string>();
    for (const key of ["a", "b", "c"]) expect(rememberSheet(remembered, key, `blatt-${key}`, 3)).toEqual([]);
    expect(rememberSheet(remembered, "a", "blatt-a2", 3)).toEqual(["blatt-a"]);
    expect(rememberSheet(remembered, "d", "blatt-d", 3)).toEqual(["blatt-b"]);
    expect([...remembered.keys()]).toEqual(["c", "a", "d"]);
  });
});

describe("Probe der Schrift zurückgenommen, mit Platz für alle Einträge der Liste", () => {
  it("verdrängt das Blatt der gewählten Schrift nicht, auch wenn jede andere geprobt wurde", () => {
    const remembered = new Map<string, string>();
    rememberSheet(remembered, "gewaehlt", "blatt");
    for (let i = 0; i < 10; i++) rememberSheet(remembered, `probe-${i}`, `blatt-${i}`);
    expect(remembered.has("gewaehlt")).toBe(true);
  });

  it("zeigt den Fehler eines Laufs nur, wenn er noch dem jetzigen Stand gilt", () => {
    expect(errorApplies("probe-lora", "gewaehlt", true)).toBe(false);
    expect(errorApplies("gewaehlt", "gewaehlt", true)).toBe(true);
    expect(errorApplies("gewaehlt", "gewaehlt", false)).toBe(false);
  });
});

describe("Probe der Schrift auf einem langsamen Rechner", () => {
  it("setzt die geprobte Schrift auch nach einem Lauf über zwei Sekunden selbst, statt auf „Aktualisieren“ zu warten", () => {
    // Der Klick auf „Aktualisieren“ schlösse die Liste und nähme die Probe zurück
    expect(nextStep({ remembered: false, lastMs: 2500, previewing: true })).toBe("render");
    expect(afterRender("probe-lora", "probe-inter", 2500, false, true)).toBe("neu");
  });

  it("bleibt beim Tippen auf einem langsamen Rechner beim Knopf", () => {
    expect(nextStep({ remembered: false, lastMs: 2500, previewing: false })).toBe("button");
    expect(afterRender("alt", "neu", 2500, false, false)).toBe("knopf");
  });

  it("zeigt ein gemerktes Blatt sofort, mit und ohne Probe", () => {
    expect(nextStep({ remembered: true, lastMs: 2500, previewing: true })).toBe("remembered");
    expect(nextStep({ remembered: true, lastMs: 100, previewing: false })).toBe("remembered");
    expect(nextStep({ remembered: false, lastMs: 100, previewing: false })).toBe("render");
  });
});
