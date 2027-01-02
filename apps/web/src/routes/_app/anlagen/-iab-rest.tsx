import { formatEuro, type WirtschaftsjahrEinstellung } from "@haben/core";
import { useServerFn } from "@tanstack/react-start";
import { ConfirmDialog, type ConfirmFact } from "../../../components/ConfirmDialog.tsx";
import { anlagenNamen } from "../../../lib/anlagen-namen.ts";
import { jahrText } from "../../../lib/jahre.ts";
import { correctIabFn } from "../../../server/functions/assets.ts";
import type { Aendern, Position, Zuordnung } from "./-iab.tsx";

/**
 * Was „Rest zurücknehmen“ außer dem Betrag noch ändert: Ist für die zugeordnete Anlage nach der Frist keine Fertigstellung
 * eingetragen, fällt die Zuordnung mit weg (iabRestZuruecknehmen, #3466). Das lässt sich nicht rückgängig machen; Rückfrage und
 * Meldung nennen es. Die Zeile nennt die Anlagen, der Satz darunter, was vorher zu tun wäre: Haben weiß nur, dass nichts
 * eingetragen ist, nicht, ob die Anlage in der Frist fertig wurde.
 */
export function restFolgen(
  iabId: string,
  abzugsjahr: string,
  zuordnungen: readonly Pick<Zuordnung, "iabId" | "name" | "entfaelltMitRest">[],
): { facts: ConfirmFact[]; satz: string | null; meldung: string } {
  const anlagen = zuordnungen.filter((z) => z.iabId === iabId && z.entfaelltMitRest).map((z) => z.name);
  if (anlagen.length === 0) return { facts: [], satz: null, meldung: `IAB-Rest für ${abzugsjahr} korrigiert.` };
  const liste = anlagenNamen(anlagen);
  const eine = anlagen.length === 1;
  return {
    facts: [{ label: eine ? "Zuordnung fällt weg" : "Zuordnungen fallen weg", value: liste }],
    satz: eine
      ? "Für die Anlage ist noch keine Fertigstellung eingetragen. Wurde sie bis zum Ende der Frist fertig, brich ab und stelle sie zuerst fertig."
      : "Für die Anlagen ist noch keine Fertigstellung eingetragen. Wurde eine davon bis zum Ende der Frist fertig, brich ab und stelle sie zuerst fertig.",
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
