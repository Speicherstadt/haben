import type { getMailSettings } from "../server/functions/mail.ts";
import { formatDateTime } from "../lib/format.ts";
import { ErrorBanner } from "./ErrorBanner.tsx";
import { Field } from "./Field.tsx";

type Data = Awaited<ReturnType<typeof getMailSettings>>;

/** Server, Port und Verschlüsselung; der Port bleibt Text, solange er im Feld steht */
export type SmtpServer = { host: string; port: string; secure: boolean };

/** Suche nach Zustellberichten im selben Postfach (#4222), ab Werk aus, mit dem Stand des stündlichen Laufs */
function BounceCheck({ enabled, status }: { enabled: boolean; status: Data["bounceCheck"] }) {
  return (
    <>
      <div className="checkbox-hinted">
        <label className="checkbox">
          <input type="checkbox" name="bounceCheck" defaultChecked={enabled} aria-describedby="bounce-check-hint" />
          Unzustellbare Rechnungen, Angebote und Mahnungen melden
        </label>
        <span id="bounce-check-hint" className="field-hint">
          Kommt eine E-Mail nicht an, steht das am Beleg und unter „Zu erledigen“. Haben sucht dafür stündlich im Posteingang nach Zustellberichten, den
          automatischen Antworten der Mailserver, und ändert dort nichts.
          <span style={{ display: "block" }}>
            <strong>Keine Meldung heißt nicht, dass die E-Mail angekommen ist:</strong> Nicht jeder Mailserver schickt einen Bericht.
          </span>
          {enabled && (
            <span style={{ display: "block" }}>
              {status?.checkedAt ? `Zuletzt durchgesehen: ${formatDateTime(status.checkedAt)}.` : "Noch nicht durchgesehen."}
            </span>
          )}
        </span>
      </div>
      {status?.lastError && (
        <ErrorBanner title="Suche nach Zustellberichten" detail={status.lastError}>
          Bis sie gelingt, meldet Haben keine unzustellbaren E-Mails. Prüfe IMAP-Server, Benutzername und Passwort.
        </ErrorBanner>
      )}
    </>
  );
}

/** Felder für den Versand über SMTP: Anbieter als Vorlage, Server und Anmeldung */
export function MailSmtpFields({
  stored,
  presets,
  bounceCheck,
  server,
  set,
}: {
  stored: Data["settings"];
  presets: Data["presets"];
  bounceCheck: Data["bounceCheck"];
  server: SmtpServer;
  set: (patch: Partial<SmtpServer>) => void;
}) {
  function preset(key: string) {
    const p = presets[key as keyof typeof presets];
    if (!p) return;
    set({ host: p.host, port: String(p.port), secure: p.secure });
  }

  return (
    <>
      <Field label="Anbieter">
        {(control) => (
          <select {...control} defaultValue="" onChange={(e) => preset(e.target.value)}>
            <option value="">Eigener Server</option>
            {Object.entries(presets).map(([key, p]) => (
              <option key={key} value={key}>
                {p.label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className="form-row cols-server">
        <Field label="SMTP-Server">
          {(control) => (
            <input {...control} name="host" value={server.host} onChange={(e) => set({ host: e.target.value })} placeholder="smtp.gmail.com" required />
          )}
        </Field>
        <Field label="Port">
          {(control) => (
            <input
              {...control}
              name="port"
              value={server.port}
              onChange={(e) => set({ port: e.target.value.replace(/\D/g, "") })}
              inputMode="numeric"
              required
            />
          )}
        </Field>
        <Field label="Verschlüsselung">
          {(control) => (
            <select {...control} value={server.secure ? "tls" : "starttls"} onChange={(e) => set({ secure: e.target.value === "tls" })}>
              <option value="tls">TLS (meist Port 465)</option>
              <option value="starttls">STARTTLS (meist Port 587)</option>
            </select>
          )}
        </Field>
      </div>
      <div className="form-row cols-2">
        <Field label="Benutzername">
          {(control) => <input {...control} name="username" defaultValue={stored?.username ?? ""} autoComplete="off" required />}
        </Field>
        <Field label="Passwort">
          {(control) => (
            <input
              {...control}
              name="password"
              type="password"
              autoComplete="new-password"
              placeholder={stored?.transport === "smtp" ? "unverändert lassen" : undefined}
            />
          )}
        </Field>
      </div>
      <div className="form-row cols-2">
        <Field
          label="Gesendete Mails ablegen in Ordner"
          hint="Leer lassen: keine Ablage. Sonst liegt jede gesendete Mail als gelesen in diesem Ordner deines Postfachs."
        >
          {(control) => <input {...control} name="sentFolder" defaultValue={stored?.sentFolder ?? ""} placeholder="Gesendet" />}
        </Field>
        <Field label="IMAP-Server" hint="Leer lassen: SMTP-Server mit „imap.“ statt „smtp.“, Port 993">
          {(control) => <input {...control} name="imapHost" defaultValue={stored?.imapHost ?? ""} />}
        </Field>
      </div>
      <BounceCheck enabled={stored?.bounceCheck ?? false} status={bounceCheck} />
    </>
  );
}
