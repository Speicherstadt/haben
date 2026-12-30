import { formatEuro, type WirtschaftsjahrEinstellung } from "@haben/core";
import { useServerFn } from "@tanstack/react-start";
import { ConfirmDialog, type ConfirmFact } from "../../../components/ConfirmDialog.tsx";
import { jahrText } from "../../../lib/jahre.ts";
import { correctIabFn } from "../../../server/functions/assets.ts";
import type { Aendern, Position, Zuordnung } from "./-iab.tsx";

/** Namen in Anführungszeichen, ohne Komma verbunden: Namen enthalten selbst Kommas („Anhänger 3,5 t“) */
function namen(liste: readonly string[]): string {
  const zitiert = liste.map((name) => `„${name}“`);
  return zitiert.length <= 2 ? zitiert.join(" und ") : `${zitiert.slice(0, -1).join("; ")} und ${zitiert.at(-1)}`;
}

/**
 * Was „Rest zurücknehmen“ außer dem Betrag noch ändert: Ist die zugeordnete Anlage am Ende der Frist noch im Bau, fällt die
 * Zuordnung mit weg (iabRestZuruecknehmen, #3466). Das lässt sich nicht rückgängig machen; Rückfrage und Meldung nennen es. Die
 * Zeile nennt die Anlagen, der Satz darunter nur den Grund.
 */
export function restFolgen(
  iabId: string,
  abzugsjahr: string,
  zuordnungen: readonly Pick<Zuordnung, "iabId" | "name" | "entfaelltMitRest">[],
): { facts: ConfirmFact[]; satz: string | null; meldung: string } {
  const anlagen = zuordnungen.filter((z) => z.iabId === iabId && z.entfaelltMitRest).map((z) => z.name);
  if (anlagen.length === 0) return { facts: [], satz: null, meldung: `IAB-Rest für ${abzugsjahr} korrigiert.` };
  const liste = namen(anlagen);
  const eine = anlagen.length === 1;
  return {
    facts: [{ label: eine ? "Zuordnung fällt weg" : "Zuordnungen fallen weg", value: liste }],
    satz: `${eine ? "Die Anlage war" : "Die Anlagen waren"} am Ende der Frist noch im Bau; ihr Betrag wurde nicht hinzugerechnet.`,
    meldung: `IAB-Rest für ${abzugsjahr} korrigiert, ${eine ? `die Zuordnung zu ${liste} ist` : `die Zuordnungen zu ${liste} sind`} aufgehoben.`,
  };
}

/** Rückfrage, bevor der offene Rest eines Abzugs zurückgenommen wird */
export function RestZuruecknehmen({
  rest,
  zuordnungen,
  wj,
  schliessen,
  aendern,
}: {
  rest: Position | null;
  zuordnungen: Zuordnung[];
  wj: WirtschaftsjahrEinstellung;
  schliessen: () => void;
  aendern: Aendern;
}) {
  const korrigieren = useServerFn(correctIabFn);
  const abzugsjahr = rest ? jahrText(rest.jahr, wj) : "";
  const folgen = rest ? restFolgen(rest.id, abzugsjahr, zuordnungen) : null;
  return (
    <ConfirmDialog
      open={rest !== null}
      title={`IAB ${abzugsjahr} zurücknehmen?`}
      confirmLabel="Rest zurücknehmen"
      danger
      facts={
        rest && folgen
          ? [{ label: "Abzugsjahr", value: abzugsjahr }, { label: "Zurückgenommen", value: formatEuro(rest.offen), strong: true }, ...folgen.facts]
          : undefined
      }
      onConfirm={() => {
        if (rest && folgen) aendern(() => korrigieren({ data: rest.id }), folgen.meldung);
      }}
      onClose={schliessen}
    >
      <p>
        Der offene Rest erhöht den Gewinn im Abzugsjahr {abzugsjahr}. Ist dessen Erklärung schon abgegeben, musst du sie berichtigen. Einer Anlage lässt sich
        der Rest danach nicht mehr zuordnen.
      </p>
      {folgen?.satz && <p>{folgen.satz}</p>}
    </ConfirmDialog>
  );
}
