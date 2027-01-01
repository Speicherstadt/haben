import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BUILTIN_LAYOUTS,
  eingebautesLayout,
  LAYOUT_DOCUMENT_LABELS,
  LAYOUT_DOCUMENT_TYPES,
  type LayoutDocumentType,
  type LayoutRef,
  type LetterheadDesign,
} from "@haben/core";
import { eigenesAlsWahl, type WaehlbaresLayout } from "../lib/eigenes-layout.ts";
import { meldungMitFokus } from "../lib/fokus-woanders.ts";
import { useAction } from "../lib/use-action.ts";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import { fehlendeSchriftenText } from "../lib/schriften-meldungen.ts";
import { type LoadedSheet, type SheetRenderer, useRenderedSheet } from "../lib/use-rendered-sheet.ts";
import { assignLayoutToAllFn, renderLayoutMuster } from "../server/functions/layouts.ts";
import { saveLetterheadDesign } from "../server/functions/logo.ts";
import { useMarkenprofil } from "./markenprofil-kontext.ts";
import { GESPEICHERT, LayoutZuordnung } from "./LayoutZuordnung.tsx";
import { LayoutOptionFields } from "./LayoutOptionFields.tsx";
import type { LayoutRow } from "./LayoutsCard.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

/*
 * Musteransicht der Layouts (#2057): Statt der Auswahl im Feld stehen die Layouts als Kacheln, je ein echtes Blatt mit
 * einer erfundenen Rechnung (Beispieldaten) im Briefkopf der Gestaltung, gesetzt vom Server. „Verwenden“ merkt vor,
 * gespeichert wird erst mit „Übernehmen“; „Verwerfen“ nimmt alles zurück.
 */

interface Muster {
  ref: LayoutRef;
  name: string;
  /** Nur eigene Layouts: für welche Belege sie geschrieben sind */
  art?: "beleg" | "mahnung";
}

/** Neu gewählt oder verändert, noch nicht gespeichert */
interface Entwurf {
  /** Neues Layout für alle Belegarten, zu denen es passt; null = nur Optionen ändern */
  ref: LayoutRef | null;
  /** Optionen je Layout: das Muster zeigt sie sofort, gespeichert wird mit „Übernehmen“ */
  optionen: LetterheadDesign["layoutOptions"];
}

/** Kurze Namen der Belegarten für die Marke „Aktuell“ auf der Kachel */
const KURZ: Record<LayoutDocumentType, string> = {
  rechnung: "Rechnung",
  angebot: "Angebot",
  auftragsbestaetigung: "Bestätigung",
  lieferschein: "Lieferschein",
  mahnung: "Mahnung",
};

const refValue = (ref: LayoutRef) => `${ref.kind}:${ref.id}`;

const untertitel = (muster: Muster): string => (muster.ref.kind === "eingebaut" ? "Eingebaut" : muster.art === "mahnung" ? "Nur Mahnungen" : "Nur Belege");

/** Die Layouts, deren Optionen die Auswahl zeigt: das neu gewählte, sonst jedes zugeordnete mit Optionen, etwa ein eigenes für Belege und Klar für Mahnungen */
function betrachteteLayouts(design: LetterheadDesign, layouts: LayoutRow[], entwurf: Entwurf | null): WaehlbaresLayout[] {
  const refs = entwurf?.ref ? [entwurf.ref] : LAYOUT_DOCUMENT_TYPES.map((type) => design.layouts[type]);
  const einmal = [...new Map(refs.map((ref) => [refValue(ref), ref])).values()];
  return einmal
    .map((ref) => (ref.kind === "eingebaut" ? eingebautesLayout(ref.id) : eigenesAlsWahl(layouts.find(({ id }) => id === ref.id))))
    .filter((layout) => layout !== undefined)
    .filter((layout) => layout.optionen.length > 0);
}

export function LayoutMusterWahl({
  design,
  layouts,
  logo,
  background,
}: {
  design: LetterheadDesign;
  layouts: LayoutRow[];
  /** sha256 des Logos und des Briefpapiers; Änderungen setzen die Muster neu */
  logo: string | null;
  background: string | null;
}) {
  const router = useRouter();
  const assignAll = useServerFn(assignLayoutToAllFn);
  const save = useServerFn(saveLetterheadDesign);
  const profil = useMarkenprofil();
  const { busy, notice, setNotice, run } = useAction();
  const muster: Muster[] = [
    ...BUILTIN_LAYOUTS.map(({ kind, id, name }) => ({ ref: { kind, id }, name })),
    ...layouts.map(({ id, name, art }) => ({ ref: { kind: "eigen" as const, id }, name, art })),
  ];
  const [entwurf, setEntwurf] = useState<Entwurf | null>(null);
  // Die Zeile mit „Verwerfen“ und „Übernehmen“ verschwindet mit dem Entwurf, der Fokus geht dann auf die Meldung
  const zeile = useRef<HTMLDivElement>(null);
  useFokusNachSperre(busy);
  // Das Blatt soll neu gesetzt werden, wenn die Gestaltung, das Logo, das Briefpapier oder ein eigenes Layout sich ändert
  const revision = JSON.stringify([profil, logo, background, design, layouts.map(({ id, updatedAt }) => [id, String(updatedAt)])]);
  // Welche Kachel „Aktuell“ trägt: ein Layout kann für mehrere Belegarten gelten
  const zugeordnet = new Map<string, LayoutDocumentType[]>();
  for (const type of LAYOUT_DOCUMENT_TYPES) {
    const wert = refValue(design.layouts[type]);
    zugeordnet.set(wert, [...(zugeordnet.get(wert) ?? []), type]);
  }

  /** Optionen, die ein Muster zeigt: die des Entwurfs, solange sie verändert sind, sonst die gespeicherten */
  const optionen = entwurf?.optionen ?? design.layoutOptions;

  /** Ein neuer Entwurf nimmt die Meldung zum vorigen weg */
  const vormerken = (naechster: (stand: Entwurf | null) => Entwurf) => {
    setEntwurf(naechster);
    setNotice(null);
  };

  const waehlen = (ref: LayoutRef) => vormerken((stand) => ({ ref, optionen: stand?.optionen ?? design.layoutOptions }));

  const aendern = (layoutOptions: LetterheadDesign["layoutOptions"]) => vormerken((stand) => ({ ref: stand?.ref ?? null, optionen: layoutOptions }));

  const verwerfen = () => {
    setNotice(meldungMitFokus("Verworfen. Es gilt weiter, was gespeichert ist.", zeile.current));
    setEntwurf(null);
  };

  const senden = async () => {
    if (!entwurf) return;
    let ohne: string[] = [];
    const weg = zeile.current;
    const ok = await run(async () => {
      if (entwurf.ref) {
        const { types } = await assignAll({ data: { ref: entwurf.ref, profil } });
        ohne = LAYOUT_DOCUMENT_TYPES.filter((type) => !types.includes(type)).map((type) => LAYOUT_DOCUMENT_LABELS[type]);
      }
      await save({ data: { layoutOptions: entwurf.optionen, profil } });
      // sync: Ohne Entwurf gilt sofort der neue Stand; sonst stünden kurz die Optionen der alten Layouts da, und die Seite spränge
      await router.invalidate({ sync: true });
      setEntwurf(null);
    });
    if (!ok) return;
    const text = ohne.length === 0 ? GESPEICHERT : `Gespeichert, außer für ${ohne.join(", ")}: Dort passt das Layout nicht, es bleibt beim bisherigen.`;
    const meldung = meldungMitFokus(text, weg);
    // Was nicht gespeichert ist, kommt auch dann ins Bild, wenn man schon woanders ist
    setNotice(ohne.length === 0 ? meldung : { ...meldung, ruhig: undefined });
  };

  return (
    <>
      <p className="small muted" style={{ margin: "16px 0 0" }}>
        Alle Layouts als Blatt mit einer erfundenen Rechnung im Briefkopf deiner Gestaltung. Ein Klick auf das Blatt macht es groß.
      </p>
      <ul className="layout-kacheln">
        {muster.map((ein) => (
          <MusterKachel
            key={refValue(ein.ref)}
            render={renderLayoutMuster}
            muster={ein}
            revision={revision}
            optionen={optionen[ein.ref.id]}
            aktuell={zugeordnet.get(refValue(ein.ref)) ?? []}
            gewaehlt={entwurf?.ref != null && refValue(entwurf.ref) === refValue(ein.ref)}
            onWaehlen={() => waehlen(ein.ref)}
            busy={busy}
          />
        ))}
      </ul>
      <OptionenJeLayout
        betrachtet={betrachteteLayouts(design, layouts, entwurf)}
        design={{ ...design, layoutOptions: optionen }}
        disabled={busy}
        onChange={aendern}
      />
      <LayoutZuordnung design={design} layouts={layouts} />
      {entwurf && (
        <div ref={zeile} className="actions layout-muster-entwurf">
          <p className="small muted" style={{ margin: 0 }}>
            Angesehen und verändert, noch nicht gespeichert.
          </p>
          <button type="button" className="btn" disabled={busy} onClick={verwerfen}>
            Verwerfen
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void senden()}>
            Übernehmen
          </button>
        </div>
      )}
      <NoticeBanner notice={notice} />
    </>
  );
}

/**
 * Je Layout ein Abschnitt mit seinen Optionen. Eigene Komponente, damit die Auswahl je Belegart dahinter ihren Platz
 * behält: Kommt ein Abschnitt dazu, hinge Redact sie sonst neu ein, und sie klappte samt ihrer Meldung zu (docs/architektur.md)
 */
function OptionenJeLayout({
  betrachtet,
  design,
  disabled,
  onChange,
}: {
  betrachtet: WaehlbaresLayout[];
  design: LetterheadDesign;
  disabled: boolean;
  onChange: (layoutOptions: LetterheadDesign["layoutOptions"]) => void;
}) {
  return betrachtet.map((layout) => (
    <section key={layout.id} aria-labelledby={`layout-muster-optionen-${layout.id}`} className="layout-muster-optionen">
      <h3 id={`layout-muster-optionen-${layout.id}`}>{layout.name}</h3>
      <p className="small muted">Gilt für jede Belegart mit diesem Layout; erst mit Übernehmen gespeichert.</p>
      <LayoutOptionFields layout={layout} design={design} disabled={disabled} onChange={onChange} />
    </section>
  ));
}

function MusterKachel({
  render,
  muster,
  revision,
  optionen,
  aktuell,
  gewaehlt,
  onWaehlen,
  busy,
}: {
  render: SheetRenderer<{ ref: LayoutRef; optionen: Record<string, string> | undefined; profil: string | null }>;
  muster: Muster;
  revision: string;
  optionen: Record<string, string> | undefined;
  aktuell: LayoutDocumentType[];
  gewaehlt: boolean;
  onWaehlen: () => void;
  busy: boolean;
}) {
  const profil = useMarkenprofil();
  const { sheet, failure, refresh } = useRenderedSheet(render, { ref: muster.ref, optionen, profil }, revision, true);
  const [gross, setGross] = useState(false);
  const fehlt = sheet && sheet.missingFonts.length > 0 ? fehlendeSchriftenText(sheet.missingFonts) : null;
  return (
    <li className="layout-kachel" aria-current={gewaehlt ? "true" : undefined}>
      {sheet ? (
        <button
          type="button"
          className="layout-kachel-bild"
          aria-label={`Muster ${muster.name} vergrößern`}
          aria-haspopup="dialog"
          onClick={() => setGross(true)}
        >
          <span className="layout-kachel-seite" style={{ aspectRatio: `${sheet.width} / ${sheet.height}` }}>
            <img draggable={false} src={sheet.url} alt="" style={{ height: `${sheet.pages * 100}%`, top: 0 }} />
          </span>
        </button>
      ) : (
        <div className="layout-kachel-seite layout-kachel-wartet" style={{ aspectRatio: "210 / 297" }} role="status">
          {failure ? (
            <>
              <span className="small">{failure}</span>
              <button type="button" className="btn btn-sm" onClick={() => void refresh()}>
                Erneut versuchen
              </button>
            </>
          ) : (
            <span className="small muted">Muster wird gesetzt …</span>
          )}
        </div>
      )}
      <div className="layout-kachel-fuss">
        <strong>{muster.name}</strong>
        <span className="small muted">{untertitel(muster)}</span>
        {aktuell.length > 0 && (
          <span className="small layout-kachel-aktuell">
            Aktuell: {aktuell.length === LAYOUT_DOCUMENT_TYPES.length ? "alle Belegarten" : aktuell.map((type) => KURZ[type]).join(", ")}
          </span>
        )}
        {fehlt && <span className="small layout-kachel-fehlt">{fehlt}</span>}
        <button type="button" className="btn btn-sm" disabled={busy} onClick={onWaehlen}>
          Verwenden
        </button>
      </div>
      {gross && sheet && <MusterDialog muster={muster} sheet={sheet} onClose={() => setGross(false)} />}
    </li>
  );
}

/** Das Muster groß: derselbe Blattausschnitt, modaler Dialog wie die Rückfragen (ConfirmDialog) */
function MusterDialog({ muster, sheet, onClose }: { muster: Muster; sheet: LoadedSheet; onClose: () => void }) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const schliessen = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const ausloeser = document.activeElement;
    dialog.current?.showModal();
    schliessen.current?.focus();
    return () => {
      if (ausloeser instanceof HTMLElement) ausloeser.focus();
    };
  }, []);
  return createPortal(
    <dialog ref={dialog} className="muster-dialog" aria-labelledby={titleId} onClose={onClose}>
      <h2 id={titleId}>{muster.name}</h2>
      <p className="small muted">Muster mit Beispieldaten, im Briefkopf deiner Gestaltung.</p>
      <div className="muster-dialog-blatt" style={{ aspectRatio: `${sheet.width} / ${sheet.height}` }}>
        <img draggable={false} src={sheet.url} alt={`Muster ${muster.name}: erste Seite`} style={{ height: `${sheet.pages * 100}%`, top: 0 }} />
      </div>
      <div className="actions">
        <button ref={schliessen} type="button" className="btn" onClick={() => dialog.current?.close()}>
          Schließen
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
