import { type ReactNode, useId, useState } from "react";
import { useAction } from "../lib/use-action.ts";
import { type ActionMenuItem, MoreActionsMenu } from "./MoreActionsMenu.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { NewTabLink } from "./NewTabLink.tsx";

const DOCS = "https://haben.app/elster-mit-erweiterung.html";

/**
 * Ohne eigene Hersteller-ID: die Werte einer Erklärung oder Voranmeldung in die Zwischenablage, für die Erweiterung,
 * die sie in Mein ELSTER einträgt. Abgeschickt wird dort, von Hand. `load` holt die Werte vom Server. `sperrgrund` sperrt
 * den Knopf und steht als Satz darüber, mit Link dorthin, wo er sich beheben lässt (DESIGN.md › Gesperrte Knöpfe).
 */
export function MeinElsterWerte({
  load,
  label,
  sperrgrund,
  gesperrtDurch,
  menu,
}: {
  load: () => Promise<{ felder: unknown[] }>;
  label: string;
  sperrgrund: ReactNode;
  /** Sperrt den Knopf aus einem Grund, der auf der Seite schon steht: die ID dieses Satzes */
  gesperrtDurch?: string | undefined;
  /** Hauptaktion einer Erklärung: ohne sichtbaren Titel; seltenere Wege der Abgabe stehen hinter dem Pfeil (`split-btn`) */
  menu?: ActionMenuItem[];
}) {
  const { busy, notice, run } = useAction();
  const [copied, setCopied] = useState<number | null>(null);
  const grundId = useId();
  // Steht der Grund schon auf der Seite, wiederholt ihn der Knopf nicht
  const grund = gesperrtDurch ? null : sperrgrund;
  const gesperrt = Boolean(sperrgrund) || Boolean(gesperrtDurch);

  const copy = () =>
    run(async () => {
      const werte = await load();
      await navigator.clipboard.writeText(JSON.stringify(werte));
      setCopied(werte.felder.length);
    });

  const haupt = menu !== undefined && !gesperrt;
  const knopf = (
    <button
      type="button"
      className={haupt ? "btn btn-primary" : "btn"}
      onClick={() => void copy()}
      disabled={busy || gesperrt}
      aria-describedby={grund ? grundId : gesperrtDurch}
    >
      {copied === null ? (menu ? "Für ELSTER kopieren" : "Werte für Mein ELSTER kopieren") : `${copied} Werte kopiert`}
    </button>
  );

  return (
    <section className="card stack" aria-label={`${label} in Mein ELSTER`} style={{ gap: 8 }}>
      <h3 className={menu ? "visually-hidden" : undefined} style={{ margin: 0 }}>
        In Mein ELSTER eintragen
      </h3>
      {menu ? (
        grund && (
          // Zu sehen ist der Grund an den offenen Punkten der Erklärung daneben
          <span id={grundId} className="visually-hidden">
            {grund}
          </span>
        )
      ) : (
        <p id={grundId} className={grund ? "small" : "small muted"} style={{ margin: 0 }}>
          {/* Eine Zeile: gesperrt der Grund, sonst wie es weitergeht */}
          {grund ?? (
            <>
              Werte kopieren, in der Erweiterung „Haben für Mein ELSTER“ einfügen, dort prüfen und absenden. <NewTabLink href={DOCS}>Anleitung</NewTabLink>
            </>
          )}
        </p>
      )}
      <div className="actions">
        {menu && menu.length > 0 ? (
          <div className="split-btn">
            {knopf}
            <MoreActionsMenu label="Andere Wege der Abgabe" icon="chevron-down" primary={haupt} items={menu} />
          </div>
        ) : (
          knopf
        )}
      </div>
      <NoticeBanner notice={notice} />
      {menu && copied !== null && (
        <p className="small muted" role="status" style={{ margin: 0 }}>
          Jetzt in Mein ELSTER einfügen. <NewTabLink href={DOCS}>Anleitung</NewTabLink>
        </p>
      )}
    </section>
  );
}
