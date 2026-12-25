import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { type Erinnerung, type ErinnerungsDaten, erinnerungenFreigeben } from "../lib/erinnerungen.ts";
import { getErinnerungen, runErinnerungen } from "../server/functions/zahlungserinnerung.ts";
import { useArbeit } from "./use-arbeit.ts";

/** Zustand der Seite „Zahlungserinnerungen freigeben“ (#4064): auswählen, senden und zeigen, was nicht hinausging */
export function useErinnerungen({ bereit }: Pick<ErinnerungsDaten, "bereit">) {
  const senden = useServerFn(runErinnerungen);
  const { fortschritt, notice, arbeite, anhalten } = useArbeit(() => getErinnerungen());
  const [abgewaehlt, setAbgewaehlt] = useState<ReadonlySet<string>>(new Set());
  const [nichtFreigegeben, setNichtFreigegeben] = useState<Awaited<ReturnType<typeof erinnerungenFreigeben>>["nichtFreigegeben"]>([]);
  const auswahl = bereit.filter((e) => !abgewaehlt.has(e.id));

  const onSenden = (erinnerungen: readonly Erinnerung[]) =>
    arbeite(
      "Zahlungserinnerungen senden",
      erinnerungen.length,
      (steuerung) => erinnerungenFreigeben(erinnerungen, (teil) => senden({ data: { auswahl: teil } }), steuerung),
      (ende) => setNichtFreigegeben(ende.nichtFreigegeben),
    );

  const umschalten = (id: string) =>
    setAbgewaehlt((vorher) => {
      const neu = new Set(vorher);
      if (!neu.delete(id)) neu.add(id);
      return neu;
    });
  const alle = () => setAbgewaehlt(new Set(auswahl.length === bereit.length ? bereit.map((e) => e.id) : []));

  return { auswahl, umschalten, alle, nichtFreigegeben, fortschritt, notice, anhalten, onSenden };
}
