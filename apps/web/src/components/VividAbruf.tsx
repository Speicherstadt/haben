import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import type { Data } from "../routes/_app/-bank-daten.ts";
import { disconnectVivid, syncVivid } from "../server/functions/vivid.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { type Meldung, MeldungsListe, mitFokus, useMeldungen } from "./MeldungsListe.tsx";
import { VividDialog } from "./VividDialog.tsx";

/*
 * Vivid Business API (#1393) an den Zeilen der Konten (#2478): „Jetzt abrufen“, „Zugang ändern“ und „Trennen“, dazu der Dialog
 * zum Verbinden aus „Bank hinzufügen“. Ein Zugang ruft alle Konten seines Schlüssels ab.
 */

export type VividVerbindung = Data["vivid"]["connections"][number];
export type VividErgebnis = Awaited<ReturnType<typeof syncVivid>>;

/** Nach „Alle abrufen“ stehen Meldungen mehrerer Banken untereinander; die von Haben angelegten Konten heißen schon „Vivid …“ */
const mitVivid = (text: string) => (text.startsWith("Vivid") ? text : `Vivid: ${text}`);

const meldungenAus = (e: VividErgebnis): Meldung[] => [
  { tone: e.ok ? "ok" : "danger", text: mitVivid(e.meldung) },
  ...e.hinweise.map((text) => ({ tone: "info" as const, text: mitVivid(text) })),
];

/** Rückfrage vor „Trennen“; bei mehreren Konten nennt sie alle, weil die Zeile nur eins davon zeigt */
function TrennenDialog({ verbindung, onTrennen, onClose }: { verbindung: VividVerbindung | null; onTrennen: (id: string) => void; onClose: () => void }) {
  const konten = verbindung?.accounts.filter((a) => !a.ohneAbruf).map((a) => a.name) ?? [];
  return (
    <ConfirmDialog
      open={verbindung !== null}
      title="Verbindung zu Vivid Business trennen?"
      confirmLabel="Trennen"
      danger
      onConfirm={() => verbindung && onTrennen(verbindung.id)}
      onClose={onClose}
    >
      {konten.length > 1 && <p>Haben ruft dann {new Intl.ListFormat("de").format(konten)} nicht mehr ab.</p>}
      <p>Haben löscht den gespeicherten API-Schlüssel. In Vivid gilt er weiter, bis du ihn dort löschst. Die abgerufenen Umsätze bleiben erhalten.</p>
    </ConfirmDialog>
  );
}

/**
 * Aktionen der Vivid-Verbindungen und der Bereich mit Dialogen und Meldungen. Die Seite ruft den Hook einmal auf und stellt
 * `bereich` dorthin, wo die Meldungen erscheinen sollen.
 */
export function useVividAbruf({ connections }: Data["vivid"]) {
  const router = useRouter();
  const sync = useServerFn(syncVivid);
  const disconnect = useServerFn(disconnectVivid);
  /** ID der Verbindung beim Abruf, `x-<ID>` beim Trennen */
  const [busy, setBusy] = useState<string | null>(null);
  const { meldungen, setMeldungen, melden, run } = useMeldungen(setBusy, (_id, text) => mitVivid(text));
  const [dialog, setDialog] = useState<{ verbindung: VividVerbindung | null } | null>(null);
  const [trennt, setTrennt] = useState<VividVerbindung | null>(null);
  // „Alle abrufen“ fragt vorher Enable Banking: Bis Vivid dran ist, kann „Zugang ändern“ die Verbindung ersetzt oder „Trennen“ sie gelöscht haben
  const aktuell = useRef(connections);
  aktuell.current = connections;

  const abrufen = (c: VividVerbindung, dazu?: boolean) =>
    run(
      c.id,
      async () => {
        const neue = meldungenAus(await sync({ data: c.id }));
        // Erst neu laden, dann melden: Gelingt der Abruf, fehlt der Knopf am Status, und den Fokus bekommt die Meldung
        await router.invalidate({ sync: true });
        melden(dazu ? neue : mitFokus(neue));
      },
      dazu,
    );

  /** Ruft alle Verbindungen nacheinander ab, deren Konten nicht alle stillgelegt oder ausgeschlossen sind */
  async function alleAbrufen() {
    setMeldungen([]);
    for (const c of aktuell.current.filter((c) => c.accounts.some((a) => !a.ohneAbruf))) await abrufen(c, true);
  }

  const bereich = (
    <>
      {dialog && (
        <VividDialog
          verbindung={dialog.verbindung}
          onErgebnis={async (ergebnis) => {
            // Erst neu laden, dann schließen und melden: Der Fokus geht zurück auf den Auslöser; ist der weg, auf die Meldung
            await router.invalidate({ sync: true });
            setDialog(null);
            setMeldungen(mitFokus(meldungenAus(ergebnis)));
          }}
          onClose={() => setDialog(null)}
        />
      )}
      <TrennenDialog
        verbindung={trennt}
        onTrennen={(id) =>
          void run(`x-${id}`, async () => {
            await disconnect({ data: id });
            await router.invalidate();
          })
        }
        onClose={() => setTrennt(null)}
      />
      <MeldungsListe meldungen={meldungen} />
    </>
  );

  return {
    gesperrt: busy !== null,
    laeuft: (c: VividVerbindung) => (busy === c.id ? "abruf" : busy === `x-${c.id}` ? "trennen" : null),
    verbinden: () => setDialog({ verbindung: null }),
    zugangAendern: (c: VividVerbindung) => setDialog({ verbindung: c }),
    abrufen,
    alleAbrufen,
    trennenFragen: (c: VividVerbindung) => setTrennt(c),
    sichtbar: meldungen.length > 0,
    bereich,
  };
}
