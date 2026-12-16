import { getRouteApi } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { authClient } from "../lib/auth-client.ts";
import { checkTwoFactorError } from "../lib/two-factor.ts";
import { useAction } from "../lib/use-action.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { Field } from "./Field.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { RecoveryCodes } from "./RecoveryCodes.tsx";
import { TwoFactorSetup } from "./TwoFactorSetup.tsx";
import "./two-factor.css";

const app = getRouteApi("/_app");

type Action = "enable" | "codes" | "disable";
export function TwoFactorCard() {
  const { data, isPending, error } = authClient.useSession();
  const { user } = app.useRouteContext();
  const [action, setAction] = useState<Action | null>(null);
  const [setup, setSetup] = useState<{ totpURI: string; backupCodes: string[] } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const enabled = data?.user.twoFactorEnabled === true;
  return (
    <section className="card" aria-labelledby="two-factor-heading">
      <h2 id="two-factor-heading">Authenticator-App</h2>
      <p className="small muted">Ein zusätzlicher Code schützt deine Anmeldung mit Passwort. Mit Passkey meldest du dich ohne zusätzlichen Code an.</p>
      {isPending ? (
        <p>Status wird geladen …</p>
      ) : error || !data ? (
        <p role="alert">Der Status konnte nicht geladen werden. Bitte erneut anmelden.</p>
      ) : setup ? (
        <TwoFactorSetup uri={setup.totpURI} codes={setup.backupCodes} onCancel={() => setSetup(null)} />
      ) : action ? (
        <FactorPassword
          action={action}
          onCancel={() => setAction(null)}
          onSetup={(result) => {
            setSetup(result);
            setAction(null);
          }}
          onCodes={(result) => {
            setCodes(result);
            setAction(null);
          }}
        />
      ) : (
        <div className="stack">
          <p>
            {enabled
              ? "Der zusätzliche Schutz ist aktiviert."
              : user.nurPasskey
                ? "Die Anmeldung mit Passwort ist für diesen Zugang abgeschaltet. Ein zusätzlicher Code ist erst nötig, wenn du Passwörter wieder zulässt."
                : "Der zusätzliche Schutz ist noch nicht aktiviert."}
          </p>
          {codes && <RecoveryCodes codes={codes} />}
          {(enabled || !user.nurPasskey) && (
            <div className="actions">
              {enabled ? (
                <>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setCodes(null);
                      setAction("codes");
                    }}
                  >
                    Neue Wiederherstellungscodes
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => {
                      setCodes(null);
                      setAction("disable");
                    }}
                  >
                    Authenticator entfernen
                  </button>
                </>
              ) : (
                <button type="button" className="btn btn-primary" onClick={() => setAction("enable")}>
                  Authenticator einrichten
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

type PasswordProps = {
  action: Action;
  onCancel: () => void;
  onSetup: (data: { totpURI: string; backupCodes: string[] }) => void;
  onCodes: (codes: string[]) => void;
};

async function changeFactor({ action, onSetup, onCodes }: PasswordProps, password: string) {
  if (action === "enable") {
    const result = await authClient.twoFactor.enable({ password, method: "totp" });
    checkTwoFactorError(result.error);
    if (result.data?.method === "totp") onSetup({ totpURI: result.data.totpURI, backupCodes: result.data.backupCodes });
  } else if (action === "codes") {
    const result = await authClient.twoFactor.generateBackupCodes({ password });
    checkTwoFactorError(result.error);
    if (result.data) onCodes(result.data.backupCodes);
  } else {
    checkTwoFactorError((await authClient.twoFactor.disable({ password })).error);
    window.location.assign("/login");
  }
}

function FactorPassword(props: PasswordProps) {
  const { action, onCancel } = props;
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState(false);
  const { busy, notice, run } = useAction();
  const { form, error, check } = useSubmitCheck({ password: password ? null : "Gib dein Passwort ein." });
  const label = action === "enable" ? "Einrichtung beginnen" : action === "codes" ? "Codes ersetzen" : "Authenticator entfernen";
  async function execute() {
    await run(async () => {
      await changeFactor(props, password);
      setPassword("");
    });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !check()) return;
    if (action === "enable") void execute();
    else setConfirm(true);
  }
  return (
    <form ref={form} className="stack" onSubmit={submit} noValidate>
      <Field label="Passwort" error={error("password")}>
        {(control) => (
          <input
            {...control}
            name="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            autoFocus
            required
          />
        )}
      </Field>
      <div className="actions">
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>
          Abbrechen
        </button>
        <button type="submit" className={action === "disable" ? "btn btn-danger" : "btn btn-primary"} disabled={busy}>
          {label}
        </button>
      </div>
      <NoticeBanner notice={notice} />
      <ConfirmDialog
        open={confirm}
        title={action === "disable" ? "Authenticator entfernen?" : "Wiederherstellungscodes ersetzen?"}
        confirmLabel={label}
        danger
        onClose={() => setConfirm(false)}
        onConfirm={() => void execute()}
      >
        <p>
          {action === "disable"
            ? "Der zusätzliche Schutz für die Passwort-Anmeldung entfällt. Alle Sitzungen werden abgemeldet."
            : "Alle bisherigen Wiederherstellungscodes werden ungültig. Sichere die neuen Codes anschließend."}
        </p>
      </ConfirmDialog>
    </form>
  );
}
