import { amountError, type Bargruendung, formatDecimal, parseEuro } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { elsterNotice } from "../../lib/elster.ts";
import { formatDate } from "../../lib/format.ts";
import { gruendungAus } from "../../lib/gruendung.ts";
import { useAction } from "../../lib/use-action.ts";
import { useElsterAuftrag } from "../../lib/use-elster-auftrag.ts";
import { useSubmitCheck } from "../../lib/use-submit-check.ts";
import { submitEroeffnungsbilanzFn } from "../../server/functions/abschluss.ts";
import type { UnklareUebermittlung } from "../../server/modules/elster/index.ts";
import { AussenVermerk, type EbilanzData, OffenePunkte, Verlauf } from "../Ebilanz.tsx";
import { ElsterSubmit, type ElsterSetup } from "../ElsterSubmit.tsx";
import { Field } from "../Field.tsx";
import { ERST_KLAEREN, UebermittlungKlaeren } from "../UebermittlungKlaeren.tsx";

interface EroeffnungsbilanzStand extends Pick<EbilanzData, "issues" | "history" | "sent" | "vermerk"> {
  /** Gründungstag */
  stichtag: string;
  rechtsform: "gmbh" | "ug";
  nameFehlt: boolean;
  /** Aus der Gründungsbuchung; sonst fragt der Abschnitt nach dem Stammkapital */
  gebucht: boolean;
  vorschlag: Bargruendung | null;
}

/**
 * Eröffnungsbilanz im Jahr der Gründung (#4172): als PDF und an das Finanzamt, getrennt von der E-Bilanz des Jahres. Ohne
 * Gründungsbuchung fragt sie nach dem Stammkapital und bucht nichts.
 */
export function Eroeffnungsbilanz({
  year,
  bilanz,
  setup,
}: {
  year: number;
  bilanz: EroeffnungsbilanzStand;
  setup: ElsterSetup & { unklar: UnklareUebermittlung | null };
}) {
  const { stichtag, gebucht, sent, vermerk } = bilanz;
  const router = useRouter();
  const submit = useServerFn(submitEroeffnungsbilanzFn);
  const abwarten = useElsterAuftrag();
  const { busy, notice, setNotice, run } = useAction();
  const { angaben, setAngaben, gruendung, fehler } = useAngaben(bilanz);
  const { form, error, check } = useSubmitCheck(fehler);

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 24, alignItems: "start" }}>
      <section ref={form} className="card" aria-labelledby="eroeffnungsbilanz-heading">
        <h2 id="eroeffnungsbilanz-heading" style={{ margin: 0 }}>
          Eröffnungsbilanz zum {formatDate(stichtag)}
        </h2>
        <p className="small muted" style={{ margin: 0, maxWidth: 760 }}>
          Das PDF unterschreibt die Geschäftsführung mit Datum (§ 242 Abs. 1 HGB), das Finanzamt bekommt die Bilanz elektronisch (§ 5b Abs. 1 EStG).
          {!gebucht && " Am Gründungstag ist kein Stammkapital gebucht: Trag es hier ein, Haben bucht dabei nichts."}
        </p>
        {!gebucht && (
          <>
            <Field label="Stammkapital (€)" hint="Laut Gesellschaftsvertrag, nur bei Bareinlagen." error={error("stammkapital")}>
              {(control) => (
                <input
                  {...control}
                  inputMode="decimal"
                  value={angaben.stammkapital}
                  onChange={(e) => setAngaben({ ...angaben, stammkapital: e.target.value })}
                />
              )}
            </Field>
            {bilanz.rechtsform === "gmbh" && (
              <Field label="Davon sofort einzuzahlen (€)" hint="Leer, wenn alles." error={error("eingefordert")}>
                {(control) => (
                  <input
                    {...control}
                    inputMode="decimal"
                    value={angaben.eingefordert}
                    onChange={(e) => setAngaben({ ...angaben, eingefordert: e.target.value })}
                  />
                )}
              </Field>
            )}
          </>
        )}
        <OffenePunkte label="Offene Punkte der Eröffnungsbilanz" issues={bilanz.issues} />
        {!bilanz.nameFehlt && (
          <div className="actions" style={{ justifyContent: "flex-start" }}>
            <a className="btn" href={pdfAdresse(gebucht ? undefined : gruendung)} download onClick={(event) => !check() && event.preventDefault()}>
              Eröffnungsbilanz als PDF herunterladen
            </a>
          </div>
        )}
        {bilanz.history.length > 0 && <Verlauf label="Verlauf der Eröffnungsbilanz" history={bilanz.history} />}
      </section>
      <div className="stack">
        <UebermittlungKlaeren unklar={setup.unklar} />
        {!vermerk && (
          <ElsterSubmit
            setup={setup}
            title="Eröffnungsbilanz übermitteln"
            ready={bilanz.issues.length === 0}
            busy={busy}
            notice={notice}
            lockedHint={setup.unklar ? ERST_KLAEREN : sent ? "Schon übermittelt. Eine berichtigte Eröffnungsbilanz geht über die Steuerberatung." : undefined}
            bestaetigung={{
              titel: "Eröffnungsbilanz verbindlich senden?",
              text: "Die Eröffnungsbilanz geht verbindlich an das Finanzamt.",
              fakten: [
                { label: "Meldung", value: "Eröffnungsbilanz" },
                { label: "Stichtag", value: formatDate(stichtag) },
              ],
            }}
            footer="„Nur prüfen“ sendet nichts. Die PIN wird nicht gespeichert."
            pruefen={() => check()}
            onSubmit={(kind, pin) =>
              run(async () => {
                const result = await abwarten(submit({ data: { year, kind, pin, gruendung: gebucht ? undefined : gruendung } }));
                setNotice(elsterNotice(kind, result, "Übermittelt."));
                await router.invalidate();
              })
            }
          />
        )}
        {!sent && !setup.unklar && (
          <AussenVermerk art="eroeffnungsbilanz" year={year} stichtag={stichtag} vermerk={vermerk} offenAnfangs={false}>
            Hat die Steuerberatung die Eröffnungsbilanz übermittelt, hältst du hier den Tag fest.
          </AussenVermerk>
        )}
      </div>
    </div>
  );
}

/** Felder ohne Gründungsbuchung, vorbelegt mit dem Vorschlag; mit Buchung gibt es nichts einzutragen und keinen Fehler */
function useAngaben({ gebucht, vorschlag, rechtsform, stichtag }: EroeffnungsbilanzStand) {
  const [angaben, setAngaben] = useState({
    stammkapital: vorschlag ? formatDecimal(vorschlag.stammkapital) : "",
    eingefordert: vorschlag && vorschlag.eingefordert !== vorschlag.stammkapital ? formatDecimal(vorschlag.eingefordert) : "",
  });
  const { gruendung, fehler } = gruendungAus({ ...angaben, tag: stichtag }, rechtsform, stichtag);
  // Anders als beim Einrichten ist das Stammkapital hier Pflicht
  const stammkapital =
    parseEuro(angaben.stammkapital) === null ? amountError("das Stammkapital", rechtsform === "ug" ? 1_000_00 : 25_000_00) : fehler.stammkapital;
  return {
    angaben,
    setAngaben,
    gruendung: gruendung && { stammkapital: gruendung.stammkapital, eingefordert: gruendung.eingefordert },
    fehler: gebucht ? { stammkapital: null, eingefordert: null } : { stammkapital, eingefordert: fehler.eingefordert },
  };
}

const pdfAdresse = (gruendung: Bargruendung | undefined) =>
  `/api/eroeffnungsbilanz${gruendung ? `?stammkapital=${gruendung.stammkapital}&eingefordert=${gruendung.eingefordert}` : ""}`;
