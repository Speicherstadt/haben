import { useId, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import type { TokenScope } from "../server/modules/mcp/index.ts";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { Accordion } from "./Accordion.tsx";
import { Field } from "./Field.tsx";
import { EinklappAbschnitt } from "./firma/EinklappAbschnitt.tsx";
import {
  bereichStufe,
  ERWEITERTE_RECHTE,
  erweiterteKurzstatus,
  FESTSCHREIBEN_SCOPE,
  GUELTIGKEIT_OPTIONEN,
  MCP_SCOPE,
  rechteZaehlerText,
  REST_BEREICHE,
  scopesFuerVorlage,
  setzeBereichStufe,
  setzeScope,
  VORLAGE_OPTIONEN,
  type RestBereich,
  type TokenVorlageId,
} from "./mcp-token-rechte.ts";
import { Segmented } from "./Segmented.tsx";
import { Select } from "./Select.tsx";

export interface NeuesTokenEingabe {
  name: string;
  days: 30 | 90 | 365;
  scopes: TokenScope[];
  finalizeSource: string | null;
}

/**
 * Neues Token: Name, Gültigkeit, Vorlage und nach Bereichen geordnete Rechte (#3585). Das Recht zum Festschreiben gilt nur
 * für eine Quelle, aus der schon Rechnungen kommen (#1918); ohne solche Rechnungen lässt es sich nicht wählen.
 */
export function TokenAnlegen({ quellen, busy, onCreate }: { quellen: string[]; busy: boolean; onCreate: (eingabe: NeuesTokenEingabe) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [days, setDays] = useState<"30" | "90" | "365">("90");
  const [vorlage, setVorlage] = useState<TokenVorlageId>("mcp");
  const [selected, setSelected] = useState<Set<TokenScope>>(() => new Set([MCP_SCOPE]));
  const [finalizeSource, setFinalizeSource] = useState("");
  const [erweitertOffen, setErweitertOffen] = useState(false);

  const hatFestschreiben = selected.has(FESTSCHREIBEN_SCOPE);
  const {
    form,
    error: fieldError,
    check,
  } = useSubmitCheck({
    name: name.trim() === "" ? "Name fehlt." : null,
    scopes: selected.size === 0 ? "Bitte mindestens ein Recht wählen." : null,
    finalizeSource: hatFestschreiben && !finalizeSource ? "Bitte die Quelle wählen, deren Entwürfe das Token festschreiben darf." : null,
  });

  useFokusNachSperre(busy);

  const scopesErrorId = useId();
  const scopesError = fieldError("scopes");

  function onVorlageChange(wert: string) {
    const id = wert as TokenVorlageId;
    setVorlage(id);
    const neu = scopesFuerVorlage(id);
    if (!neu) return;
    setSelected(neu);
    if (!neu.has(FESTSCHREIBEN_SCOPE)) setFinalizeSource("");
  }

  function onBereichChange(bereich: RestBereich, stufe: "aus" | TokenScope) {
    if (bereichStufe(selected, bereich) === stufe) return;
    setSelected((aktuell) => setzeBereichStufe(aktuell, bereich, stufe));
    setVorlage("benutzerdefiniert");
  }

  function onScopeToggle(scope: TokenScope, aktiv: boolean) {
    setSelected((aktuell) => setzeScope(aktuell, scope, aktiv));
    setVorlage("benutzerdefiniert");
    if (scope === FESTSCHREIBEN_SCOPE && !aktiv) setFinalizeSource("");
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (hatFestschreiben && !finalizeSource && !erweitertOffen) {
      flushSync(() => setErweitertOffen(true));
    }
    if (!check()) return;
    const ok = await onCreate({
      name: name.trim(),
      days: Number(days) as 30 | 90 | 365,
      scopes: [...selected],
      finalizeSource: hatFestschreiben ? finalizeSource : null,
    });
    if (ok) {
      setName("");
      setDays("90");
      setVorlage("mcp");
      setSelected(new Set([MCP_SCOPE]));
      setFinalizeSource("");
      setErweitertOffen(false);
    }
  }

  return (
    <form ref={form} noValidate onSubmit={onSubmit} aria-label="Neues Token">
      <fieldset className="form-grid fieldset-plain" disabled={busy}>
        <TokenBasisFelder
          name={name}
          nameError={fieldError("name")}
          days={days}
          vorlage={vorlage}
          busy={busy}
          onNameChange={setName}
          onDaysChange={setDays}
          onVorlageChange={onVorlageChange}
        />

        <fieldset
          className="token-rechte fieldset-plain"
          aria-invalid={scopesError ? true : undefined}
          aria-describedby={scopesError ? scopesErrorId : undefined}
        >
          <legend className="small token-rechte-legende">Rechte</legend>

          <McpRechtZeile aktiv={selected.has(MCP_SCOPE)} busy={busy} onToggle={(aktiv) => onScopeToggle(MCP_SCOPE, aktiv)} />
          <RestApiMatrix selected={selected} busy={busy} onChange={onBereichChange} />

          <ErweiterteRechteAbschnitt
            selected={selected}
            quellen={quellen}
            finalizeSource={finalizeSource}
            finalizeSourceError={fieldError("finalizeSource")}
            offen={erweitertOffen}
            busy={busy}
            onOffen={setErweitertOffen}
            onToggle={onScopeToggle}
            onFinalizeSourceChange={setFinalizeSource}
          />
        </fieldset>

        <div className="token-fuss">
          {scopesError && (
            <p id={scopesErrorId} className="field-error" role="alert">
              {scopesError}
            </p>
          )}
          <p className="small muted token-zaehler">{rechteZaehlerText(selected.size)}</p>
          <div className="actions">
            <button type="submit" className="btn" disabled={busy}>
              Token anlegen
            </button>
          </div>
        </div>
      </fieldset>
    </form>
  );
}

function TokenBasisFelder({
  name,
  nameError,
  days,
  vorlage,
  busy,
  onNameChange,
  onDaysChange,
  onVorlageChange,
}: {
  name: string;
  nameError: string | undefined;
  days: "30" | "90" | "365";
  vorlage: TokenVorlageId;
  busy: boolean;
  onNameChange: (wert: string) => void;
  onDaysChange: (wert: "30" | "90" | "365") => void;
  onVorlageChange: (wert: string) => void;
}) {
  return (
    <>
      <Field label="Name" error={nameError}>
        {(control) => (
          <input
            {...control}
            name="name"
            value={name}
            onChange={(e) => onNameChange(e.currentTarget.value)}
            required
            maxLength={80}
            placeholder="Claude Code am Laptop"
          />
        )}
      </Field>
      <Field label="Gültig">
        {(control) => (
          <Select
            {...control}
            name="days"
            value={days}
            onChange={(wert) => onDaysChange(wert as "30" | "90" | "365")}
            options={GUELTIGKEIT_OPTIONEN}
            disabled={busy}
          />
        )}
      </Field>
      <Field label="Vorlage" className="token-vorlage">
        {(control) => <Select {...control} name="vorlage" value={vorlage} onChange={onVorlageChange} options={VORLAGE_OPTIONEN} disabled={busy} />}
      </Field>
    </>
  );
}

function McpRechtZeile({ aktiv, busy, onToggle }: { aktiv: boolean; busy: boolean; onToggle: (aktiv: boolean) => void }) {
  const hintId = useId();
  return (
    <div className="token-rechte-gruppe">
      <div className="token-rechte-kopf">KI-Assistent (MCP)</div>
      <div className="checkbox-hinted">
        <label className="checkbox">
          <input type="checkbox" checked={aktiv} disabled={busy} aria-describedby={hintId} onChange={(e) => onToggle(e.currentTarget.checked)} />
          <span>
            Buchhaltung lesen <span className="mono small muted">{MCP_SCOPE}</span>
          </span>
        </label>
        <span className="field-hint" id={hintId}>
          Für Claude Code, Claude Desktop oder lokale Modelle. Liest nur — bucht nicht und sendet nichts an ELSTER.
        </span>
      </div>
    </div>
  );
}

function RestApiMatrix({
  selected,
  busy,
  onChange,
}: {
  selected: ReadonlySet<TokenScope>;
  busy: boolean;
  onChange: (bereich: RestBereich, stufe: "aus" | TokenScope) => void;
}) {
  return (
    <div className="token-rechte-gruppe">
      <div className="token-rechte-kopf">REST-API nach Bereich</div>
      <p className="small muted token-rechte-hinweis">Schreibrechte schließen das Leserecht ihres Bereichs automatisch mit ein.</p>
      <div className="token-matrix">
        {REST_BEREICHE.map((bereich) => (
          <div key={bereich.id} className="token-matrix-zeile">
            <span className="token-matrix-bereich">{bereich.label}</span>
            <Segmented
              label={bereich.label}
              options={[...bereich.stufen]}
              value={bereichStufe(selected, bereich)}
              onChange={(stufe) => onChange(bereich, stufe)}
              disabled={busy}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

function ErweiterteRechteAbschnitt({
  selected,
  quellen,
  finalizeSource,
  finalizeSourceError,
  offen,
  busy,
  onOffen,
  onToggle,
  onFinalizeSourceChange,
}: {
  selected: ReadonlySet<TokenScope>;
  quellen: string[];
  finalizeSource: string;
  finalizeSourceError: string | undefined;
  offen: boolean;
  busy: boolean;
  onOffen: (offen: boolean) => void;
  onToggle: (scope: TokenScope, aktiv: boolean) => void;
  onFinalizeSourceChange: (quelle: string) => void;
}) {
  const basisId = useId();
  const quellenOptionen = quellen.map((quelle) => ({ value: quelle, label: quelle }));
  return (
    <Accordion inKarte>
      <EinklappAbschnitt
        id="mcp-erweiterte-rechte"
        titel="Erweiterte & buchungsrelevante Rechte"
        kurz={erweiterteKurzstatus(selected)}
        offen={offen}
        onOffen={onOffen}
      >
        <div className="token-erweitert-liste">
          {ERWEITERTE_RECHTE.map((recht) => {
            const istFestschreiben = recht.scope === FESTSCHREIBEN_SCOPE;
            const gesperrt = busy || (istFestschreiben && quellen.length === 0);
            const aktiv = selected.has(recht.scope);
            const hintId = `${basisId}-${recht.scope}`;
            return (
              <div key={recht.scope} className="checkbox-hinted" data-gesperrt={gesperrt && !busy ? "" : undefined}>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={aktiv}
                    disabled={gesperrt}
                    aria-describedby={hintId}
                    onChange={(e) => onToggle(recht.scope, e.currentTarget.checked)}
                  />
                  <span>
                    {recht.label} <span className="mono small muted">{recht.scope}</span>
                  </span>
                </label>
                <span className="field-hint" id={hintId}>
                  {recht.hint}
                  {istFestschreiben && quellen.length === 0 && " Erst wählbar, wenn ein Dienst Entwürfe mit externer Referenz angelegt hat."}
                </span>
                {istFestschreiben && aktiv && (
                  <div className="token-festschreiben-quelle">
                    <Field
                      label="Quelle zum Festschreiben"
                      hint="Das Token schreibt nur Entwürfe dieser Quelle (externalSource) fest, keine anderen."
                      error={finalizeSourceError}
                    >
                      {(control) => (
                        <Select
                          {...control}
                          name="finalizeSource"
                          value={finalizeSource || null}
                          onChange={onFinalizeSourceChange}
                          options={quellenOptionen}
                          placeholder="Quelle wählen"
                          required
                          disabled={busy}
                        />
                      )}
                    </Field>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </EinklappAbschnitt>
    </Accordion>
  );
}
