import {
  formatEuro,
  formatPercent,
  parsePercent,
  periodLabel,
  periodsLabel,
  prozentText,
  RUECKLAGE_SATZ_MAX,
  type BasisPoints,
  type Cents,
  type Ruecklage,
} from "@haben/core";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, type ReactNode, useState } from "react";
import { formatDate, formatZeitraumAbJahresanfang } from "../lib/format.ts";
import { bankstandText } from "../lib/letzter-bankstand.ts";
import { darf, siehtSeite } from "../lib/rollen.ts";
import { ergebnisText, ergebnisZusatz, type RuecklageSpeichern, useRuecklageSpeichern } from "../lib/use-ruecklage-speichern.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { saveRuecklageSatz } from "../server/functions/liquiditaet.ts";
import type { SteuerRuecklageBericht } from "../server/modules/liquiditaet/index.ts";
import { Field } from "./Field.tsx";
import { GewinnanteileAbschnitt, gewinnanteileZuPruefen } from "./GewinnanteileForm.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { ScrollTable } from "./ScrollTable.tsx";
import { Status } from "./Status.tsx";

const ANRECHNUNG =
  "Die Gewerbesteuer kann die Einkommensteuer mindern (§ 35 EStG). Stammt dein Prozentsatz aus einem Bescheid mit dieser Ermäßigung, ist sie schon berücksichtigt. Stammt er aus einem Jahr ohne Gewerbesteuer, legst du womöglich zu viel zurück.";

/**
 * Steuer-Rücklage (#1629) auf der Seite Liquidität, nur im Einzelunternehmen: was für Einkommen-, Gewerbe- und Umsatzsteuer
 * zurückzulegen ist und ob die Konten reichen. Der Inhaber trägt Prozentsatz und Gewinnanteile aus Gesellschaften (#4219) ein,
 * die Steuerberatung sieht nur die Rechnung.
 */
export function SteuerRuecklageKarte({ bericht, heute, rolle }: { bericht: SteuerRuecklageBericht; heute: string; rolle: string }) {
  const { jahr, satz, ergebnis } = bericht;
  return (
    <section className="card" aria-labelledby="liq-ruecklage-titel">
      <h2 id="liq-ruecklage-titel">Steuer-Rücklage {jahr}</h2>
      <p className="small muted" style={{ margin: 0, maxWidth: 760 }}>
        Die Schätzung umfasst deinen Anteil vom Gewinn und die offene {bericht.gewerbe && typeof bericht.gewerbe === "object" && "Gewerbe- und "}Umsatzsteuer.
        Gezahlte Vorauszahlungen sind abgezogen. Haben berechnet die Einkommensteuer nicht und bucht hier nichts.
      </p>
      {ergebnis && satz !== null && (
        <>
          <Ergebnis ergebnis={ergebnis} gewerbe={bericht.gewerbe} />
          <div className="liq-ruecklage">
            <Rechnung bericht={bericht} ergebnis={ergebnis} satz={satz} heute={heute} />
            <Konten bericht={bericht} fehlt={ergebnis.fehlt} rolle={rolle} />
          </div>
          <Hinweise bericht={bericht} rolle={rolle} />
        </>
      )}
      {darf(rolle, "inhaber") ? <Eingaben bericht={bericht} /> : satz === null && <p style={{ margin: 0 }}>Noch kein Prozentsatz eingetragen.</p>}
    </section>
  );
}

/** „Gedeckt“ oder „Es fehlen …“; ohne bekannten Kontostand steht unter den Konten, was zu tun ist */
function Ergebnis({ ergebnis, gewerbe }: { ergebnis: Ruecklage; gewerbe: SteuerRuecklageBericht["gewerbe"] }) {
  const { fehlt } = ergebnis;
  if (fehlt === null) return null;
  return (
    <p className="liq-ruecklage-ergebnis" style={{ margin: 0 }}>
      <Status tone={fehlt > 0 ? "warn" : "ok"} emphasis={fehlt > 0 ? "notice" : undefined} detail={ergebnisZusatz(gewerbe)} inline>
        {ergebnisText(ergebnis)}
      </Status>
    </p>
  );
}

/** `stand`: ein Kontostand, im Minus in der Farbe für Gefahr (DESIGN.md); Abzüge in der Rechnung bleiben schwarz */
function Zeile({ name, betrag, stand = false }: { name: ReactNode; betrag: Cents | null; stand?: boolean }) {
  return (
    <tr>
      <th scope="row">{name}</th>
      <td className={stand && betrag !== null && betrag < 0 ? "num betrag-negativ" : "num"}>{betrag === null ? "unbekannt" : formatEuro(betrag)}</td>
    </tr>
  );
}

function Rechnung({ bericht, ergebnis, satz, heute }: { bericht: SteuerRuecklageBericht; ergebnis: Ruecklage; satz: BasisPoints; heute: string }) {
  const { jahr, gewinn, gewinnanteile, gezahlt, gewerbe, umsatzsteuer, sondervorauszahlungen } = bericht;
  const gewst = typeof gewerbe === "object" ? gewerbe : null;
  return (
    <ScrollTable className="report-table" aria-label="Zurückzulegen">
      <tbody>
        <Zeile name={`Gewinn ${formatZeitraumAbJahresanfang(heute)}`} betrag={gewinn} />
        {gewinnanteile && (
          <Zeile
            name={
              <>
                Gewinnanteile aus Gesellschaften, geschätzt ({formatEuro(gewinnanteile.imJahr)} im Jahr)
                {gewinnanteileZuPruefen(bericht) && (
                  <div>
                    <Status tone="warn" emphasis="notice" detail={`Schätzung aus ${gewinnanteile.jahr}`}>
                      Bitte prüfen
                    </Status>
                  </div>
                )}
              </>
            }
            betrag={gewinnanteile.bisHeute}
          />
        )}
        <Zeile name={`Davon ${formatPercent(satz)}`} betrag={ergebnis.anteil} />
        <Zeile name={gewst ? `Vorauszahlungen ${jahr} für Einkommensteuer, Soli und Kirchensteuer` : `Gezahlte Vorauszahlungen ${jahr}`} betrag={-gezahlt} />
        <Zeile name="Noch für die Einkommensteuer" betrag={ergebnis.einkommensteuer} />
        {gewst && (
          <>
            <Zeile name={`Gewerbesteuer (Hebesatz ${prozentText(gewst.hebesatz)} %)`} betrag={gewst.betrag} />
            <Zeile name="Gezahlte Gewerbesteuer-Vorauszahlungen" betrag={-gewst.gezahlt} />
            <Zeile name="Noch für die Gewerbesteuer" betrag={ergebnis.gewerbesteuer} />
          </>
        )}
        <Zeile name={umsatzsteuer.bis ? `Offene Umsatzsteuer bis ${periodLabel(umsatzsteuer.bis)}` : "Offene Umsatzsteuer"} betrag={umsatzsteuer.betrag} />
        {sondervorauszahlungen.map((s) => (
          <Zeile key={s.jahr} name={`USt-Sondervorauszahlung ${s.jahr}`} betrag={s.betrag} />
        ))}
      </tbody>
      <tfoot>
        <Zeile name="Zurückzulegen" betrag={ergebnis.bedarf} />
      </tfoot>
    </ScrollTable>
  );
}

/** Name des Kontos und von wann sein Stand ist; nennt der letzte Import keinen Kontostand, woher er kommt (#4343) */
export function kontoMitStand({ name, stand, datum, bankstand }: SteuerRuecklageBericht["konten"][number]): string {
  if (stand === null) return name;
  if (bankstand) return `${name}, ${bankstandText(bankstand)}`;
  return datum ? `${name}, Stand ${formatDate(datum)}` : name;
}

function Konten({ bericht, fehlt, rolle }: { bericht: SteuerRuecklageBericht; fehlt: Cents | null; rolle: string }) {
  const { konten, vorhanden } = bericht;
  if (konten.length === 0)
    return (
      <p className="small" style={{ margin: 0 }}>
        Kein Konto hat den Zweck „Steuerkonto“ oder „Rücklagen“, deshalb fehlt der Vergleich mit dem Kontostand. Den Zweck legst du unter Bank bei „Name und
        Zweck“ fest.
        {siehtSeite(rolle, "/bank") && (
          <>
            {" "}
            <Link to="/bank">Zur Bank</Link>
          </>
        )}
      </p>
    );
  return (
    <ScrollTable className="report-table" aria-label="Steuer- und Rücklagekonten">
      <tbody>
        {konten.map((k) => (
          <Zeile key={k.id} name={kontoMitStand(k)} betrag={k.stand} stand />
        ))}
      </tbody>
      {vorhanden !== null && fehlt !== null && (
        <tfoot>
          <Zeile name="Vorhanden" betrag={vorhanden} stand />
        </tfoot>
      )}
    </ScrollTable>
  );
}

/** Was die Schätzung nicht weiß, das Wichtigste zuerst */
export function ruecklageHinweise(bericht: SteuerRuecklageBericht): string[] {
  const { jahr, gewinnanteile, gezahlt, keineVorauszahlungen, gewerbe, umsatzsteuer, konten, ergebnis } = bericht;
  const { ohneVoranmeldung, laufendAb, befreitBis, befreit } = umsatzsteuer;
  return [
    ...(ohneVoranmeldung.length > 0
      ? [
          `Die Umsatzsteuer für ${periodsLabel(ohneVoranmeldung)} ist nach deinen Buchungen eingerechnet, weil die Voranmeldung noch fehlt. Schon anders abgegeben und bezahlt? Vermerke beides unter Umsatzsteuer.`,
        ]
      : []),
    ...(laufendAb ? [`Die Umsatzsteuer ab ${periodLabel(laufendAb)} ist noch nicht eingerechnet, weil der Zeitraum noch läuft.`] : []),
    ...(befreit ? ["Du gibst keine Umsatzsteuer-Voranmeldung ab: Die Umsatzsteuer kommt erst mit der Jahreserklärung und fehlt hier."] : []),
    ...(befreitBis
      ? [`Bis ${periodLabel(befreitBis)} warst du von der Voranmeldung befreit: Diese Umsatzsteuer kommt erst mit der Jahreserklärung und fehlt hier.`]
      : []),
    ...(keineVorauszahlungen && gezahlt === 0
      ? [`Nach deinen Angaben sind keine Vorauszahlungen festgesetzt. Die ganze Einkommensteuer für ${jahr} kommt dann auf einmal mit dem Bescheid.`]
      : []),
    ...(ergebnis && gezahlt > ergebnis.anteil ? ["Du hast mehr vorausgezahlt als deinen Anteil vom Gewinn. Die Umsatzsteuer mindert das nicht."] : []),
    ...konten.filter((k) => k.stand === null).map((k) => `Für ${k.name} kennt Haben keinen Kontostand; das Konto zählt hier nicht mit.`),
    `Abgezogen sind nur Vorauszahlungen, die du im Bankabgleich für ${jahr} zugeordnet hast. Einkommensteuer, Soli und Kirchensteuer vom Privatkonto fehlen.`,
    ...(gewinnanteile && gewerbe && typeof gewerbe === "object"
      ? ["Die Gewerbesteuer rechnet nur mit dem Gewinn deines Betriebs, ohne die Gewinnanteile (§ 8 Nr. 8, § 9 Nr. 2 GewStG)."]
      : []),
    ...(gewerbe === "mehrereBetriebe" ? ["Bei mehreren Betrieben ist die Gewerbesteuer nicht eingerechnet. Leg dafür gesondert etwas zurück."] : []),
    `Stehen für ${jahr - 1} noch der Steuerbescheid oder die Umsatzsteuer-Jahreserklärung aus, leg auch dafür etwas zurück.`,
  ];
}

function Hinweise({ bericht, rolle }: { bericht: SteuerRuecklageBericht; rolle: string }) {
  const jahreserklaerung = siehtSeite(rolle, `/jahreserklaerung/${bericht.jahr}`);
  const { gewerbe } = bericht;
  return (
    <ul className="small muted liq-hinweise">
      {gewerbe === "ohneHebesatz" && (
        <li>
          Die Gewerbesteuer ist nicht eingerechnet, weil der Hebesatz der Gemeinde fehlt.{" "}
          {jahreserklaerung && (
            <Link to="/jahreserklaerung/$jahr" params={{ jahr: String(bericht.jahr) }} hash="gewerbesteuer">
              Hebesatz in der Jahreserklärung {bericht.jahr} eintragen
            </Link>
          )}
        </li>
      )}
      {gewerbe && typeof gewerbe === "object" && gewerbe.vorgeschlagen && (
        <li>
          {jahreserklaerung
            ? "Haben rechnet mit dem Vorschlag aus dem Vorjahr. Prüfe Hebesatz und Gewerbeverlust in der Jahreserklärung."
            : "Für Hebesatz und Gewerbeverlust gilt der Vorschlag aus dem Vorjahr."}
        </li>
      )}
      {gewerbe && !darf(rolle, "inhaber") && <li>{ANRECHNUNG}</li>}
      {ruecklageHinweise(bericht).map((h, i) => (
        <li key={h}>
          {h}
          {i === 0 && bericht.umsatzsteuer.ohneVoranmeldung.length > 0 && siehtSeite(rolle, "/umsatzsteuer") && (
            <>
              {" "}
              <Link to="/umsatzsteuer">Zur Voranmeldung</Link>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Eingabe des Felds: leer heißt kein Prozentsatz (satz null); fehler sagt, was zu tun ist */
export function ruecklageSatzEingabe(wert: string): { satz: BasisPoints | null; fehler: string | null } {
  if (wert.trim() === "") return { satz: null, fehler: null };
  const satz = parsePercent(wert);
  // Dieselbe Grenze wie die Server-Funktion, damit die Meldung am Feld steht
  if (satz === null || satz > RUECKLAGE_SATZ_MAX)
    return { satz: null, fehler: "Trag einen Prozentsatz von 0 bis 100 ein, etwa 32,5, oder lass das Feld leer." };
  return { satz, fehler: null };
}

function Eingaben({ bericht }: { bericht: SteuerRuecklageBericht }) {
  const speicher = useRuecklageSpeichern(bericht);
  return (
    <>
      <SatzForm bericht={bericht} speicher={speicher("satz")} />
      {bericht.satz !== null && <GewinnanteileAbschnitt bericht={bericht} speicher={speicher("gewinnanteile")} />}
    </>
  );
}

function SatzForm({ bericht, speicher }: { bericht: SteuerRuecklageBericht; speicher: RuecklageSpeichern }) {
  const { satz, gewinnanteile } = bericht;
  const save = useServerFn(saveRuecklageSatz);
  const [wert, setWert] = useState(satz === null ? "" : formatPercent(satz).replace(/\s*%$/, ""));
  const eingabe = ruecklageSatzEingabe(wert);
  const { form, error, check } = useSubmitCheck({ ruecklageSatz: eingabe.fehler });

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check()) return;
    await speicher.speichern(() => save({ data: { satz: eingabe.satz } }), eingabe.satz === null ? "Prozentsatz entfernt." : "Prozentsatz gespeichert.");
  }

  return (
    <form ref={form} className="stack" style={{ gap: 12 }} onSubmit={(e) => void onSubmit(e)} noValidate>
      <div className="form-row liq-ruecklage-satz">
        <Field
          label="Anteil vom Gewinn (%)"
          hint={
            <>
              Für Einkommensteuer, Soli und Kirchensteuer. Ohne weitere Einkünfte kannst du die Steuer laut Bescheid durch den damaligen Gewinn
              {gewinnanteile && " samt Gewinnanteilen"} teilen. Leer heißt keine Berechnung.{bericht.gewerbe && ` ${ANRECHNUNG}`}
            </>
          }
          error={error("ruecklageSatz")}
        >
          {(control) => <input {...control} name="ruecklageSatz" inputMode="decimal" className="num" value={wert} onChange={(e) => setWert(e.target.value)} />}
        </Field>
      </div>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={speicher.busy}>
          Prozentsatz speichern
        </button>
      </div>
      <NoticeBanner notice={speicher.notice} />
    </form>
  );
}
