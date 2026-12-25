import { amountError, formatDecimal, formatEuro, germanDay, parseEuro } from "@haben/core";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useState } from "react";
import { formatDate } from "../lib/format.ts";
import { useAction } from "../lib/use-action.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { getDocumentSettlements, reverseSettlementFn, settleDocumentsFn, settleWithTopUpFn } from "../server/functions/documents.ts";
import { Field } from "./Field.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { DatumFeld } from "./DatumFeld.tsx";

type Daten = Awaited<ReturnType<typeof getDocumentSettlements>>;
type Aktion = ReturnType<typeof useAction>;

/** Datum als Text; Belegdaten sind optional, ein leerer Wert bleibt leer statt „Invalid Date“ */
const tag = (wert: string | null | undefined) => (wert ? formatDate(wert) : "ohne Datum");

/** Womit die Karte verrechnet, je nachdem, was es für den Beleg gibt */
const WORTE = {
  beleg: {
    satz: "Gutschrift und Rechnung desselben Lieferanten gleichen sich ohne Zahlung aus.",
    knopf: "Mit einem Beleg verrechnen",
    feld: "Gegenbeleg",
    hinweis: "Offene Belege desselben Lieferanten mit umgekehrtem Vorzeichen",
    fehlt: "Wähle den Gegenbeleg.",
  },
  aufladung: {
    satz: "Aufgeladenes Guthaben gleicht den Beleg ohne weitere Zahlung aus.",
    knopf: "Mit einer Aufladung verrechnen",
    feld: "Aufladung",
    hinweis: "Aufladungen mit Guthaben, die desselben Lieferanten zuerst",
    fehlt: "Wähle die Aufladung.",
  },
  beides: {
    satz: "Eine Gutschrift desselben Lieferanten oder aufgeladenes Guthaben gleicht den Beleg ohne weitere Zahlung aus.",
    knopf: "Mit Beleg oder Aufladung verrechnen",
    feld: "Verrechnen mit",
    hinweis: "Offene Belege desselben Lieferanten mit umgekehrtem Vorzeichen oder Aufladungen mit Guthaben",
    fehlt: "Wähle den Gegenbeleg oder die Aufladung.",
  },
} as const;
const worte = (belege: boolean, aufladungen: boolean) => WORTE[!aufladungen ? "beleg" : belege ? "beides" : "aufladung"];

/**
 * Verrechnung eines Eingangsbelegs ohne Zahlung: Eine Gutschrift des Lieferanten gleicht eine oder mehrere Rechnungen aus
 * (#274), oder die Rechnung verbraucht das Guthaben einer Aufladung (#1908). Es entsteht kein Bankumsatz. Der Betrag
 * darf den offenen Rest keiner der beiden Seiten überschreiten; bei Teilverrechnung bleibt der Rest offen.
 */
export function BelegVerrechnung({ documentId, supplier, readOnly }: { documentId: string; supplier: string | null; readOnly: boolean }) {
  const laden = useServerFn(getDocumentSettlements);
  const [daten, setDaten] = useState<Daten | null>(null);
  const [offen, setOffen] = useState(false);
  const [ladefehler, setLadefehler] = useState<string | null>(null);
  const action = useAction();

  const holen = useCallback(async () => {
    try {
      setDaten(await laden({ data: documentId }));
      setLadefehler(null);
    } catch (error) {
      setLadefehler((error as Error).message);
    }
  }, [laden, documentId]);
  useEffect(() => {
    void holen();
  }, [holen]);

  const verrechnen = useVerrechnen({ documentId, daten, action, holen, schliessen: () => setOffen(false) });
  const aufheben = useAufheben({ daten, action, holen });

  if (ladefehler) return <p className="banner banner-danger">{ladefehler}</p>;
  if (!daten) return null;
  // Eine aufgehobene Verrechnung steht als Gegenzeile in der Liste; die Originalzeile selbst hat reversesId null und
  // bliebe sonst mit einem zweiten "aufheben"-Knopf stehen. Beide Seiten ausblenden, wie in document-allocations.ts
  const aufgehoben = new Set(daten.settlements.map((s) => s.reversesId).filter((id): id is string => id !== null));
  const sichtbar = daten.settlements.filter((s) => !s.reversesId && !aufgehoben.has(s.id));
  const kannVerrechnen = !readOnly && daten.open !== 0 && daten.candidates.length + daten.topUps.length > 0;
  if (!kannVerrechnen && sichtbar.length === 0) return null;

  const zuSehen = worte(
    daten.candidates.length > 0 || sichtbar.some((s) => s.counterDocumentId),
    daten.topUps.length > 0 || sichtbar.some((s) => s.counterAllocationId),
  );

  return (
    <section className="card" aria-labelledby="verrechnung-titel">
      <h2 id="verrechnung-titel">Verrechnung</h2>
      <p className="small muted">
        {zuSehen.satz} Offen: <span className="amount">{formatEuro(daten.open)}</span>
      </p>
      {sichtbar.length > 0 && (
        <ul className="plain-list">
          {sichtbar.map((s) => (
            <VerrechnungZeile key={s.id} s={s} supplier={supplier} readOnly={readOnly} aufheben={aufheben} busy={action.busy} />
          ))}
        </ul>
      )}
      {kannVerrechnen && !offen && (
        <button type="button" className="btn" onClick={() => setOffen(true)}>
          {worte(daten.candidates.length > 0, daten.topUps.length > 0).knopf}
        </button>
      )}
      {offen && <VerrechnenFormular daten={daten} v={verrechnen} action={action} abbrechen={() => setOffen(false)} />}
      {!offen && <NoticeBanner notice={action.notice} />}
    </section>
  );
}

/** Eingaben und Prüfung einer neuen Verrechnung; nach dem Speichern leer bis auf den Tag */
function useVerrechnen({
  documentId,
  daten,
  action,
  holen,
  schliessen,
}: {
  documentId: string;
  daten: Daten | null;
  action: Aktion;
  holen: () => Promise<void>;
  schliessen: () => void;
}) {
  const mitBeleg = useServerFn(settleDocumentsFn);
  const mitAufladung = useServerFn(settleWithTopUpFn);
  const [counterId, setCounterId] = useState("");
  const [betrag, setBetrag] = useState("");
  const [grund, setGrund] = useState("");
  const [datum, setDatum] = useState(germanDay);
  const aufladung = daten?.topUps.find((a) => a.id === counterId);
  const gegenseite = aufladung ?? daten?.candidates.find((c) => c.id === counterId);
  const moeglich = daten && gegenseite ? Math.min(Math.abs(daten.open), Math.abs(gegenseite.rest)) : 0;
  const cents = parseEuro(betrag);
  const pruefung = useSubmitCheck({
    counter: gegenseite ? null : worte(!!daten?.candidates.length, !!daten?.topUps.length).fehlt,
    betrag: cents !== null && cents > 0 ? null : amountError("einen Betrag über 0", 4_990),
    datum: datum ? null : "Wähle den Tag der Aufrechnung.",
    // Was eine Aufladung verbraucht, sagt schon der Beleg; bei einer Gutschrift nennt der Grund die Rechnung
    grund: aufladung || grund.trim() ? null : "Trag den Grund der Verrechnung ein, etwa „Gutschrift Rechnung 12345“.",
  });

  /** Belegt Betrag und Tag vor: das Mögliche, bei einer Aufladung am Tag, an dem Rechnung und Guthaben da sind */
  const waehlen = (id: string) => {
    setCounterId(id);
    const topUp = daten?.topUps.find((a) => a.id === id);
    const gewaehlt = topUp ?? daten?.candidates.find((c) => c.id === id);
    if (daten && gewaehlt) setBetrag(formatDecimal(Math.min(Math.abs(daten.open), Math.abs(gewaehlt.rest))));
    setDatum(topUp?.earliest ?? germanDay());
  };

  const speichern = () =>
    action
      .run(async () => {
        if (cents === null) return;
        const angaben = { documentId, amount: cents, date: datum, note: grund.trim() };
        if (aufladung) await mitAufladung({ data: { ...angaben, allocationId: aufladung.id } });
        else await mitBeleg({ data: { ...angaben, counterDocumentId: counterId } });
        schliessen();
        setCounterId("");
        setBetrag("");
        setGrund("");
      }, `Verrechnet: ${betrag} EUR`)
      .then((ok) => {
        if (ok) void holen();
      });

  return { counterId, waehlen, aufladung, betrag, setBetrag, grund, setGrund, datum, setDatum, moeglich, pruefung, speichern };
}

/** Aufheben einer Verrechnung; es wirkt am Tag der Aufhebung, deshalb fragt es ein eigenes Datum ab (heute vorbelegt) */
function useAufheben({ daten, action, holen }: { daten: Daten | null; action: Aktion; holen: () => Promise<void> }) {
  const aufheben = useServerFn(reverseSettlementFn);
  const [id, setId] = useState<string | null>(null);
  const [datum, setDatum] = useState(germanDay);
  const [grund, setGrund] = useState("");
  // Die Aufhebung wirkt frühestens am Tag der Verrechnung
  const ab = daten?.settlements.find((s) => s.id === id)?.date ?? "";
  const pruefung = useSubmitCheck({
    datum: !datum ? "Wähle den Tag der Aufhebung." : datum < ab ? `Wähle einen Tag ab dem ${tag(ab)}, dem Tag der Verrechnung.` : null,
  });

  const oeffnen = (settlementId: string) => {
    setId(settlementId);
    setDatum(germanDay());
    setGrund("");
  };

  const ausfuehren = (settlementId: string) =>
    action
      .run(async () => {
        await aufheben({ data: { id: settlementId, date: datum, ...(grund.trim() ? { note: grund.trim() } : {}) } });
        setId(null);
        setGrund("");
      }, "Verrechnung aufgehoben")
      .then((ok) => {
        if (ok) void holen();
      });

  return { id, setId, datum, setDatum, grund, setGrund, pruefung, oeffnen, ausfuehren };
}

/** Eine Verrechnung in der Liste, mit „aufheben“ und dem Formular dafür */
function VerrechnungZeile({
  s,
  supplier,
  readOnly,
  aufheben,
  busy,
}: {
  s: Daten["settlements"][number];
  supplier: string | null;
  readOnly: boolean;
  aufheben: ReturnType<typeof useAufheben>;
  busy: boolean;
}) {
  return (
    <li style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
      <span className="mono">{tag(s.date)}</span>
      <span>
        {s.counterAllocationId
          ? `mit Aufladung vom ${tag(s.topUpDate)} · ${s.topUpCounterparty ?? ""} · ${formatEuro(Math.abs(s.topUpAmount ?? 0))}`
          : `mit Beleg vom ${tag(s.counterDate)} · ${s.counterSupplier ?? supplier ?? ""} · ${formatEuro(s.counterGross ?? 0)}`}
      </span>
      <span className="amount">{formatEuro(s.amount)}</span>
      {s.note && <span className="small muted">{s.note}</span>}
      {!readOnly && aufheben.id !== s.id && (
        <button type="button" className="link-button" onClick={() => aufheben.oeffnen(s.id)} disabled={busy}>
          aufheben
        </button>
      )}
      {!readOnly && aufheben.id === s.id && (
        <form
          ref={aufheben.pruefung.form}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (aufheben.pruefung.check()) void aufheben.ausfuehren(s.id);
          }}
          style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap", flexBasis: "100%" }}
        >
          <Field label="Tag der Aufhebung" hint="die Aufhebung wirkt an diesem Tag, nicht rückwirkend" error={aufheben.pruefung.error("datum")}>
            {(control) => <DatumFeld {...control} required min={s.date} value={aufheben.datum} onChange={(wert) => aufheben.setDatum(wert)} />}
          </Field>
          <Field label="Grund (optional)">
            {(control) => <input {...control} value={aufheben.grund} onChange={(e) => aufheben.setGrund(e.target.value)} />}
          </Field>
          <button type="button" className="btn" onClick={() => aufheben.setId(null)} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Aufheben
          </button>
        </form>
      )}
    </li>
  );
}

/** Auswahl der Gegenseite; gibt es Belege und Aufladungen, je eine Gruppe */
function Gegenseiten({ daten }: { daten: Daten }) {
  const belege = daten.candidates.map((c) => (
    <option key={c.id} value={c.id}>
      {tag(c.date)} · {formatEuro(c.gross)} · offen {formatEuro(c.rest)}
    </option>
  ));
  const aufladungen = daten.topUps.map((a) => (
    <option key={a.id} value={a.id}>
      {tag(a.date)} · übrig {formatEuro(a.rest)} · {a.counterparty || a.purpose}
    </option>
  ));
  if (belege.length === 0 || aufladungen.length === 0) return [...belege, ...aufladungen];
  return (
    <>
      <optgroup label="Belege">{belege}</optgroup>
      <optgroup label="Aufladungen">{aufladungen}</optgroup>
    </>
  );
}

/** Formular einer neuen Verrechnung: Gegenbeleg oder Aufladung, Betrag (vorbelegt mit dem Möglichen), Tag und Grund */
function VerrechnenFormular({ daten, v, action, abbrechen }: { daten: Daten; v: ReturnType<typeof useVerrechnen>; action: Aktion; abbrechen: () => void }) {
  const texte = worte(daten.candidates.length > 0, daten.topUps.length > 0);
  return (
    <form
      ref={v.pruefung.form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (v.pruefung.check()) void v.speichern();
      }}
      style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12, marginTop: 12 }}
    >
      <Field label={texte.feld} hint={texte.hinweis} error={v.pruefung.error("counter")}>
        {(control) => (
          <select {...control} value={v.counterId} onChange={(e) => v.waehlen(e.target.value)}>
            <option value="">bitte wählen</option>
            <Gegenseiten daten={daten} />
          </select>
        )}
      </Field>
      <Field label="Betrag" hint={v.moeglich > 0 ? `höchstens ${formatEuro(v.moeglich)}` : undefined} error={v.pruefung.error("betrag")}>
        {(control) => (
          <input {...control} className="amount" inputMode="decimal" value={v.betrag} onChange={(e) => v.setBetrag(e.target.value)} placeholder="0,00" />
        )}
      </Field>
      <Field
        label="Tag der Aufrechnung"
        hint={
          v.aufladung
            ? `frühestens der ${tag(v.aufladung.earliest)}, der spätere Tag von Beleg und Aufladung`
            : "verrechnet wird an diesem Tag, nicht rückwirkend"
        }
        error={v.pruefung.error("datum")}
      >
        {(control) => <DatumFeld {...control} required min={v.aufladung?.earliest} value={v.datum} onChange={(wert) => v.setDatum(wert)} />}
      </Field>
      <Field
        label={v.aufladung ? "Grund (optional)" : "Grund"}
        hint={v.aufladung ? undefined : "etwa „Gutschrift Rechnung 12345“"}
        error={v.pruefung.error("grund")}
      >
        {(control) => <input {...control} required={!v.aufladung} value={v.grund} onChange={(e) => v.setGrund(e.target.value)} />}
      </Field>
      <NoticeBanner notice={action.notice} />
      <div className="actions">
        <button type="button" className="btn" onClick={abbrechen} disabled={action.busy}>
          Abbrechen
        </button>
        <button type="submit" className="btn btn-primary" disabled={action.busy}>
          Verrechnen
        </button>
      </div>
    </form>
  );
}
