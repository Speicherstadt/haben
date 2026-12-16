import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Testet useVorschauFenster ohne DOM: useState und useRef laufen über indizierte Zellen wie in Reacts Dispatcher
 * (vgl. StorePayoutBox.test.ts).
 */

const speicher = vi.hoisted(() => ({
  states: [] as unknown[],
  refs: [] as { current: unknown }[],
  stateIdx: 0,
  refIdx: 0,
}));

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (start: unknown) => {
    const i = speicher.stateIdx++;
    if (!(i in speicher.states)) {
      speicher.states[i] = typeof start === "function" ? (start as () => unknown)() : start;
    }
    const setzen = (neu: unknown) => {
      speicher.states[i] = typeof neu === "function" ? (neu as (alt: unknown) => unknown)(speicher.states[i]) : neu;
    };
    return [speicher.states[i], setzen];
  },
  useRef: (start: unknown) => {
    const i = speicher.refIdx++;
    if (!(i in speicher.refs)) speicher.refs[i] = { current: start };
    return speicher.refs[i];
  },
}));

const { useVorschauFenster } = await import("./DokumentVorschau.tsx");

function RenderFenster(ids = ["a", "b"]) {
  speicher.stateIdx = 0;
  speicher.refIdx = 0;
  return useVorschauFenster(ids);
}

const knopf = () => ({ focus: vi.fn() }) as unknown as HTMLButtonElement;

describe("useVorschauFenster (#2253)", () => {
  beforeEach(() => {
    speicher.states.length = 0;
    speicher.refs.length = 0;
    speicher.stateIdx = 0;
    speicher.refIdx = 0;
  });

  it("ein verspätetes schliessen eines früheren Laufs schließt das neu geöffnete Fenster nicht", () => {
    RenderFenster().oeffnen("a", knopf());
    const erster = RenderFenster();
    expect(erster.offen).toBe("a");

    // Schnelles Wiederöffnen (Escape -> Enter), bevor der hinausfahrende Dialog sein onClose feuert
    erster.oeffnen("b", knopf());
    const zweiter = RenderFenster();
    expect(zweiter.offen).toBe("b");
    expect(zweiter.lauf).toBeGreaterThan(erster.lauf);

    // Altes onClose darf den neuen Lauf nicht schließen
    erster.schliessen();
    expect(RenderFenster().offen).toBe("b");

    // Das schliessen des aktuellen Laufs schließt dagegen regulär
    zweiter.schliessen();
    expect(RenderFenster().offen).toBeNull();
  });

  it("schließt auch beim Weiterblättern im selben Lauf und wenn der Eintrag aus der Liste fällt", () => {
    RenderFenster().oeffnen("a", knopf());
    const erster = RenderFenster();
    erster.zeigen("b");
    const nachWeiter = RenderFenster();
    expect(nachWeiter.offen).toBe("b");
    expect(nachWeiter.lauf).toBe(erster.lauf);

    nachWeiter.schliessen();
    expect(RenderFenster().offen).toBeNull();

    // Fällt der geöffnete Eintrag aus der Liste, schließt das Fenster beim Rendern
    RenderFenster(["a", "b"]).oeffnen("b", knopf());
    expect(RenderFenster(["a", "b"]).offen).toBe("b");
    RenderFenster(["a"]);
    expect(RenderFenster(["a"]).offen).toBeNull();
  });
});
