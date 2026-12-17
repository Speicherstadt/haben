import { formatEuro, MONTHS, periodKey, type JournalKennzahlen } from "@haben/core";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Erklaerung } from "../../components/Erklaerung.tsx";
import { FormDialog } from "../../components/FormDialog.tsx";
import { Icon } from "../../components/Icon.tsx";
import { ScrollTable } from "../../components/ScrollTable.tsx";
import { JahrAuswahl, ZeitraumAuswahl, Zeitraumwahl } from "../../components/Zeitraumwahl.tsx";
import { formatDate } from "../../lib/format.ts";
import { naheJahre, zeitraumSchritt } from "../../lib/jahre.ts";
import type { getBetriebeUmsatzsteuer } from "../../server/functions/reports.ts";
import { BetriebeSchalter } from "./-auswertungen-betriebe.tsx";
import { KZ_TEXT } from "./umsatzsteuer/-kennzahl-texte.ts";

type Bericht = NonNullable<Awaited<ReturnType<typeof getBetriebeUmsatzsteuer>>>;
type Gruppe = Bericht["gruppen"][number];

/** Zeilen der Kennzahlen wie in der Voranmeldung; Bemessung und Steuer je Zeile, soweit es sie gibt */
const ZEILEN: { kz: string; label: string; bemessung?: keyof JournalKennzahlen; steuer?: keyof JournalKennzahlen }[] = [
  { kz: "81", label: KZ_TEXT["81"], bemessung: "kz81", steuer: "tax81" },
  { kz: "86", label: KZ_TEXT["86"], bemessung: "kz86", steuer: "tax86" },
  { kz: "21", label: KZ_TEXT["21"], bemessung: "kz21" },
  { kz: "60", label: KZ_TEXT["60"], bemessung: "kz60" },
  { kz: "45", label: KZ_TEXT["45"], bemessung: "kz45" },
  { kz: "50", label: KZ_TEXT["50"], bemessung: "kz50" },
  { kz: "48", label: KZ_TEXT["48"], bemessung: "kz48" },
  { kz: "41", label: KZ_TEXT["41"], bemessung: "kz41" },
  { kz: "43", label: KZ_TEXT["43"], bemessung: "kz43" },
  { kz: "46 / 47", label: KZ_TEXT["46"], bemessung: "kz46", steuer: "kz47" },
  { kz: "84 / 85", label: KZ_TEXT["84"], bemessung: "kz84", steuer: "kz85" },
  { kz: "89", label: KZ_TEXT["89"], bemessung: "kz89", steuer: "tax89" },
  { kz: "93", label: KZ_TEXT["93"], bemessung: "kz93", steuer: "tax93" },
  { kz: "66", label: KZ_TEXT["66"], steuer: "kz66" },
  { kz: "67", label: KZ_TEXT["67"], steuer: "kz67" },
  { kz: "61", label: KZ_TEXT["61"], steuer: "kz61" },
  { kz: "62", label: KZ_TEXT["62"], steuer: "kz62" },
  { kz: "–", label: "Regulär besteuerte Umsätze zu 0 %, in keiner Kennzahl gemeldet", bemessung: "steuerfrei" },
];

/** Zeilen der Gruppe, die etwas tragen */
const belegteZeilen = (k: JournalKennzahlen) => ZEILEN.filter((z) => (z.bemessung && k[z.bemessung] !== 0) || (z.steuer && k[z.steuer] !== 0));

const QUARTALE = [1, 2, 3, 4].map((q) => ({ value: String(40 + q), label: `${q}. Quartal` }));
const ZEITRAEUME = [...MONTHS.map((name, i) => ({ value: String(i + 1), label: name })), ...QUARTALE];

/**
 * Umsatzsteuer je Betrieb (#484, Stufe 2a): Umsatzsteuer, Vorsteuer und Zahllast je Betrieb und je Gruppe ohne Betrieb, darunter
 * Kz 83 der Voranmeldung. Die Kennzahlen einer Gruppe stehen in einem Dialog (DESIGN.md: Details zu einer Zeile klappen die
 * Tabelle nicht auf). Am Handy stehen die Tabellen als Karten untereinander (`stack-table`).
 */
export function BetriebeUstAnsicht({ data, jahr }: { data: Bericht; jahr: number }) {
  const navigate = useNavigate();
  const zeitraum = data.period.month;
  const such = (z: { jahr: number; code: number }) => ({
    jahr: z.jahr,
    betriebe: "ja" as const,
    betriebeAnsicht: "umsatzsteuer" as const,
    ustZeitraum: z.code,
  });
  const zurueck = zeitraumSchritt({ jahr, code: zeitraum }, -1);
  const vor = zeitraumSchritt({ jahr, code: zeitraum }, 1);
  const { gesendet } = data.kz83;
  return (
    <>
      <header className="page-head">
        <div>
          <Link to="/auswertungen" search={{ jahr }}>
            Auswertungen
          </Link>
          <div className="titel-mit-erklaerung">
            <h1>Betriebe</h1>
            <Erklaerung name="Wie die Umsatzsteuer je Betrieb entsteht">
              <ErklaerungText data={data} />
            </Erklaerung>
          </div>
        </div>
        <div className="actions">
          <Zeitraumwahl
            label="Zeitraum wählen"
            zurueck={zurueck ? { label: zurueck.label, link: { to: "/auswertungen", search: such(zurueck.ziel) } } : null}
            vor={vor ? { label: vor.label, link: { to: "/auswertungen", search: such(vor.ziel) } } : null}
          >
            <ZeitraumAuswahl
              label="Zeitraum"
              wert={String(zeitraum)}
              optionen={ZEITRAEUME}
              onWahl={(neu) => void navigate({ to: "/auswertungen", search: such({ jahr, code: Number(neu) }) })}
            />
            <JahrAuswahl
              jahr={jahr}
              jahre={naheJahre(jahr)}
              onWahl={(neu) => void navigate({ to: "/auswertungen", search: such({ jahr: neu, code: zeitraum }) })}
            />
          </Zeitraumwahl>
          <BetriebeSchalter ansicht="umsatzsteuer" jahr={jahr} zeitraum={zeitraum} />
        </div>
      </header>
      {gesendet && (
        <div className="banner" role="status">
          <Icon name="alert" />
          <span>
            Ans Finanzamt ging {gesendet.sentAt ? `am ${formatDate(gesendet.sentAt.slice(0, 10))}` : "zuvor"} eine andere Zahllast ({formatEuro(gesendet.kz83)})
            als hier aus den Buchungen. Prüfe die{" "}
            <Link to="/umsatzsteuer/$zeitraum" params={{ zeitraum: periodKey(data.period) }}>
              Voranmeldung
            </Link>
            .
          </span>
        </div>
      )}
      <section className="card" aria-labelledby="betriebe-ust">
        <h2 id="betriebe-ust">Umsatzsteuer je Betrieb · {data.zeitraum}</h2>
        <p className="muted small intro-absatz">
          Wie sich die Zahllast der{" "}
          <Link to="/umsatzsteuer/$zeitraum" params={{ zeitraum: periodKey(data.period) }}>
            Voranmeldung
          </Link>{" "}
          auf deine Betriebe verteilt; Grundlage ist die Kostenstelle (KOST1) jeder Buchung.
        </p>
        <ScrollTable className="report-table stack-table kost1-tabelle">
          <caption className="visually-hidden">Umsatzsteuer, Vorsteuer und Zahllast je Betrieb, {data.zeitraum}</caption>
          <thead>
            <tr>
              <th scope="col">Betrieb</th>
              <th scope="col" className="num">
                Umsatzsteuer
              </th>
              <th scope="col" className="num">
                Vorsteuer
              </th>
              <th scope="col" className="num">
                Zahllast
              </th>
              <th scope="col">Kennzahlen</th>
            </tr>
          </thead>
          <tbody>
            {data.gruppen.map((g) => (
              <GruppenZeile key={g.gruppe} gruppe={g} data={data} jahr={jahr} />
            ))}
          </tbody>
          <SummenZeilen data={data} />
        </ScrollTable>
      </section>
    </>
  );
}

function ErklaerungText({ data }: { data: Bericht }) {
  return (
    <>
      {data.versteuerung === "ist" ? "Die Umsatzsteuer zählt nach Zahlungseingang (Ist)" : "Die Umsatzsteuer zählt nach Rechnungsdatum (Soll)"}, die Vorsteuer
      nach Belegdatum. Alle Gruppen zusammen ergeben die Voranmeldung, wie gebucht; die Bemessungsgrundlagen sind hier noch nicht auf volle Euro abgeschnitten,
      das zeigt die Rundung. „Ohne KOST1“ trägt die Zeilen ohne KOST1 und was nicht aus Buchungen kommt und gehört zum Betrieb für Buchungen ohne KOST1. Die
      Ansicht gibt es nur je Monat oder Quartal; beim Wechsel aus dem Ergebnis gilt der Monat des Ergebnisses, sonst der zuletzt abgelaufene. Der Name einer
      Gruppe öffnet ihre Buchungen im Ergebnis, bei einem Quartal für das ganze Jahr.
    </>
  );
}

/** Summe aller Gruppen und darunter Kz 83 der Voranmeldung mit dem, was beide trennt: Rundung auf volle Euro und Sondervorauszahlung */
function SummenZeilen({ data }: { data: Bericht }) {
  const { rundung, sondervorauszahlung, voranmeldung } = data.kz83;
  return (
    <tfoot>
      <tr>
        <th scope="row">Gesamt</th>
        <td className="num" data-label="Umsatzsteuer">
          {formatEuro(data.gesamt.umsatzsteuer)}
        </td>
        <td className="num" data-label="Vorsteuer">
          {formatEuro(data.gesamt.vorsteuer)}
        </td>
        <td className="num" data-label="Zahllast">
          {formatEuro(data.gesamt.zahllast)}
        </td>
        <td />
      </tr>
      {rundung !== 0 && (
        <tr>
          <th scope="row" colSpan={3}>
            Rundung auf volle Euro
            <div className="small muted">Die Voranmeldung meldet Bemessungsgrundlagen ohne Cent und rechnet die Steuer daraus.</div>
          </th>
          <td className="num" data-label="Betrag">
            {formatEuro(rundung)}
          </td>
          <td />
        </tr>
      )}
      {sondervorauszahlung !== 0 && (
        <tr>
          <th scope="row" colSpan={3}>
            Abzug der Sondervorauszahlung (Kz 39)
          </th>
          <td className="num" data-label="Betrag">
            {formatEuro(sondervorauszahlung)}
          </td>
          <td />
        </tr>
      )}
      <tr>
        <th scope="row" colSpan={3}>
          Zahllast laut Voranmeldung (Kz 83)
        </th>
        <td className="num" data-label="Betrag">
          <strong>{formatEuro(voranmeldung)}</strong>
        </td>
        <td />
      </tr>
    </tfoot>
  );
}

/** Der Name führt zu den Buchungen der Gruppe im Ergebnis: im Monat, bei einem Quartal (das Ergebnis kennt keines) im ganzen Jahr */
function GruppenZeile({ gruppe: g, data, jahr }: { gruppe: Gruppe; data: Bericht; jahr: number }) {
  const monat = data.period.month <= 12 ? data.period.month : undefined;
  return (
    <tr>
      <th scope="row" className="gruppe-name">
        <Link to="/auswertungen" search={{ jahr, betriebe: "ja", betrieb: g.gruppe, ...(monat ? { monat } : {}) }}>
          {g.name}
        </Link>
        {g.hinweis && <div className="small muted">{g.hinweis}</div>}
      </th>
      <td className="num" data-label="Umsatzsteuer">
        {formatEuro(g.umsatzsteuer)}
      </td>
      <td className="num" data-label="Vorsteuer">
        {formatEuro(g.vorsteuer)}
      </td>
      <td className="num" data-label="Zahllast">
        {formatEuro(g.zahllast)}
      </td>
      <td data-label="Kennzahlen">
        <Kennzahlen gruppe={g} rest={g.gruppe === "ohneKost1" && data.rest !== null} zeitraum={data.zeitraum} />
      </td>
    </tr>
  );
}

/** „n Kennzahlen“ in der Zeile, die Werte im Dialog (wie bei den gesendeten Voranmeldungen im Archiv) */
function Kennzahlen({ gruppe: g, rest, zeitraum }: { gruppe: Gruppe; rest: boolean; zeitraum: string }) {
  const [offen, setOffen] = useState(false);
  const zeilen = belegteZeilen(g.kennzahlen);
  if (zeilen.length === 0) return null;
  return (
    <>
      <button type="button" className="link-button" aria-haspopup="dialog" onClick={() => setOffen(true)}>
        {zeilen.length === 1 ? "1 Kennzahl" : `${zeilen.length} Kennzahlen`}
        <span className="visually-hidden"> von {g.name}</span>
      </button>
      <FormDialog open={offen} title={`Kennzahlen von ${g.name} · ${zeitraum}`} onClose={() => setOffen(false)}>
        <form noValidate method="dialog" className="stack">
          <ScrollTable className="report-table stack-table kennzahlen-dialog">
            <caption className="visually-hidden">
              Kennzahlen von {g.name}, {zeitraum}
            </caption>
            <thead>
              <tr>
                <th scope="col">Kz</th>
                <th scope="col">Bezeichnung</th>
                <th scope="col" className="num">
                  Bemessung
                </th>
                <th scope="col" className="num">
                  Steuer
                </th>
              </tr>
            </thead>
            <tbody>
              {zeilen.map((z) => (
                <tr key={z.kz}>
                  <td data-label="Kz">{z.kz}</td>
                  <th scope="row">{z.label}</th>
                  <td className="num" data-label="Bemessung">
                    {z.bemessung ? formatEuro(g.kennzahlen[z.bemessung]) : ""}
                  </td>
                  <td className="num" data-label="Steuer">
                    {z.steuer ? formatEuro(g.kennzahlen[z.steuer]) : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </ScrollTable>
          {rest && (
            <p className="small muted">
              Enthält, was die Voranmeldung nicht aus Buchungen nimmt: die private Nutzung von Fahrzeugen, entnommene Anlagen und bei Ist die Umsätze nach Kz 43
              und 48 im Monat der Leistung.
            </p>
          )}
          <div className="actions">
            <button type="submit" className="btn">
              Schließen
            </button>
          </div>
        </form>
      </FormDialog>
    </>
  );
}
