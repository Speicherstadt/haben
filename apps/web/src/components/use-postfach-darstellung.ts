import type { ERechnungDarstellung } from "@haben/dokumente";
import { useRef, useState } from "react";
import { readForeignInvoice } from "../server/functions/fremdrechnung.ts";
import { dateiOf } from "./postfach-ausgang-helfer.ts";

/** Das offene Fenster; `geladen` fehlt, solange die Datei noch gelesen wird */
export type Darstellung = { lauf: number; titel: string; geladen: { file: File; eRechnung: ERechnungDarstellung | null } | null };

/** „Ansehen“ einer wartenden XML-Rechnung (#4203): die Datei laden und ihre Darstellung lesen lassen, gespeichert wird nichts */
export function useDarstellung(setError: (meldung: string | null) => void) {
  const [darstellung, setDarstellung] = useState<Darstellung | null>(null);
  // Nach dem Schließen oder bei einer neuen Wahl gilt die ältere Antwort nicht mehr
  const lauf = useRef(0);

  async function darstellen(id: string, titel: string) {
    const meiner = ++lauf.current;
    setError(null);
    setDarstellung({ lauf: meiner, titel, geladen: null });
    try {
      const file = await dateiOf(id);
      const formular = new FormData();
      formular.set("file", file);
      formular.set("postfach", id);
      const { eRechnung } = await readForeignInvoice({ data: formular });
      if (meiner === lauf.current) setDarstellung({ lauf: meiner, titel, geladen: { file, eRechnung } });
    } catch (e) {
      if (meiner !== lauf.current) return;
      setDarstellung(null);
      setError(e instanceof Error ? e.message : "Die Datei lässt sich nicht öffnen.");
    }
  }

  function schliessen() {
    lauf.current++;
    setDarstellung(null);
  }

  return { darstellung, darstellen, darstellungSchliessen: schliessen };
}
