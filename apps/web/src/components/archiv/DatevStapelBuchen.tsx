import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { useAction } from "../../lib/use-action.ts";
import { useFokusNachSperre } from "../../lib/use-fokus-nach-sperre.ts";
import type { getDatevBookings } from "../../server/functions/archive.ts";
import { bookDatevJournal, previewDatevJournal } from "../../server/functions/datev-journal.ts";
import { ConfirmDialog } from "../ConfirmDialog.tsx";
import { FieldGroup } from "../FieldGroup.tsx";
import { NoticeBanner } from "../NoticeBanner.tsx";
import { DatevJournalRechnung, Festgeschrieben, journalFakten } from "./DatevJournalRechnung.tsx";
import { useDatevJournal } from "./use-datev-journal.ts";

type Stand = Awaited<ReturnType<typeof getDatevBookings>>["journalStand"];

/** Archivierte Buchungsstapel ins Journal buchen, je Geschäftsjahr, gleich aus welchem Programm */
export function DatevStapelBuchen({ stand }: { stand: Stand }) {
  const router = useRouter();
  const vorschauFn = useServerFn(previewDatevJournal);
  const buchenFn = useServerFn(bookDatevJournal);
  const [jahre, setJahre] = useState(() => stand.filter((j) => j.gebucht === 0).map((j) => j.jahr));
  const [neu, setNeu] = useState<number | null>(null);
  const [rueckfrage, setRueckfrage] = useState(false);
  const journal = useDatevJournal((faelle) => vorschauFn({ data: { jahre, faelle } }));
  const { ergebnis } = journal;
  const buchen = useAction();
  const busy = journal.action.busy || buchen.busy;
  useFokusNachSperre(busy);

  function waehle(jahr: number, an: boolean) {
    setJahre((alt) => (an ? [...alt, jahr].sort((a, b) => a - b) : alt.filter((j) => j !== jahr)));
    setNeu(null);
    buchen.setNotice(null);
    journal.zuruecksetzen();
  }

  async function onBuchen() {
    const ok = await buchen.run(async () => {
      const { neu: gebucht } = await buchenFn({ data: { jahre, faelle: journal.faelle, pruefwert: ergebnis!.pruefwert } });
      setRueckfrage(false);
      setNeu(gebucht);
      setJahre([]);
      journal.zuruecksetzen();
      await router.invalidate();
    });
    if (ok) return;
    // Haben kann die Bücher seit der Vorschau geändert vorfinden: erst neu rechnen, dann noch einmal
    journal.veralten();
    buchen.setNotice((notice) => notice && { ...notice, fokus: true });
  }

  return (
    <section className="card stack" aria-labelledby="datev-buchen-heading">
      <h2 id="datev-buchen-heading" style={{ margin: 0 }}>
        Ins Journal buchen
      </h2>
      <p className="small muted" style={{ margin: 0 }}>
        Damit stehen die Jahre in deinen Büchern, mit Jahresergebnis und Umsatzsteuer. Vorher siehst du die Zahlen; gebucht ist endgültig.
      </p>
      <FieldGroup label="Geschäftsjahre">
        <div className="chip-row">
          {stand.map((j) => (
            <label className="checkbox" key={j.jahr}>
              <input
                type="checkbox"
                checked={jahre.includes(j.jahr)}
                disabled={busy || j.gebucht >= j.buchungen}
                onChange={(event) => waehle(j.jahr, event.target.checked)}
              />
              {j.jahr}: {standText(j)}
            </label>
          ))}
        </div>
      </FieldGroup>
      {!journal.aktiv && jahre.length > 0 && (
        <div className="actions">
          <button type="button" className="btn" disabled={busy} onClick={() => journal.starte({ ueberKnopf: true })}>
            Zahlen berechnen
          </button>
        </div>
      )}
      <DatevJournalRechnung
        journal={journal}
        disabled={busy}
        rat="Wähle oben die betroffenen Jahre ab, oder berechne neu, wenn es behoben ist."
        onRechnen={() => {
          // Der Grund, aus dem das Buchen scheiterte, gilt nur für die alten Zahlen
          if (journal.rechneNeu()) buchen.setNotice(null);
        }}
      />
      {ergebnis && ergebnis.neu > 0 && (
        <div className="actions">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => setRueckfrage(true)}>
            {buchen.busy ? "Buche …" : "Ins Journal buchen"}
          </button>
        </div>
      )}
      <NoticeBanner notice={buchen.notice} />
      {neu !== null && <Gebucht neu={neu} />}
      <ConfirmDialog
        open={rueckfrage}
        title="DATEV-Stapel ins Journal buchen?"
        confirmLabel="Ins Journal buchen"
        danger
        facts={[
          { label: jahre.length > 1 ? "Geschäftsjahre" : "Geschäftsjahr", value: jahre.join(", ") },
          { label: "Neue Buchungen", value: String(ergebnis?.neu ?? 0) },
          ...journalFakten(ergebnis),
        ]}
        onConfirm={() => void onBuchen()}
        onClose={() => setRueckfrage(false)}
      >
        <Festgeschrieben />
      </ConfirmDialog>
    </section>
  );
}

const standText = ({ buchungen, gebucht }: Stand[number]) => {
  const zahl = `${buchungen} ${buchungen === 1 ? "Buchung" : "Buchungen"}`;
  if (gebucht === 0) return zahl;
  return gebucht >= buchungen ? `${zahl}, gebucht` : `${zahl}, ${gebucht} im Journal`;
};

function Gebucht({ neu }: { neu: number }) {
  const meldung = useRef<HTMLDivElement>(null);
  // Der Knopf, der gebucht hat, ist weg
  useEffect(() => meldung.current?.focus(), []);
  return (
    <div ref={meldung} tabIndex={-1} className="banner banner-ok" role="status">
      <span>
        {neu === 1 ? "Eine Buchung steht" : `${neu} Buchungen stehen`} neu im <Link to="/buchungen">Journal</Link>.
      </span>
    </div>
  );
}
