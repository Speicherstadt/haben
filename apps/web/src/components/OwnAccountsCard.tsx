import { type Kontenrahmen, type OwnAccountParent, ownAccountNameProblem, ownAccountNumberProblem } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { fokusWoanders, meldungMitFokus } from "../lib/fokus-woanders.ts";
import { useAction } from "../lib/use-action.ts";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { archiveOwnAccountFn, createOwnAccountFn, deleteOwnAccountFn, type getOwnAccounts, renameOwnAccountFn } from "../server/functions/eigene-konten.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { Field } from "./Field.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { nachPruefung } from "../lib/felder-pruefen.ts";

type Overview = Awaited<ReturnType<typeof getOwnAccounts>>;
type Row = Overview["accounts"][number];
type Run = ReturnType<typeof useAction>["run"];
/** Aktion, mit der ihre Zeile verschwindet: Löschen und der Wechsel ins Archiv und zurück */
type MitZeile = (work: () => Promise<unknown>, text: string, zeile: Element | null) => Promise<void>;

const GRUPPEN = [
  { gruppe: "ausgaben", label: "Ausgaben" },
  { gruppe: "ertraege", label: "Erlöse und Erträge" },
  { gruppe: "zinsPrivat", label: "Zinsen und Privat" },
] as const satisfies readonly { gruppe: Overview["parents"][number]["gruppe"]; label: string }[];

/**
 * Eigene Sachkonten (#270, #1281, #3593): ein Konto mit eigener Nummer und eigenem Namen, das für Steuer und EÜR wie seine
 * Elternkategorie zählt. An Beleg, Rechnungsposition, Bankumsatz und Darlehen wählt man es statt des eingebauten Kontos. Die Regel für
 * Nummer und Name ist dieselbe wie im Server (ownAccountProblem); der Server prüft zusätzlich, ob das Journal die Nummer schon kennt.
 */
export function OwnAccountsCard({ overview }: { overview: Overview }) {
  const router = useRouter();
  const remove = useServerFn(deleteOwnAccountFn);
  const { busy, notice, setNotice, run } = useAction();
  useFokusNachSperre(busy);
  const [zuLoeschen, setZuLoeschen] = useState<{ konto: Row; zeile: Element | null } | null>(null);
  const confirm = zuLoeschen?.konto;
  const active = overview.accounts.filter((a) => !a.archived);
  const archived = overview.accounts.filter((a) => a.archived);
  // Der Knopf geht mit der Zeile, der Fokus auf die Meldung (DESIGN.md, Gesperrte Knöpfe)
  const mitZeile: MitZeile = async (work, text, zeile) => {
    if (await run(work)) setNotice(meldungMitFokus(text, zeile));
  };
  const row = (a: Row) => (
    <OwnAccountRow key={a.id} account={a} busy={busy} run={run} mitZeile={mitZeile} onDelete={(zeile) => setZuLoeschen({ konto: a, zeile })} />
  );

  return (
    <section className="card stack" aria-label="Eigene Konten">
      <h2 style={{ margin: 0 }}>Eigene Konten</h2>
      <p className="muted small" style={{ margin: 0, maxWidth: 720 }}>
        Ein Konto mit eigener Nummer und eigenem Namen, etwa „Software: Entwicklung“, „Erlöse Workshops“ oder „Zinsen Hausbank“. Es zählt für Umsatzsteuer, EÜR
        und Bilanz wie seine Elternkategorie; die Steuerberatung bekommt im DATEV-Export die eigene Nummer. Du wählst es an der Position von Beleg, Dauerbeleg
        oder Rechnung, beim Direktbuchen in der Bank und als Zinskonto am Darlehen. Nummer und Elternkategorie lassen sich nach dem Anlegen nicht mehr ändern.
      </p>
      <NoticeBanner notice={notice} />
      <ConfirmDialog
        open={zuLoeschen !== null}
        title={confirm ? `Konto ${confirm.account} löschen?` : "Konto löschen?"}
        facts={
          confirm
            ? [
                { label: "Konto", value: `${confirm.account} ${confirm.name}`, strong: true },
                { label: "Elternkategorie", value: confirm.parentLabel },
              ]
            : undefined
        }
        confirmLabel="Löschen"
        danger
        onConfirm={() =>
          zuLoeschen &&
          void mitZeile(
            async () => {
              await remove({ data: { id: zuLoeschen.konto.id } });
              await router.invalidate();
            },
            `Konto ${zuLoeschen.konto.account} gelöscht.`,
            zuLoeschen.zeile,
          )
        }
        onClose={() => setZuLoeschen(null)}
      >
        <p>
          Das Konto wird gelöscht. Wird es schon in einem Beleg, einem Dauerbeleg, einer Rechnung, einem Darlehen oder im Journal verwendet, geht das nicht;
          dann bleibt nur, es zu archivieren.
        </p>
      </ConfirmDialog>
      <NewOwnAccountForm overview={overview} busy={busy} run={run} />
      {overview.accounts.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          Noch keine eigenen Konten.
        </p>
      ) : (
        <div className="table own-account-liste" role="group" aria-label="Eigene Konten der Firma">
          <div className="table-row head own-account-cols">
            <div>Nummer</div>
            <div>Name</div>
            <div>Elternkategorie</div>
            <div />
          </div>
          {active.map(row)}
          {archived.length > 0 && (
            <>
              <div className="small muted" style={{ padding: "8px 12px 0" }}>
                Archiviert: nicht mehr zur Auswahl, Belege, Dauerbelege, Rechnungen, Darlehen und Buchungen darauf bleiben.
              </div>
              {archived.map(row)}
            </>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * Neues Konto: Elternkategorie, Nummer, Name. „Konto anlegen“ ist nur gesperrt, solange es läuft; ein Druck prüft die Angaben
 * und nennt den Fehler am Feld (useSubmitCheck, DESIGN.md › Gesperrte Knöpfe)
 */
function NewOwnAccountForm({ overview, busy, run }: { overview: Overview; busy: boolean; run: Run }) {
  const router = useRouter();
  const create = useServerFn(createOwnAccountFn);
  const [account, setAccount] = useState("");
  const [name, setName] = useState("");
  const [parent, setParent] = useState<OwnAccountParent | "">("");
  const kontenrahmen: Kontenrahmen = overview.kontenrahmen;
  const parentInfo = overview.parents.find((p) => p.value === parent);
  const pruefung = useSubmitCheck({
    parent: parent === "" ? "Wähle die Elternkategorie." : null,
    account: ownAccountNumberProblem({ kontenrahmen, account, parentCategory: parent === "" ? null : parent }),
    name: ownAccountNameProblem(name),
  });

  async function onCreate(event: React.FormEvent) {
    event.preventDefault();
    if (!pruefung.check() || parent === "") return;
    const ok = await run(async () => {
      await create({ data: { account, name, parentCategory: parent } });
      await router.invalidate();
    }, `Konto ${account} angelegt.`);
    if (ok) {
      setAccount("");
      setName("");
    }
  }

  return (
    <form ref={pruefung.form} className="stack" aria-label="Neues Konto" onSubmit={onCreate} noValidate>
      <div className="form-row cols-3">
        <Field label="Elternkategorie" hint="Daran hängen Umsatzsteuer und EÜR." error={pruefung.error("parent")}>
          {(control) => (
            <select {...control} value={parent} onChange={(e) => setParent(e.target.value as OwnAccountParent | "")} required>
              <option value="" disabled>
                Bitte wählen
              </option>
              {GRUPPEN.map(({ gruppe, label }) => (
                <optgroup key={gruppe} label={label}>
                  {overview.parents
                    .filter((p) => p.gruppe === gruppe)
                    .map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          )}
        </Field>
        <Field label="Kontonummer" hint={parentInfo?.nummern ?? "Vier Ziffern."} error={pruefung.error("account")}>
          {(control) => (
            <input
              {...control}
              className="mono"
              inputMode="numeric"
              maxLength={4}
              value={account}
              onChange={(e) => setAccount(e.target.value.trim())}
              required
            />
          )}
        </Field>
        <Field label="Name" error={pruefung.error("name")}>
          {(control) => <input {...control} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} required />}
        </Field>
      </div>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Konto anlegen
        </button>
      </div>
    </form>
  );
}

/** Eine Zeile der Liste: Nummer, Name (zum Umbenennen ein Feld), Elternkategorie und die Aktionen */
function OwnAccountRow({
  account: a,
  busy,
  run,
  mitZeile,
  onDelete,
}: {
  account: Row;
  busy: boolean;
  run: Run;
  mitZeile: MitZeile;
  onDelete: (zeile: Element | null) => void;
}) {
  const router = useRouter();
  const rename = useServerFn(renameOwnAccountFn);
  const archive = useServerFn(archiveOwnAccountFn);
  const [editing, setEditing] = useState<string | null>(null);
  const umbenennen = useRef<HTMLButtonElement>(null);

  return (
    <div className="table-row own-account-cols">
      <div className="mono">{a.account}</div>
      <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
        {editing !== null ? (
          <form
            noValidate
            className="actions own-account-rename"
            onSubmit={nachPruefung((e) => {
              e.preventDefault();
              void run(async () => {
                await rename({ data: { id: a.id, name: editing } });
                setEditing(null);
                await router.invalidate();
              }, "Name geändert.").then((ok) => {
                // Das Feld ist zu: zurück auf den Knopf, der es geöffnet hat, außer man arbeitet inzwischen woanders
                if (ok && !fokusWoanders(null)) umbenennen.current?.focus();
              });
            })}
          >
            <input aria-label={`Name von Konto ${a.account}`} value={editing} maxLength={80} onChange={(e) => setEditing(e.target.value)} autoFocus />
            <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>
              Speichern
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setEditing(null);
                umbenennen.current?.focus();
              }}
            >
              Abbrechen
            </button>
          </form>
        ) : (
          <span style={{ fontWeight: 500 }}>{a.name}</span>
        )}
      </div>
      <div className="muted small">{a.parentLabel}</div>
      <div className="actions own-account-aktionen">
        <button ref={umbenennen} type="button" className="btn btn-sm" aria-label={`Konto ${a.account} umbenennen`} onClick={() => setEditing(a.name)}>
          Umbenennen
        </button>
        <button
          type="button"
          className="btn btn-sm"
          aria-label={`Konto ${a.account} ${a.archived ? "wieder aktivieren" : "archivieren"}`}
          disabled={busy}
          onClick={(event) =>
            void mitZeile(
              async () => {
                await archive({ data: { id: a.id, archived: !a.archived } });
                await router.invalidate();
              },
              a.archived ? `Konto ${a.account} ist wieder aktiv.` : `Konto ${a.account} archiviert.`,
              event.currentTarget.closest(".table-row"),
            )
          }
        >
          {a.archived ? "Aktivieren" : "Archivieren"}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-danger"
          aria-label={`Konto ${a.account} löschen`}
          onClick={(event) => onDelete(event.currentTarget.closest(".table-row"))}
        >
          Löschen
        </button>
      </div>
    </div>
  );
}
