import { formatEuro } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import type { Entwurf, Freigabe, LaufDaten, zusammen } from "../lib/freigabe.ts";
import { ZAHLUNGSART } from "./invoice-editor-abschnitte.ts";
import type { Fortschritt } from "./use-freigabe.ts";

/* Bausteine der Seite „Entwürfe freigeben“ (#2638) */

/** Kunde als Link auf den Entwurf oder die Rechnung, darunter die Kennung oder die Nummer */
function RechnungLink({ id, kunde, zeile }: { id: string; kunde: string; zeile: string }) {
  return (
    <div>
      <Link to="/rechnungen/$id" params={{ id }}>
        {kunde || "Ohne Kunde"}
      </Link>
      <span className="small muted mono" style={{ display: "block" }}>
        {zeile}
      </span>
    </div>
  );
}

/** Balken mit Zahl und „Anhalten“; bekommt den Fokus, weil die Auswahl solange weicht. Angesagt wird nur, was läuft, nicht jeder Schritt */
export function FreigabeFortschritt({ stand: { text, fertig, gesamt }, onAnhalten }: { stand: Fortschritt; onAnhalten: () => void }) {
  const karte = useRef<HTMLElement>(null);
  useEffect(() => karte.current?.focus(), []);
  return (
    <section ref={karte} tabIndex={-1} className="card freigabe-fortschritt" aria-label="Fortschritt">
      <div className="actions" style={{ alignItems: "center" }}>
        <span role="status">{text} …</span>
        <span className="small muted amount">
          {fertig} von {gesamt}
        </span>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn" onClick={onAnhalten}>
          Anhalten
        </button>
      </div>
      <progress value={fertig} max={gesamt} aria-label={text} />
      <p className="small muted" style={{ margin: 0 }}>
        Lass die Seite offen. Was schon festgeschrieben ist, bleibt es auch, wenn du anhältst.
      </p>
    </section>
  );
}

/** Rechnungen mit einem Grund daneben: ausgeschlossene Entwürfe, gescheiterte Freigaben, fehlende E-Mails */
export function FreigabeGruende({ zeilen }: { zeilen: readonly { id: string; kunde: string; zeile: string; grund: string }[] }) {
  return (
    <div className="table">
      <div className="table-row head freigabe-grund">
        <div>Rechnung</div>
        <div>Grund</div>
      </div>
      {zeilen.map((z) => (
        <div key={z.id} className="table-row freigabe-grund">
          <RechnungLink {...z} />
          <div className="small">{z.grund}</div>
        </div>
      ))}
    </div>
  );
}

/** Die wählbaren Entwürfe mit ihren Beträgen */
export function FreigabeTabelle({
  entwuerfe,
  gewaehlt,
  onAlle,
  onUmschalten,
}: {
  entwuerfe: readonly Entwurf[];
  gewaehlt: ReadonlySet<string>;
  onAlle: () => void;
  onUmschalten: (id: string) => void;
}) {
  return (
    <div className="table">
      <div className="table-row head freigabe-zeile">
        <input type="checkbox" aria-label="Alle auswählen" checked={gewaehlt.size === entwuerfe.length} onChange={onAlle} />
        <div>Kunde</div>
        <div>Zahlungsart</div>
        <div className="num">Netto</div>
        <div className="num">Steuer</div>
        <div className="num">Brutto</div>
      </div>
      {entwuerfe.map((e) => (
        <div key={e.id} className="table-row freigabe-zeile">
          <input type="checkbox" aria-label={`${e.kunde}, ${e.kennung} auswählen`} checked={gewaehlt.has(e.id)} onChange={() => onUmschalten(e.id)} />
          <RechnungLink id={e.id} kunde={e.kunde} zeile={e.kennung} />
          <div className="small">{ZAHLUNGSART[e.zahlungsart]}</div>
          <div className="num">{formatEuro(e.net)}</div>
          <div className="num">{formatEuro(e.tax)}</div>
          <div className="num">{formatEuro(e.gross)}</div>
        </div>
      ))}
    </div>
  );
}

/** Summen der Auswahl über der Tabelle */
export function FreigabeSumme({ summe }: { summe: ReturnType<typeof zusammen> }) {
  const werte = [
    ["Rechnungen", String(summe.anzahl)],
    ["Netto", formatEuro(summe.net)],
    ["Umsatzsteuer", formatEuro(summe.tax)],
    ["Brutto", formatEuro(summe.gross)],
    ["Zahlungsarten", summe.zahlungsarten || "–"],
  ];
  return (
    <dl className="freigabe-summe" aria-label="Auswahl">
      {werte.map(([name, wert]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd className={name === "Zahlungsarten" ? undefined : "amount"}>{wert}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Zeilen für das Ergebnis: Entwürfe, die offen geblieben sind; gescheiterte E-Mails stehen in der Karte darunter */
export const offeneZeilen = (ergebnis: readonly (Freigabe & { kunde: string; kennung: string })[]) =>
  ergebnis.flatMap((e) => (e.fehler ? [{ id: e.id, kunde: e.kunde, zeile: e.kennung, grund: e.fehler }] : []));

export const mailZeilen = (ohneMail: LaufDaten["ohneMail"]) =>
  ohneMail.map((r) => ({ id: r.id, kunde: r.kunde, zeile: r.nummer, grund: r.fehler ? `Gescheitert: ${r.fehler}` : "Noch nicht gesendet." }));
