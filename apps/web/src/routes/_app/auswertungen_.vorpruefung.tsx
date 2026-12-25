import { periodKey, periodLabel } from "@haben/core";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { z } from "zod/mini";
import { Icon } from "../../components/Icon.tsx";
import { ZeitraumAuswahl, Zeitraumwahl } from "../../components/Zeitraumwahl.tsx";
import { formatLongDate } from "../../lib/format.ts";
import { siehtSeite } from "../../lib/rollen.ts";
import { tabTitel } from "../../lib/tab-titel.ts";
import { monatswahl, vorpruefungMonat } from "../../lib/vorpruefung-monat.ts";
import { VORPRUEFUNG_ZIEL_NAME, vorpruefungZiel } from "../../lib/vorpruefung-ziel.ts";
import { getMonatsVorpruefung } from "../../server/functions/vorpruefung.ts";
import type { MonatsVorpruefung } from "../../server/modules/auswertungen/index.ts";

/*
 * Auswertungen › Vorprüfung (#4061): dieselben Hinweise wie an der Voranmeldung, je Monat und auch ohne Voranmeldung. Was
 * erledigt ist, steht mit Haken darunter.
 */

export const Route = createFileRoute("/_app/auswertungen_/vorpruefung")({
  validateSearch: z.object({ monat: z.optional(z.string()) }),
  loaderDeps: ({ search: { monat } }) => ({ monat }),
  loader: ({ deps }) => getMonatsVorpruefung({ data: vorpruefungMonat(deps.monat) }),
  head: () => ({ meta: [{ title: tabTitel("Vorprüfung") }] }),
  component: VorpruefungPage,
});

type Hinweis = MonatsVorpruefung["hinweise"][number];

const BEREICHE: { name: string; links: Hinweis["link"][] }[] = [
  { name: "Bankumsätze abgerufen und zugeordnet", links: ["/bank"] },
  { name: "Belege gebucht", links: ["/belege", "/dauerbelege"] },
  { name: "Rechnungen festgeschrieben", links: ["/rechnungen", "/rechnungen/wiederkehrend"] },
  { name: "Buchungen stimmen", links: ["/konten", "/buchungen"] },
];

function VorpruefungPage() {
  const data = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  const name = periodLabel(data.monat);
  const { voranmeldung, hinweise } = data;
  const erledigt = BEREICHE.filter((b) => !hinweise.some((h) => b.links.includes(h.link))).map((b) => b.name);
  if (voranmeldung?.stand === "abgegeben") erledigt.push(`Voranmeldung ${voranmeldung.bezeichnung} abgegeben`);
  const vollstaendig = hinweise.length === 0 && voranmeldung?.stand !== "offen";
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">
            <Link to="/auswertungen">Auswertungen</Link> › Vorprüfung
          </div>
          <h1>{name}</h1>
        </div>
        <div className="actions">
          <Monatswahl monat={data.monat} />
        </div>
      </div>
      {vollstaendig ? (
        <div className="banner banner-ok" role="status">
          <Icon name="check" />
          <span>{data.laeuft ? `${name} läuft noch, bisher ist nichts offen.` : `${name} ist vollständig.`}</span>
        </div>
      ) : (
        <section className="card">
          <h2>Noch zu erledigen</h2>
          <div>
            {" "}
            {hinweise.map((h) => (
              <HinweisZeile key={h.text} hinweis={h} data={data} rolle={user.role} />
            ))}
            {voranmeldung?.stand === "offen" && <VoranmeldungZeile voranmeldung={voranmeldung} rolle={user.role} />}
          </div>{" "}
        </section>
      )}
      {erledigt.length > 0 && (
        <section className="card">
          <h2>Erledigt</h2>
          <ul className="vorpruefung-erledigt">
            {erledigt.map((text) => (
              <li key={text}>
                <Icon name="check" size={16} />
                {text}
              </li>
            ))}
          </ul>
        </section>
      )}
      {voranmeldung?.stand === "laeuft" && (
        <p className="small muted" style={{ margin: 0 }}>
          Die Voranmeldung {voranmeldung.bezeichnung} ist erst nach Ablauf des Zeitraums fällig, am {formatLongDate(voranmeldung.faellig)}.
        </p>
      )}
    </>
  );
}

function Monatswahl({ monat }: { monat: MonatsVorpruefung["monat"] }) {
  const navigate = useNavigate();
  const { optionen, zurueck, vor } = monatswahl(monat);
  const link = (schritt: typeof vor) =>
    schritt && { label: schritt.label, link: { to: "/auswertungen/vorpruefung" as const, search: { monat: schritt.monat } } };
  return (
    <Zeitraumwahl label="Monat wählen" zurueck={link(zurueck)} vor={link(vor)}>
      <ZeitraumAuswahl
        label="Monat"
        wert={periodKey(monat)}
        optionen={optionen}
        onWahl={(key) => void navigate({ to: "/auswertungen/vorpruefung", search: { monat: key } })}
      />
    </Zeitraumwahl>
  );
}

const PUNKT = { warn: "var(--warn-dot)", info: "var(--info-ink)" };

function HinweisZeile({ hinweis, data, rolle }: { hinweis: Hinweis; data: MonatsVorpruefung; rolle: string }) {
  const inhalt = (
    <>
      <span className="todo-dot" style={{ background: PUNKT[hinweis.tone] }} />
      <span className="todo-body">{hinweis.text}</span>
    </>
  );
  // Die Steuerberatung sieht die Bank nicht und unter Rechnungen keine Entwürfe
  const erreichbar = siehtSeite(rolle, hinweis.link) && !(rolle === "steuerberatung" && hinweis.link === "/rechnungen");
  if (!erreichbar) return <div className="todo">{inhalt}</div>;
  return (
    <Link {...vorpruefungZiel(hinweis, data.monat)} className="todo">
      {inhalt}
      <span className="todo-action">{VORPRUEFUNG_ZIEL_NAME[hinweis.link]}</span>
    </Link>
  );
}

function VoranmeldungZeile({ voranmeldung, rolle }: { voranmeldung: NonNullable<MonatsVorpruefung["voranmeldung"]>; rolle: string }) {
  const inhalt = (
    <>
      <span className="todo-dot" style={{ background: PUNKT.warn }} />
      <span className="todo-body">
        Voranmeldung {voranmeldung.bezeichnung} ist noch nicht abgegeben, fällig am {formatLongDate(voranmeldung.faellig)}.
      </span>
    </>
  );
  if (!siehtSeite(rolle, `/umsatzsteuer/${voranmeldung.key}`)) return <div className="todo">{inhalt}</div>;
  return (
    <Link to="/umsatzsteuer/$zeitraum" params={{ zeitraum: voranmeldung.key }} className="todo">
      {inhalt}
      <span className="todo-action">Zur Voranmeldung</span>
    </Link>
  );
}
