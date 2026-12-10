import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { readForeignInvoice } from "../server/functions/fremdrechnung.ts";
import { adoptInboxOutgoingUnambiguous, checkInboxOutgoingUnambiguous, discardInboxOutgoing, getInboxOutgoing } from "../server/functions/inbox.ts";
import type { Read } from "./ForeignInvoiceImport.tsx";
import { inPaketen } from "./in-paketen.ts";
import { dateiOf, eingeliefertOf, nummerOf } from "./postfach-ausgang-helfer.ts";

export type Eintrag = Awaited<ReturnType<typeof getInboxOutgoing>>[number];

/** Ein geprüfter Eintrag für „Alle eindeutigen übernehmen“: eindeutig mit Nummer, Kunde und Betrag, sonst mit Grund */
export type Geprueft = Awaited<ReturnType<typeof checkInboxOutgoingUnambiguous>>[number];

/** Was „Alle eindeutigen übernehmen“ erledigt hat und was mit welchem Grund ins Formular geht */
export type Uebernahme = { uebernommen: number; offen: { id: string; nummer: string; grund: string }[] };

/** Das offene Formular zum Übernehmen: die Datei, was Haben daraus liest, welcher Eintrag dazugehört und woher er kam */
type Offen = { file: File; data: Read; postfach: string; quelle: string };

const meldung = (e: unknown, sonst: string) => (e instanceof Error ? e.message : sonst);

/**
 * Zustand und Aktionen der Karte „Zu übernehmen“ (Postfach und REST-API): Liste laden, Auswahl, Formular zum Übernehmen (einzeln oder als
 * Reihe), PDF ansehen, Verwerfen.
 */
export function usePostfachAusgang() {
  const router = useRouter();
  const [liste, setListe] = useState<Eintrag[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [gewaehlt, setGewaehlt] = useState<Set<string>>(new Set());
  const [offen, setOffen] = useState<Offen | null>(null);
  /** Was nach der Rechnung im Formular noch folgt; null: eine einzelne Rechnung, danach geht es zu ihr */
  const [danach, setDanach] = useState<string[] | null>(null);
  const [verwerfen, setVerwerfen] = useState<string[] | null>(null);
  /** Offene Rückfrage von „Alle eindeutigen übernehmen“ mit allen geprüften Einträgen; null = keine */
  const [eindeutige, setEindeutige] = useState<Geprueft[] | null>(null);
  const [uebernahme, setUebernahme] = useState<Uebernahme | null>(null);

  /** Die Nummer aus der E-Rechnung, sonst aus dem Dateinamen wie in der Tabelle */
  const nummerFuer = (id: string, nummer: string | null) => nummer ?? nummerOf(liste.find((e) => e.id === id)?.filename ?? "");
  const offenOf = (ergebnis: readonly ({ id: string; nummer: string | null } & ({ grund: string } | object))[]) =>
    ergebnis.flatMap((e) => ("grund" in e ? [{ id: e.id, nummer: nummerFuer(e.id, e.nummer), grund: e.grund }] : []));

  async function laden() {
    try {
      const neu = await getInboxOutgoing();
      setListe(neu);
      setGewaehlt((alt) => new Set([...alt].filter((id) => neu.some((e) => e.id === id))));
    } catch (e) {
      setError(meldung(e, "Die wartenden Ausgangsrechnungen lassen sich nicht laden."));
    }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: einmal beim Öffnen der Seite laden
  useEffect(() => {
    void laden();
  }, []);

  async function oeffnen(ids: string[]) {
    const [id, ...rest] = ids;
    if (!id) return;
    setBusy(true);
    setError(null);
    try {
      const file = await dateiOf(id);
      const form = new FormData();
      form.set("file", file);
      // Mit dem Eintrag liest der Server auch die Angaben, die ein Fremdsystem über die REST-API mitgeschickt hat
      form.set("postfach", id);
      const eintrag = liste.find((e) => e.id === id);
      setOffen({ file, data: await readForeignInvoice({ data: form }), postfach: id, quelle: eintrag ? eingeliefertOf(eintrag) : "Eingeliefert" });
      setDanach(ids.length > 1 ? rest : null);
    } catch (e) {
      setError(meldung(e, "Die Datei lässt sich nicht lesen."));
      // In einer Reihe steht noch das erledigte Formular da und verdeckt die Meldung
      schliessen();
    } finally {
      setBusy(false);
    }
  }

  async function ansehen(id: string) {
    setError(null);
    try {
      const url = URL.createObjectURL(await dateiOf(id));
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setError(meldung(e, "Die Datei lässt sich nicht öffnen."));
    }
  }

  async function verwerfenBestaetigt(ids: string[]) {
    setBusy(true);
    setError(null);
    try {
      for (const id of ids) await discardInboxOutgoing({ data: { id } });
    } catch (e) {
      setError(meldung(e, "Die Datei lässt sich nicht verwerfen."));
    } finally {
      setBusy(false);
      await laden();
    }
  }

  /** „Alle eindeutigen übernehmen“, erster Schritt: prüfen und die Rückfrage öffnen; ist nichts eindeutig, nur die Gründe nennen */
  async function eindeutigePruefen(ids: string[]) {
    setBusy(true);
    setError(null);
    setUebernahme(null);
    try {
      const geprueft = await inPaketen(ids, (teil) => checkInboxOutgoingUnambiguous({ data: { ids: teil } }));
      if (geprueft.some((g) => g.eindeutig)) setEindeutige(geprueft);
      else setUebernahme({ uebernommen: 0, offen: offenOf(geprueft) });
    } catch (e) {
      setError(meldung(e, "Die wartenden Ausgangsrechnungen lassen sich nicht prüfen."));
    } finally {
      setBusy(false);
    }
  }

  /** Nach der Bestätigung: übernehmen, dann öffnen die übrigen Einträge nacheinander im Formular */
  async function eindeutigeBestaetigt() {
    const geprueft = eindeutige ?? [];
    setEindeutige(null);
    setBusy(true);
    setError(null);
    let rest: string[] = [];
    try {
      const eindeutig = geprueft.filter((g) => g.eindeutig).map((g) => g.id);
      const ergebnis = await inPaketen(eindeutig, (teil) => adoptInboxOutgoingUnambiguous({ data: { ids: teil } }));
      const erledigt = new Set(ergebnis.flatMap((e) => ("invoiceId" in e ? [e.id] : [])));
      const offen = [...offenOf(geprueft), ...offenOf(ergebnis)];
      setUebernahme({ uebernommen: erledigt.size, offen });
      rest = offen.map((e) => e.id);
    } catch (e) {
      setError(meldung(e, "Die Ausgangsrechnungen ließen sich nicht übernehmen."));
    } finally {
      setBusy(false);
      await laden();
      void router.invalidate();
    }
    if (rest.length > 0) await oeffnen(rest);
  }

  /** Nach einer übernommenen Rechnung der Reihe: die nächste öffnen, nach der letzten die Liste neu laden */
  function weiter() {
    if (!danach || danach.length === 0) return schliessen();
    void router.invalidate();
    void oeffnen(danach);
  }

  function schliessen() {
    setOffen(null);
    setDanach(null);
    void laden();
    // In einer Reihe sind schon Rechnungen dazugekommen
    void router.invalidate();
  }

  const umschalten = (id: string) =>
    setGewaehlt((alt) => {
      const neu = new Set(alt);
      if (!neu.delete(id)) neu.add(id);
      return neu;
    });

  return {
    liste,
    error,
    busy,
    gewaehlt,
    setGewaehlt,
    umschalten,
    offen,
    /** Nur in einer Reihe bleibt das Formular nach dem Übernehmen auf der Seite */
    inReihe: danach !== null,
    verwerfen,
    setVerwerfen,
    oeffnen,
    ansehen,
    verwerfenBestaetigt,
    eindeutige,
    setEindeutige,
    uebernahme,
    eindeutigePruefen,
    eindeutigeBestaetigt,
    weiter,
    schliessen,
  };
}
