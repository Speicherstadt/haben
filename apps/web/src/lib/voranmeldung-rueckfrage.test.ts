import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BUCHUNG_ABGEBROCHEN } from "./buchung-abgebrochen.ts";
import { mitVoranmeldungFrage, schliesseVoranmeldungHinweis, voranmeldungStand } from "./voranmeldung-rueckfrage.ts";

const OKTOBER = { year: 2026, month: 10, umsatzsteuer: 1_900, vorsteuer: 0 };
const NOVEMBER = { year: 2026, month: 11, umsatzsteuer: 1_900, vorsteuer: 0 };
const frage = (...betroffen: (typeof OKTOBER)[]) => ({ status: "voranmeldung" as const, betroffen });

/** Wartet auf den Dialog und antwortet wie ein Klick */
const antworte = (ja: boolean) =>
  vi.waitFor(() => {
    const stand = voranmeldungStand();
    if (stand.art !== "frage") throw new Error("Noch keine Frage");
    stand.antwort(ja);
    return stand;
  });

beforeAll(() => vi.stubGlobal("document", { activeElement: null }));
beforeEach(schliesseVoranmeldungHinweis);

describe("Ablauf der Rückfrage zur abgegebenen Voranmeldung (#4413)", () => {
  it("bucht ohne Rückfrage in einem Aufruf und meldet nichts", async () => {
    const aufruf = vi.fn(async (_: { data: { id: string } }) => ({ ok: true }));
    expect(await mitVoranmeldungFrage<{ id: string }, { ok: boolean }>(aufruf)({ data: { id: "a" } })).toEqual({ ok: true });
    expect(aufruf).toHaveBeenCalledTimes(1);
    expect(voranmeldungStand()).toEqual({ art: "ruhig" });
  });

  it("schickt nach „Trotzdem buchen“ denselben Aufruf mit den Zeiträumen und meldet sie danach", async () => {
    const aufruf = vi.fn().mockResolvedValueOnce(frage(OKTOBER)).mockResolvedValueOnce(frage(OKTOBER, NOVEMBER)).mockResolvedValueOnce({ ok: true });
    const gebucht = mitVoranmeldungFrage<{ id: string }, { ok: boolean }>(aufruf)({ data: { id: "a" } });
    expect(await antworte(true)).toMatchObject({ aktion: "buchen", betroffen: [OKTOBER] });
    await vi.waitFor(() => expect(aufruf).toHaveBeenCalledTimes(2));
    // Inzwischen ist noch eine Voranmeldung abgegeben: Die erste Antwort gilt nicht für sie
    await antworte(true);
    expect(await gebucht).toEqual({ ok: true });
    expect(aufruf).toHaveBeenLastCalledWith({ data: { id: "a", voranmeldungen: ["2026-10", "2026-11"] } });
    expect(voranmeldungStand()).toMatchObject({ art: "gebucht", zeitraeume: [OKTOBER, NOVEMBER] });
  });

  it("bricht ohne zweiten Aufruf ab", async () => {
    const aufruf = vi.fn().mockResolvedValue(frage(OKTOBER));
    const gebucht = mitVoranmeldungFrage(aufruf)({ data: {} });
    const abgebrochen = expect(gebucht).rejects.toBe(BUCHUNG_ABGEBROCHEN);
    await antworte(false);
    await abgebrochen;
    expect(aufruf).toHaveBeenCalledTimes(1);
    expect(voranmeldungStand()).toEqual({ art: "ruhig" });
  });

  it("stellt zwei Rückfragen nacheinander: Die Antwort auf die erste und ihre Meldung verdrängen die zweite nicht", async () => {
    const bucht = (betroffen: typeof OKTOBER) => vi.fn().mockResolvedValueOnce(frage(betroffen)).mockResolvedValueOnce({ ok: true });
    const erste = mitVoranmeldungFrage<object, { ok: boolean }>(bucht(OKTOBER))({ data: {} });
    await vi.waitFor(() => expect(voranmeldungStand()).toMatchObject({ art: "frage", betroffen: [OKTOBER] }));
    const zweite = mitVoranmeldungFrage<object, { ok: boolean }>(bucht(NOVEMBER))({ data: {} });
    await new Promise((fertig) => setTimeout(fertig, 0));
    const beantwortet = await antworte(true);
    expect(beantwortet).toMatchObject({ betroffen: [OKTOBER] });
    expect(await erste).toEqual({ ok: true });
    await vi.waitFor(() => expect(voranmeldungStand()).toMatchObject({ art: "frage", betroffen: [NOVEMBER] }));
    // Ein neuer Dialog: Das „Ja“ der ersten Frage gilt nicht für die zweite
    expect((await antworte(true)).id).not.toBe(beantwortet.id);
    expect(await zweite).toEqual({ ok: true });
    // Beide sind gebucht, keine Voranmeldung fehlt in der Meldung
    expect(voranmeldungStand()).toMatchObject({ art: "gebucht", zeitraeume: [OKTOBER, NOVEMBER] });
  });

  it("zeigt die Meldung zur ersten Buchung auch, wenn die Person die zweite abbricht", async () => {
    const erste = mitVoranmeldungFrage<object, { ok: boolean }>(vi.fn().mockResolvedValueOnce(frage(OKTOBER)).mockResolvedValueOnce({ ok: true }))({
      data: {},
    });
    await vi.waitFor(() => expect(voranmeldungStand()).toMatchObject({ art: "frage", betroffen: [OKTOBER] }));
    const zweite = mitVoranmeldungFrage(vi.fn().mockResolvedValue(frage(NOVEMBER)))({ data: {} });
    const abgebrochen = expect(zweite).rejects.toBe(BUCHUNG_ABGEBROCHEN);
    await antworte(true);
    await erste;
    await vi.waitFor(() => expect(voranmeldungStand()).toMatchObject({ art: "frage", betroffen: [NOVEMBER] }));
    await antworte(false);
    await abgebrochen;
    expect(voranmeldungStand()).toMatchObject({ art: "gebucht", zeitraeume: [OKTOBER] });
  });

  it("meldet nichts, solange das Ergebnis eine andere Rückfrage ist", async () => {
    const aufruf = vi.fn().mockResolvedValueOnce(frage(OKTOBER)).mockResolvedValueOnce({ status: "umsatzgrenze" });
    const ergebnis = mitVoranmeldungFrage<object, { status: string }>(aufruf, "festschreiben", ({ status }) => status === "final")({ data: {} });
    await antworte(true);
    expect(await ergebnis).toEqual({ status: "umsatzgrenze" });
    expect(voranmeldungStand()).toEqual({ art: "ruhig" });
  });
});
