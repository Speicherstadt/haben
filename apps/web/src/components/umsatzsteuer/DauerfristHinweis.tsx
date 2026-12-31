import { formatEuro } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { formatDate } from "../../lib/format.ts";
import { useAction } from "../../lib/use-action.ts";
import { useBereichAktiv } from "../../lib/use-bereich.ts";
import { dismissDauerfristHinweis } from "../../server/functions/dauerfrist.ts";
import { Icon } from "../Icon.tsx";
import { NoticeBanner } from "../NoticeBanner.tsx";
import type { Overview } from "./dauerfrist-formular.ts";

/**
 * Was die Verlängerung bringt und kostet (§ 46 bis 48 UStDV). Einen Betrag nennt der Satz nur, wenn alle Voranmeldungen des
 * Vorjahres da sind; ein unvollständiger wäre zu niedrig, die Karte zeigt ihn mit den fehlenden Zeiträumen.
 */
export function dauerfristHinweisText({ year, termin, vorschlag }: Pick<Overview, "year" | "termin" | "vorschlag">): string {
  const nutzen = "Du kannst jede Voranmeldung einen Monat später abgeben und zahlen";
  if (!termin) return `${nutzen}, ohne Sondervorauszahlung.`;
  const vollstaendig = vorschlag !== null && vorschlag.betrag !== null && vorschlag.fehlend.length === 0;
  const hoehe = vollstaendig
    ? `, für ${year} sind es ${formatEuro(vorschlag.betrag!)}`
    : vorschlag
      ? ": ein Elftel der Vorauszahlungen des Vorjahres"
      : ": ein Elftel der Vorauszahlungen, die du für dieses Jahr erwartest";
  return `${nutzen}. Dafür zahlst du einmal im Jahr eine Sondervorauszahlung${hoehe}. Fällig ist sie mit dem Antrag, spätestens am ${formatDate(termin.datum)}. In der letzten Voranmeldung des Jahres wird sie abgezogen.`;
}

type Abgabeart = Exclude<Overview["frequency"], "keine">;

/** Ohne ihn, wenn die Steuerberatung die Meldungen abgibt */
function Vorschlag({ overview, busy, onAntrag, onAbstellen }: { overview: Overview; busy: boolean; onAntrag: () => void; onAbstellen: () => void }) {
  if (!useBereichAktiv("elsterhinweise")) return null;
  return (
    <section aria-label="Vorschlag Dauerfristverlängerung" className="banner banner-info">
      <Icon name="info" />
      <div className="stack" style={{ gap: 8 }}>
        <div>
          <strong>Mehr Zeit mit der Dauerfristverlängerung</strong>
          <div>{dauerfristHinweisText(overview)}</div>
        </div>
        <div className="actions">
          <button type="button" className="btn btn-sm" onClick={onAntrag}>
            Zum Antrag
          </button>
          <button type="button" className="btn btn-sm" disabled={busy} onClick={onAbstellen}>
            Nicht mehr vorschlagen
          </button>
        </div>
      </div>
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
  const { frequency } = overview;

  async function abstellen(abgabeart: Abgabeart) {
    const gelungen = await run(async () => {
      await dismiss({ data: { frequency: abgabeart } });
      await router.invalidate();
    });
    if (gelungen) {
      setNotice({
        tone: "ok",
        text: "Haben schlägt die Dauerfristverlängerung nicht mehr vor. Beantragen kannst du sie weiter unter „Fristen und Zeitraum ändern“.",
        fokus: true,
      });
    }
  }

  return (
    <>
      <NoticeBanner notice={notice} />
      {overview.anbieten && frequency !== "keine" && !kleinunternehmer && !overview.unklar && (
        <Vorschlag overview={overview} busy={busy} onAntrag={onAntrag} onAbstellen={() => void abstellen(frequency)} />
      )}
    </>
  );
}
