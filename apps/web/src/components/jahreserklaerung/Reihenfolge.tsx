import { formatEuro } from "@haben/core";
import { abgabePille } from "../../lib/elster.ts";
import { Status } from "../Status.tsx";
import type { Data } from "./typen.ts";

/** Stand einer Erklärung: übermittelt, außerhalb abgegeben (mit Betrag), Hinweise */
type Stand = {
  sent: { createdAt: string | Date } | null;
  submitted: { filedOn: string | null; amount?: number | null } | null;
  issues: readonly { tone: string }[];
  verwaltet?: boolean;
  geschuldet?: boolean;
};

/**
 * Stand der Abgabe aus dem ganzen Teil der Daten, damit keine Stelle eine Angabe vergisst: `verwaltet` ist false für die
 * Einkommensteuer, deren Abgabe Haben ohne Vermerk nicht kennt (#869), `geschuldet` false für die Umsatzsteuererklärung
 * eines Kleinunternehmers ab 2024 (§ 18 Abs. 3 UStG)
 */
export function SentPill({ teil }: { teil: Pick<Stand, "sent" | "submitted" | "verwaltet" | "geschuldet"> }) {
  const pille = abgabePille({ sent: teil.sent?.createdAt ?? null, submitted: teil.submitted, verwaltet: teil.verwaltet, geschuldet: teil.geschuldet });
  return (
    <Status tone={pille.ok ? "ok" : undefined} inline>
      {pille.text}
    </Status>
  );
}

type Id = "ust" | "euer" | "est" | "kst" | "gewst";

/** Je Erklärung der Name und ein Halbsatz, woher sie ihre Zahlen hat */
const SCHRITTE: Record<Id, { label: string; woher: string }> = {
  ust: { label: "Umsatzsteuer", woher: "aus den Buchungen, verrechnet mit den gesendeten Voranmeldungen" },
  euer: { label: "Anlage EÜR", woher: "Einnahmen und Ausgaben aus den Buchungen, daraus der Gewinn" },
  est: {
    label: "Einkommensteuer",
    woher: "übernimmt den Gewinn aus der EÜR; Arbeitslohn, Vorsorge, Sonderausgaben, Kinder und Kapitalerträge trägst du ein",
  },
  kst: { label: "Körperschaftsteuer", woher: "aus dem Jahresergebnis, mit Verlustvortrag und den Anteilseignern" },
  gewst: { label: "Gewerbesteuer", woher: "aus dem Gewinn mit Hinzurechnungen; den Hebesatz trägst du beim Jahresabschluss ein" },
};

/**
 * Die Reihenfolge der Seite: im Einzelunternehmen mit EÜR und Einkommensteuer, bei GmbH und UG mit Körperschaft- und
 * Gewerbesteuer (#2115). Die GbR hat keine Einkommensteuer; die Gewinnanteile ihrer Gesellschafter stellt das Finanzamt
 * gesondert fest (§ 180 Abs. 1 Satz 1 Nr. 2 Buchst. a AO), das steht unter Feststellung (#639).
 */
const FOLGE_PERSON = ["ust", "euer", "est"] as const satisfies readonly Id[];
const FOLGE_GBR = ["ust", "euer"] as const satisfies readonly Id[];
const FOLGE_GESELLSCHAFT = ["ust", "kst", "gewst"] as const satisfies readonly Id[];

type Teile = Partial<Record<Id, Stand>>;

const erledigt = (teil: Stand) => Boolean(teil.sent || teil.submitted);

/** Die Erklärungen der Seite in ihrer Reihenfolge mit ihrem Stand, übermittelt oder außerhalb abgegeben (#2174) */
function teileVon(data: Data): { folge: readonly Id[]; teile: Teile } {
  if (data.kapg) return { folge: FOLGE_GESELLSCHAFT, teile: { ust: data.ust, kst: data.kapg.kst, gewst: data.kapg.gewst } };
  if (data.est) return { folge: FOLGE_PERSON, teile: { ust: data.ust, euer: data.euer, est: data.est } };
  return { folge: FOLGE_GBR, teile: { ust: data.ust, euer: data.euer } };
}

/**
 * Die erste Erklärung in der Reihenfolge, die weder übermittelt noch als abgegeben vermerkt ist, und was dort zu tun ist:
 * mit Fehlern in den Hinweisen zuerst diese klären, sonst prüfen und übermitteln. Eine Erklärung, die Haben nicht verwaltet
 * (die Einkommensteuer ohne Vermerk: Haben weiß nicht, ob sie außerhalb abgegeben wurde, #869), ist keine offene Pflicht
 * und wird nie der nächste Schritt; ebenso nicht eine Erklärung, die gar nicht geschuldet ist (die Umsatzsteuererklärung
 * eines Kleinunternehmers ab 2024, § 18 Abs. 3 UStG): ihr Fehlerhinweis lässt sich nicht klären. Null, wenn nichts bleibt.
 */
export function naechsterSchritt(teile: Teile, folge: readonly Id[] = FOLGE_PERSON): { id: Id; text: string } | null {
  const offen = folge.find((id) => {
    const teil = teile[id];
    return teil && !erledigt(teil) && teil.verwaltet !== false && teil.geschuldet !== false;
  });
  if (!offen) return null;
  const blockiert = teile[offen]?.issues.some((i) => i.tone === "fehler");
  const { label } = SCHRITTE[offen];
  if (blockiert) return { id: offen, text: `Hinweise zur ${label} klären` };
  // Die Anlage EÜR der GbR sendet Haben nicht; sie wird in Mein ELSTER abgegeben und hier vermerkt (#639)
  if (folge === FOLGE_GBR && offen === "euer") return { id: offen, text: `${label} in Mein ELSTER abgeben und vermerken` };
  return { id: offen, text: `${label} prüfen und übermitteln` };
}

/**
 * Stand der drei Erklärungen in der Reihenfolge, in der sie anstehen, mit dem nächsten Schritt; die Namen führen zum Abschnitt.
 * Darunter die Abschnitte ohne eigene Erklärung: Belege von ELSTER im Einzelunternehmen, die Angaben der GmbH, der Verlauf.
 */
export function Reihenfolge({ data }: { data: Data }) {
  const { folge, teile } = teileVon(data);
  const schritt = naechsterSchritt(teile, folge);
  const liste = folge.flatMap((id) => {
    const teil = teile[id];
    return teil ? [{ id, teil }] : [];
  });
  const geschuldet = liste.filter(({ teil }) => teil.geschuldet !== false);
  return (
    <section className="card" aria-label="Reihenfolge der Erklärungen" style={{ gap: 12 }}>
      <ol className="reihenfolge">
        {liste.map(({ id, teil }) => {
          const betrag = teil.submitted?.amount;
          return (
            <li key={id}>
              <div className="reihenfolge-zeile">
                <span className="reihenfolge-text">
                  <a href={`#${id}`}>{SCHRITTE[id].label}</a>
                  <span className="small muted">{SCHRITTE[id].woher}</span>
                </span>
                <SentPill teil={teil} />
                {betrag !== null && betrag !== undefined && <span className="num">{formatEuro(betrag)}</span>}
              </div>
            </li>
          );
        })}
      </ol>
      <p style={{ margin: 0 }}>
        {schritt ? (
          <>
            <strong>Nächster Schritt:</strong> <a href={`#${schritt.id}`}>{schritt.text}</a>
          </>
        ) : geschuldet.every(({ teil }) => erledigt(teil)) ? (
          <>
            <strong>{`Alle ${geschuldet.length === liste.length && liste.length === 3 ? "drei " : ""}Erklärungen sind abgegeben.`}</strong>
            {data.gbr && " Die Feststellungserklärung gibst du in Mein ELSTER ab; Haben führt sie nicht als Pflicht."}
          </>
        ) : (
          <>
            <strong>Nächster Schritt:</strong> keiner, den Haben kennt. Die Einkommensteuer gilt erst mit Übermittlung oder Vermerk als abgegeben.
          </>
        )}
      </p>
      <p className="small muted" style={{ margin: 0 }}>
        {data.kapg ? (
          <>
            Weiter unten: <a href="#kapg-angaben">Angaben</a>, <a href="#verlauf">Verlauf</a>
          </>
        ) : data.gbr ? (
          <>
            Weiter unten: <a href="#feststellung">Feststellung</a>, <a href="#verlauf">Verlauf</a>
          </>
        ) : (
          <>
            Weiter unten: <a href="#vast">Belege von ELSTER</a>, <a href="#verlauf">Verlauf</a>
          </>
        )}
      </p>
    </section>
  );
}
