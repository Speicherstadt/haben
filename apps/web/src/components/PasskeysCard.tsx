import { getRouteApi } from "@tanstack/react-router";
import { useState } from "react";
import { authFehlertext } from "../lib/auth-fehler.ts";
import { authClient } from "../lib/auth-client.ts";
import { formatDate } from "../lib/format.ts";
import { suggestPasskeyName } from "../lib/passkey-name.ts";
import { PASSKEYS_NUR_PASSKEY } from "../lib/passwort.ts";
import { useAction } from "../lib/use-action.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { NurPasskey } from "./NurPasskey.tsx";
import { PasskeyNameDialog, type PasskeyNameTarget } from "./PasskeyNameDialog.tsx";

const app = getRouteApi("/_app");

/** better-auth meldet Fehler im Ergebnis statt per Exception */
async function unwrap(work: Promise<{ error?: { code?: string; message?: string; status?: number } | null } | undefined>): Promise<void> {
  const result = await work;
  if (result?.error) throw new Error(authFehlertext(result.error, "Fehlgeschlagen"));
}

/** Hinzufügen mit dem Namen aus dem Dialog, Umbenennen über update-passkey; den Namen prüft auch der Server (auth.ts) */
function savePasskeyName(target: PasskeyNameTarget, name: string): Promise<void> {
  return unwrap(target.kind === "add" ? authClient.passkey.addPasskey({ name }) : authClient.passkey.updatePasskey({ id: target.id, name }));
}

/** Passkeys des angemeldeten Kontos (Einstellungen des Inhabers, Startseite der Steuerberatung) */
export function PasskeysCard() {
  // aktualisiert sich nach Hinzufügen, Umbenennen und Entfernen selbst
  const passkeys = authClient.useListPasskeys().data ?? [];
  const action = useAction();
  const { busy, notice } = action;
  const [removing, setRemoving] = useState<(typeof passkeys)[number] | null>(null);
  const [naming, setNaming] = useState<PasskeyNameTarget | null>(null);
  const { user } = app.useRouteContext();
  // Solange nur Passkeys gehen, bleiben mindestens zwei (Trigger passkey_minimum); dann fehlt „Entfernen“ (DESIGN.md)
  const entfernbar = !user.nurPasskey || passkeys.length > PASSKEYS_NUR_PASSKEY;

  return (
    <section className="card" aria-labelledby="passkey-heading">
      <h2 id="passkey-heading">Passkeys</h2>
      {passkeys.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>
          Noch kein Passkey. Mit einem Passkey meldest du dich ohne Passwort an.
        </p>
      ) : (
        passkeys.map((passkey) => (
          <div key={passkey.id} className="history-row">
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span style={{ fontWeight: 500, overflowWrap: "anywhere" }}>{passkey.name || "Passkey"}</span>
              {passkey.createdAt && <span className="small muted">angelegt {formatDate(passkey.createdAt)}</span>}
            </div>
            <div className="actions">
              <button
                type="button"
                className="btn"
                disabled={busy}
                aria-label={`Passkey „${passkey.name || "Passkey"}“ umbenennen`}
                onClick={() => setNaming({ kind: "rename", id: passkey.id, name: passkey.name ?? "" })}
              >
                Umbenennen
              </button>
              {entfernbar && (
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={busy}
                  aria-label={`Passkey „${passkey.name || "Passkey"}“ entfernen`}
                  onClick={() => setRemoving(passkey)}
                >
                  Entfernen
                </button>
              )}
            </div>
          </div>
        ))
      )}
      {!entfernbar && (
        <p className="small muted" style={{ margin: 0 }}>
          Solange du dich nur mit Passkey anmeldest, bleiben mindestens zwei Passkeys.
        </p>
      )}
      <div className="actions">
        <button type="button" className="btn" disabled={busy} onClick={() => setNaming({ kind: "add", name: suggestPasskeyName() })}>
          Passkey hinzufügen
        </button>
      </div>
      {naming && (
        <PasskeyNameDialog
          target={naming}
          save={(name) => savePasskeyName(naming, name)}
          onDone={() => {
            setNaming(null);
            action.setNotice({ tone: "ok", text: naming.kind === "add" ? "Passkey hinzugefügt." : "Passkey umbenannt." });
          }}
          onClose={() => setNaming(null)}
        />
      )}
      <NurPasskey passkeys={passkeys.length} nurPasskey={user.nurPasskey} mitPasskey={user.mitPasskey} role={user.role} busy={busy} run={action.run} />
      <ConfirmDialog
        open={removing !== null}
        title={removing?.name ? `Passkey „${removing.name}“ entfernen?` : "Passkey entfernen?"}
        confirmLabel="Entfernen"
        danger
        onConfirm={() => {
          if (removing) void action.run(() => unwrap(authClient.passkey.deletePasskey({ id: removing.id })), "Passkey entfernt.");
        }}
        onClose={() => setRemoving(null)}
      >
        <p>
          Mit diesem Passkey kannst du dich danach nicht mehr anmelden.{" "}
          {user.nurPasskey
            ? "Die Anmeldung mit einem anderen Passkey bleibt möglich."
            : "Die Anmeldung mit Passwort oder einem anderen Passkey bleibt möglich."}
        </p>
      </ConfirmDialog>
      <NoticeBanner notice={notice} />
    </section>
  );
}
