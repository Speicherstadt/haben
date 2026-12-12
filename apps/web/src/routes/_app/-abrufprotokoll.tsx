import { Link, useLocation } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type RefObject } from "react";
import { EinklappAbschnitt } from "../../components/firma/EinklappAbschnitt.tsx";
import { Field } from "../../components/Field.tsx";
import { FilterLeiste, zaehlerText } from "../../components/ListenFilter.tsx";
import { Select } from "../../components/Select.tsx";
import { Status } from "../../components/Status.tsx";
import { ZeitraumPicker } from "../../components/ZeitraumPicker.tsx";
import {
  ABRUF_ANBIETER,
  ABRUF_ERGEBNISSE,
  AMAZON_REPORT_LABEL,
  ANBIETER_LABEL,
  AUSLOESER_LABEL,
  ERGEBNIS_LABEL,
  ERGEBNIS_TON,
  neueText,
  type AbrufAnbieter,
  type AbrufBezug,
  type AbrufErgebnis,
} from "../../lib/abrufprotokoll.ts";
import { formatDate, formatDateTime } from "../../lib/format.ts";
import type { ListenZeitraum } from "../../lib/listen-zeitraum.ts";
import { getAbrufprotokoll } from "../../server/functions/abrufprotokoll.ts";

/** Erste Seite und Filter stehen in der Komponente; „Mehr anzeigen“ lädt ältere Läufe über `before` nach */
const ERSTE_SEITE = 25;
const NAECHSTE_SEITE = 50;

type Lauf = Awaited<ReturnType<typeof getAbrufprotokoll>>["eintraege"][number];

/**
 * Abrufprotokoll (#2874): je Lauf eine aufklappbare Zeile mit Zeitpunkt, Anbieter, Auslöser, Ergebnis und Zahl der neuen
 * Transaktionen bzw. Kurse. Zugeklappt bleibt der Verlauf selten Gebrauchtes; der letzte Lauf steht in der Überschrift.
 */
export function AbrufprotokollAbschnitt({ protokoll }: { protokoll: Awaited<ReturnType<typeof getAbrufprotokoll>> }) {
  const laden = useServerFn(getAbrufprotokoll);
  const liste = useRef<HTMLDivElement>(null);
  const [offen, setOffen] = useState(false);
  const [anbieter, setAnbieter] = useState<AbrufAnbieter | undefined>();
  const [ergebnis, setErgebnis] = useState<AbrufErgebnis | undefined>();
  const [zeitraum, setZeitraum] = useState<ListenZeitraum>({});
  const [eintraege, setEintraege] = useState(protokoll.eintraege);
  const [gesamt, setGesamt] = useState(protokoll.gesamt);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const anker = useLocation({ select: (l) => l.hash });
  useEffect(() => {
    if (anker === "abrufprotokoll") setOffen(true);
  }, [anker]);
  // Nach einem Abruf lädt die Seite neu; die frische erste Seite ersetzt den Stand, ein Filter beginnt wieder oben
  useEffect(() => {
    setAnbieter(undefined);
    setErgebnis(undefined);
    setZeitraum({});
    setEintraege(protokoll.eintraege);
    setGesamt(protokoll.gesamt);
    liste.current?.scrollTo({ top: 0 });
  }, [protokoll]);

  const kurz = protokoll.letzter
    ? `Letzter Lauf: ${formatDateTime(protokoll.letzter.gestartetAm)} · ${ERGEBNIS_LABEL[protokoll.letzter.ergebnis]}`
    : "Noch keine Läufe";

  async function ladenSeite(werte: { anbieter?: AbrufAnbieter; ergebnis?: AbrufErgebnis; von?: string; bis?: string; before?: number }) {
    setBusy(true);
    setFehler(null);
    try {
      const seite = await laden({
        data: {
          anbieter: werte.anbieter,
          ergebnis: werte.ergebnis,
          von: werte.von,
          bis: werte.bis,
          before: werte.before,
          limit: werte.before ? NAECHSTE_SEITE : ERSTE_SEITE,
        },
      });
      if (werte.before) setEintraege((alt) => [...alt, ...seite.eintraege]);
      else {
        setEintraege(seite.eintraege);
        liste.current?.scrollTo({ top: 0 });
      }
      setGesamt(seite.gesamt);
    } catch {
      setFehler("Das Abrufprotokoll konnte nicht geladen werden.");
    } finally {
      setBusy(false);
    }
  }

  const filtern = (naechsterAnbieter: AbrufAnbieter | undefined, naechstesErgebnis: AbrufErgebnis | undefined) => {
    setAnbieter(naechsterAnbieter);
    setErgebnis(naechstesErgebnis);
    void ladenSeite({ anbieter: naechsterAnbieter, ergebnis: naechstesErgebnis, von: zeitraum.von, bis: zeitraum.bis });
  };
  const waehleZeitraum = (neu: ListenZeitraum) => {
    setZeitraum(neu);
    void ladenSeite({ anbieter, ergebnis, von: neu.von, bis: neu.bis });
  };
  const zuruecksetzen = () => {
    setAnbieter(undefined);
    setErgebnis(undefined);
    setZeitraum({});
    void ladenSeite({});
  };
  const mehr = () => void ladenSeite({ anbieter, ergebnis, von: zeitraum.von, bis: zeitraum.bis, before: eintraege.at(-1)?.id });

  return (
    <div className="card verbindungen-weitere">
      <EinklappAbschnitt id="abrufprotokoll" titel="Abrufprotokoll" kurz={kurz} offen={offen} onOffen={setOffen} ebene={2}>
        <AbrufprotokollFilter
          anbieter={anbieter}
          ergebnis={ergebnis}
          zeitraum={zeitraum}
          busy={busy}
          gezeigt={eintraege.length}
          gesamt={gesamt}
          onAnbieter={(wert) => filtern(wert, ergebnis)}
          onErgebnis={(wert) => filtern(anbieter, wert)}
          onZeitraum={waehleZeitraum}
        />
        <AbrufprotokollInhalt
          eintraege={eintraege}
          gesamt={gesamt}
          busy={busy}
          fehler={fehler}
          gefiltert={Boolean(anbieter || ergebnis || zeitraum.von || zeitraum.bis)}
          liste={liste}
          onReset={zuruecksetzen}
          onMehr={mehr}
        />
      </EinklappAbschnitt>
    </div>
  );
}

function AbrufprotokollFilter({
  anbieter,
  ergebnis,
  zeitraum,
  busy,
  gezeigt,
  gesamt,
  onAnbieter,
  onErgebnis,
  onZeitraum,
}: {
  anbieter: AbrufAnbieter | undefined;
  ergebnis: AbrufErgebnis | undefined;
  zeitraum: ListenZeitraum;
  busy: boolean;
  gezeigt: number;
  gesamt: number;
  onAnbieter: (wert: AbrufAnbieter | undefined) => void;
  onErgebnis: (wert: AbrufErgebnis | undefined) => void;
  onZeitraum: (zeitraum: ListenZeitraum) => void;
}) {
  return (
    <FilterLeiste label="Abrufprotokoll filtern" zaehler={zaehlerText(gezeigt, gesamt, ["Lauf", "Läufe", "Läufen"])}>
      <ZeitraumPicker zeitraum={zeitraum} onChange={onZeitraum} />
      <Field label="Anbieter" hideLabel>
        {(control) => (
          <Select
            {...control}
            value={anbieter ?? ""}
            disabled={busy}
            onChange={(wert) => onAnbieter((wert || undefined) as AbrufAnbieter | undefined)}
            options={[{ value: "", label: "Alle Anbieter" }, ...ABRUF_ANBIETER.map((wert) => ({ value: wert, label: ANBIETER_LABEL[wert] }))]}
          />
        )}
      </Field>
      <Field label="Ergebnis" hideLabel>
        {(control) => (
          <Select
            {...control}
            value={ergebnis ?? ""}
            disabled={busy}
            onChange={(wert) => onErgebnis((wert || undefined) as AbrufErgebnis | undefined)}
            options={[{ value: "", label: "Alle Ergebnisse" }, ...ABRUF_ERGEBNISSE.map((wert) => ({ value: wert, label: ERGEBNIS_LABEL[wert] }))]}
          />
        )}
      </Field>
    </FilterLeiste>
  );
}

function AbrufprotokollInhalt({
  eintraege,
  gesamt,
  busy,
  fehler,
  gefiltert,
  liste,
  onReset,
  onMehr,
}: {
  eintraege: Lauf[];
  gesamt: number;
  busy: boolean;
  fehler: string | null;
  gefiltert: boolean;
  liste: RefObject<HTMLDivElement | null>;
  onReset: () => void;
  onMehr: () => void;
}) {
  return (
    <>
      {fehler && (
        <p className="banner banner-danger" role="status">
          {fehler}
        </p>
      )}
      {eintraege.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>
          {gefiltert ? "Keine Läufe für diesen Filter." : "Noch keine Abrufe. Der nächste Lauf erscheint hier."}
          {gefiltert && (
            <>
              {" "}
              <button type="button" className="link-button" disabled={busy} onClick={onReset}>
                Filter zurücksetzen
              </button>
            </>
          )}
        </p>
      ) : (
        <div
          ref={liste}
          className="abrufprotokoll-liste"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Der Bereich rollt und nimmt dafür den Fokus an (WCAG 2.1.1)
          tabIndex={0}
          role="region"
          aria-label="Abrufe"
        >
          {eintraege.map((lauf) => (
            <AbrufprotokollZeile key={lauf.id} lauf={lauf} />
          ))}
        </div>
      )}
      {eintraege.length < gesamt && (
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={onMehr}>
          Mehr anzeigen
        </button>
      )}
    </>
  );
}

function protokollZeitraum(von: string | null, bis: string | null): string | null {
  if (!von && !bis) return null;
  return [von ? formatDate(von) : null, bis ? formatDate(bis) : null].filter(Boolean).join("–");
}

function protokollUmsaetze(n: number): string {
  return n === 0 ? "keine neuen Transaktionen" : `${n.toLocaleString("de-DE")} ${n === 1 ? "neue Transaktion" : "neue Transaktionen"}`;
}

function AbrufprotokollZeile({ lauf }: { lauf: Lauf }) {
  const verbindung = lauf.verbindungName && lauf.verbindungName !== ANBIETER_LABEL[lauf.anbieter] ? ` · ${lauf.verbindungName}` : "";
  return (
    <details className="history-row abrufprotokoll-zeile" style={{ display: "block" }}>
      <summary>
        <span className="abrufprotokoll-zeit">{formatDateTime(lauf.gestartetAm)}</span>
        <span>
          {ANBIETER_LABEL[lauf.anbieter]}
          {verbindung}
        </span>
        <span className="small muted">{AUSLOESER_LABEL[lauf.ausloeser]}</span>
        <Status tone={ERGEBNIS_TON[lauf.ergebnis]} inline emphasis={lauf.ergebnis === "fehler" ? "urgent" : undefined}>
          {ERGEBNIS_LABEL[lauf.ergebnis]}
        </Status>
        <span className="small muted">{neueText(lauf.anbieter, lauf.neueUmsaetze, lauf.neueKurse, lauf.geaenderteKurse)}</span>
      </summary>
      {lauf.meldung && <p className="small abrufprotokoll-meldung">{lauf.meldung}</p>}
      {lauf.bezug.length > 0 && (
        <ul className="abrufprotokoll-bezug">
          {lauf.bezug.map((bezug, index) => (
            <BezugZeile key={`${bezug.art}-${index}`} bezug={bezug} />
          ))}
        </ul>
      )}
    </details>
  );
}

function BezugZeile({ bezug }: { bezug: AbrufBezug }) {
  if (bezug.art === "konto") {
    const zeitraum = protokollZeitraum(bezug.von, bezug.bis);
    return (
      <li>
        {bezug.kontoName}
        {zeitraum ? ` · ${zeitraum}` : ""} · {protokollUmsaetze(bezug.neu)}{" "}
        <Link to="/bank" search={{ konto: bezug.kontoId, von: bezug.von ?? undefined, bis: bezug.bis ?? undefined, filter: "alle" }}>
          Umsätze ansehen
        </Link>
      </li>
    );
  }
  const zeitraum = protokollZeitraum(bezug.von, bezug.bis);
  return (
    <li>
      {bezug.marketplace ?? "Amazon"} · {AMAZON_REPORT_LABEL[bezug.ergebnis] ?? bezug.ergebnis}
      {zeitraum ? ` · ${zeitraum}` : ""}
      {bezug.kontoId && (
        <>
          {" "}
          <Link to="/bank" search={{ konto: bezug.kontoId, von: bezug.von ?? undefined, bis: bezug.bis ?? undefined, filter: "alle" }}>
            Umsätze ansehen
          </Link>
        </>
      )}
    </li>
  );
}
