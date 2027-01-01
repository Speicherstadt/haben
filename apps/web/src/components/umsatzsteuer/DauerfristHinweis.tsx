import { formatEuro } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type RefObject, useRef, useState } from "react";
import { meldungMitFokus } from "../../lib/fokus-woanders.ts";
import { formatDate } from "../../lib/format.ts";
import { useAction } from "../../lib/use-action.ts";
import { useBereichAktiv } from "../../lib/use-bereich.ts";
import { dismissDauerfristHinweis } from "../../server/functions/dauerfrist.ts";
import { ConfirmDialog } from "../ConfirmDialog.tsx";
import { Icon } from "../Icon.tsx";
import { NoticeBanner } from "../NoticeBanner.tsx";
import { type Overview, spaetererBeginn } from "./dauerfrist-formular.ts";

/** Höhe der Sondervorauszahlung, solange kein vollständiger Vorschlag da ist: ein Teil des Vorjahres ergäbe zu wenig */
const regel = ({ year, vorschlag }: Pick<Overview, "year" | "vorschlag">) =>
  vorschlag ? "ein Elftel der Vorauszahlungen des Vorjahres" : `ein Elftel der Vorauszahlungen, die du für ${year} erwartest`;

/**
 * Was die Verlängerung bringt und kostet (§ 46 bis 48 UStDV). Im Lauf des Jahres nennt der Satz den ersten Zeitraum, für den
 * sie noch gilt (§ 48 Abs. 1 Satz 1 UStDV): Für die früheren bleibt der alte Termin.
 */
export function dauerfristHinweisText(overview: Overview): string {
  const { year, termin, vorschlag, beginn } = overview;
  const ab = spaetererBeginn(overview);
  const nutzen = ab
    ? `Beantragst du sie jetzt, kannst du ab der Voranmeldung für ${ab} jede einen Monat später abgeben und zahlen`
    : "Du kannst jede Voranmeldung einen Monat später abgeben und zahlen";
  if (!termin) return `${nutzen}, ohne Sondervorauszahlung.`;
  const betrag = vorschlag && vorschlag.fehlend.length === 0 ? vorschlag.betrag : null;
  // Beginnt die Verlängerung mit einem Quartal vor der ersten monatlichen Voranmeldung, muss der Antrag schon früher da sein
  const spaetestens = beginn?.month === termin.zeitraum.month ? `spätestens am ${formatDate(termin.datum)}` : null;
  if (betrag === 0) return `${nutzen}. Eine Sondervorauszahlung fällt für ${year} nicht an.${spaetestens ? ` Den Antrag sendest du ${spaetestens}.` : ""}`;
  const hoehe = betrag === null ? `: ${regel(overview)}` : `, für ${year} sind es ${formatEuro(betrag)}`;
  return `${nutzen}. Dafür zahlst du einmal im Jahr eine Sondervorauszahlung${hoehe}. Fällig ist sie mit dem Antrag${spaetestens ? `, ${spaetestens}` : ""}. In der letzten Voranmeldung des Jahres wird sie abgezogen.`;
}

type Abgabeart = Exclude<Overview["frequency"], "keine">;

interface VorschlagProps {
  overview: Overview;
  /** Verschwindet nach „Nicht mehr vorschlagen“ */
  bereich: RefObject<HTMLElement | null>;
  busy: boolean;
  onAntrag: () => void;
  onAbstellen: () => void;
}

/** Ohne ihn, wenn die Steuerberatung die Meldungen abgibt */
function Vorschlag({ overview, bereich, busy, onAntrag, onAbstellen }: VorschlagProps) {
  const [frage, setFrage] = useState(false);
  if (!useBereichAktiv("elsterhinweise")) return null;
  return (
    <section ref={bereich} aria-label="Vorschlag Dauerfristverlängerung" className="banner banner-info">
      <Icon name="info" />
      <div className="stack" style={{ gap: 8 }}>
        <div>
          <strong>Mehr Zeit mit der Dauerfristverlängerung</strong>
          <div>{dauerfristHinweisText(overview)} Hast du sie schon, trag sie unter „Fristen und Zeitraum ändern“ ein.</div>
        </div>
        <div className="actions">
          <button type="button" className="btn btn-sm" onClick={onAntrag}>
            Zum Antrag
          </button>
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setFrage(true)}>
            Nicht mehr vorschlagen
          </button>
        </div>
      </div>
      <ConfirmDialog
        open={frage}
        title="Dauerfristverlängerung nicht mehr vorschlagen?"
        confirmLabel="Nicht mehr vorschlagen"
        danger
        onConfirm={onAbstellen}
        onClose={() => setFrage(false)}
      >
        <p>Das lässt sich nicht zurücknehmen. Beantragen oder eintragen kannst du sie weiterhin unter „Fristen und Zeitraum ändern“.</p>
      </ConfirmDialog>
    </section>
  );
}

/**
 * Hinweis auf die Dauerfristverlängerung (#4345). Nicht für Kleinunternehmer und nicht, solange unklar ist, ob ein Antrag
 * angekommen ist. Die Meldung nach „Nicht mehr vorschlagen“ bleibt stehen: Der Knopf, auf dem der Fokus stand, ist dann weg.
 */
export function DauerfristHinweis({ overview, kleinunternehmer, onAntrag }: { overview: Overview; kleinunternehmer: boolean; onAntrag: () => void }) {
  const router = useRouter();
  const dismiss = useServerFn(dismissDauerfristHinweis);
  const { busy, notice, setNotice, run } = useAction();
  const bereich = useRef<HTMLElement>(null);
  const { frequency } = overview;

  async function abstellen(abgabeart: Abgabeart) {
    // Vor dem Neuladen: danach steht der Vorschlag nicht mehr da
    const weg = bereich.current;
    const gelungen = await run(async () => {
      await dismiss({ data: { frequency: abgabeart } });
      await router.invalidate();
    });
    if (gelungen) {
      setNotice(
        meldungMitFokus("Haben schlägt die Dauerfristverlängerung nicht mehr vor. Beantragen kannst du sie weiter unter „Fristen und Zeitraum ändern“.", weg),
      );
    }
  }

  return (
    <>
      <NoticeBanner notice={notice} />
      {overview.anbieten && frequency !== "keine" && !kleinunternehmer && !overview.unklar && (
        <Vorschlag overview={overview} bereich={bereich} busy={busy} onAntrag={onAntrag} onAbstellen={() => void abstellen(frequency)} />
      )}
    </>
  );
}
