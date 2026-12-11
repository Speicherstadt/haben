import { isKapitalgesellschaft } from "@haben/core";
import { Link, useRouteContext, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { FUNKTIONEN, MENUEPUNKT_WIRKUNG } from "../lib/bereiche.ts";
import { NAV_GROUPS, type NavGroup, navLinkSichtbar } from "../lib/navigation.ts";
import { useAction } from "../lib/use-action.ts";
import { saveBereicheSetting } from "../server/functions/einrichtung.ts";
import { Icon } from "./Icon.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

/**
 * Einstellungen › Bereiche (#266): die Menüpunkte in den Gruppen der Navigation, je Gruppe ein Schalter für alle, darunter
 * die Funktionen ohne Menüpunkt. Ein Klick speichert sofort, die Navigation zeigt es gleich. Feste Menüpunkte stehen
 * ausgegraut da, damit die Liste der Navigation gleicht; Menüpunkte, die es für die Firma nicht gibt (Pauschalen in der
 * GmbH, SV-Meldeportal ohne Mitarbeiter), fehlen wie dort.
 */
export function BereicheCard({ ausgeblendet }: { ausgeblendet: readonly string[] }) {
  const router = useRouter();
  const { rechtsform, hatMitarbeiter } = useRouteContext({ from: "/_app" });
  const save = useServerFn(saveBereicheSetting);
  const { busy, notice, run } = useAction();
  // Der Haken folgt dem Klick sofort; schlägt das Speichern fehl, gilt wieder der gespeicherte Stand
  const [lokal, setLokal] = useState<readonly string[]>(ausgeblendet);
  useEffect(() => setLokal(ausgeblendet), [ausgeblendet]);

  const kontext = { gesellschaft: isKapitalgesellschaft(rechtsform), gbr: rechtsform === "gbr", hatMitarbeiter };
  // Der Schalter einer Gruppe nimmt auch Menüpunkte mit, die gerade fehlen: ohne Mitarbeiter etwa das SV-Meldeportal
  const gruppen = NAV_GROUPS.map((group) => ({
    ...group,
    links: group.links.filter((link) => navLinkSichtbar(link, kontext)),
    alle: group.links.filter((link) => !link.fest).map((link) => link.to),
  })).filter((group) => group.links.length > 0);

  function speichern(schluessel: readonly string[], sichtbar: boolean, meldung: string) {
    const naechste = sichtbar ? lokal.filter((s) => !schluessel.includes(s)) : [...new Set([...lokal, ...schluessel])].sort();
    setLokal(naechste);
    void run(async () => {
      await save({ data: { ausgeblendet: naechste } });
      await router.invalidate();
    }, meldung).then((ok) => {
      if (!ok) setLokal(ausgeblendet);
    });
  }

  return (
    <section className="card stack" aria-labelledby="bereiche-heading">
      <h2 id="bereiche-heading">Bereiche im Menü</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Was du abhakst, steht im Menü und in der Schnellsuche, samt den Knöpfen, die dorthin führen. Daten, Auswertungen und direkte Links bleiben auch
        ausgeblendet erreichbar. Ausgegraute Menüpunkte braucht jede Buchhaltung, sie stehen immer im Menü.
      </p>
      <div className="bereiche-gruppen">
        {gruppen.map((group) => (
          <MenueGruppe
            key={group.label}
            group={group}
            ausgeblendet={lokal}
            busy={busy}
            umschalten={(link, sichtbar) =>
              speichern([link.to], sichtbar, sichtbar ? `${link.label} steht wieder im Menü.` : `${link.label} ist ausgeblendet.`)
            }
            gruppeUmschalten={(sichtbar) =>
              speichern(group.alle, sichtbar, sichtbar ? `${group.label} steht wieder ganz im Menü.` : `${group.label}: Menüpunkte ausgeblendet.`)
            }
          />
        ))}
      </div>
      <h3 id="bereiche-funktionen" style={{ margin: 0 }}>
        Funktionen
      </h3>
      <ul className="bereiche-liste" aria-labelledby="bereiche-funktionen">
        {FUNKTIONEN.map((funktion) => {
          const hint = `bereich-${funktion.id}-hint`;
          return (
            <li key={funktion.id} className="checkbox-hinted">
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={!lokal.includes(funktion.id)}
                  disabled={busy}
                  aria-describedby={hint}
                  onChange={(e) =>
                    speichern(
                      [funktion.id],
                      e.target.checked,
                      e.target.checked ? `${funktion.label} ist wieder sichtbar.` : `${funktion.label} ist ausgeblendet.`,
                    )
                  }
                />
                <span>{funktion.label}</span>
              </label>
              <span id={hint} className="field-hint">
                {funktion.wirkung}
              </span>
            </li>
          );
        })}
      </ul>
      <NoticeBanner notice={notice} />
      <div className="actions">
        <Link to="/einrichtung" className="btn">
          Fragen erneut durchgehen
        </Link>
      </div>
    </section>
  );
}

type NavLink = NavGroup["links"][number];

/** Eine Gruppe der Navigation: oben der Schalter für alle ausblendbaren Menüpunkte, halb gesetzt, wenn nur ein Teil der gezeigten sichtbar ist */
function MenueGruppe({
  group,
  ausgeblendet,
  busy,
  umschalten,
  gruppeUmschalten,
}: {
  group: NavGroup;
  ausgeblendet: readonly string[];
  busy: boolean;
  umschalten: (link: NavLink, sichtbar: boolean) => void;
  gruppeUmschalten: (sichtbar: boolean) => void;
}) {
  const ausblendbar = group.links.filter((link) => !link.fest).map((link) => link.to);
  const aus = ausblendbar.filter((to) => ausgeblendet.includes(to)).length;
  const kopf = `bereiche-gruppe-${group.label.toLowerCase()}`;
  return (
    <div role="group" aria-labelledby={kopf} className="bereiche-gruppe">
      <label className="checkbox bereiche-gruppe-kopf">
        <input
          type="checkbox"
          checked={aus === 0}
          ref={(el) => {
            if (el) el.indeterminate = aus > 0 && aus < ausblendbar.length;
          }}
          disabled={busy || ausblendbar.length === 0}
          onChange={(e) => gruppeUmschalten(e.target.checked)}
        />
        <span id={kopf}>{group.label}</span>
      </label>
      <ul className="bereiche-liste">
        {group.links.map((link) => {
          const hint = `bereich-${link.to.slice(1).replaceAll("/", "-")}-hint`;
          const wirkung = link.fest ? "Immer im Menü" : MENUEPUNKT_WIRKUNG[link.to];
          return (
            <li key={link.to} className="checkbox-hinted">
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={link.fest || !ausgeblendet.includes(link.to)}
                  disabled={busy || link.fest}
                  aria-describedby={wirkung ? hint : undefined}
                  onChange={(e) => umschalten(link, e.target.checked)}
                />
                <Icon name={link.icon} size={16} />
                <span>{link.label}</span>
              </label>
              {wirkung && (
                <span id={hint} className="field-hint">
                  {wirkung}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
