import { formatEuro, MONTHS, periodKey, type JournalKennzahlen } from "@haben/core";
import { Link, useNavigate } from "@tanstack/react-router";
import { Fragment, useState } from "react";
import { formatDate } from "../../lib/format.ts";
import type { getBetriebeUmsatzsteuer } from "../../server/functions/reports.ts";
import { JahrAuswahl, ZeitraumAuswahl } from "../../components/Zeitraumwahl.tsx";
import { naheJahre } from "../../lib/jahre.ts";
import { BetriebeSchalter } from "./-auswertungen-betriebe.tsx";

type Bericht = NonNullable<Awaited<ReturnType<typeof getBetriebeUmsatzsteuer>>>;
type Gruppe = Bericht["gruppen"][number];

/** Zeilen der Kennzahlen wie in der Voranmeldung; Bemessung und Steuer je Zeile, soweit es sie gibt */
const ZEILEN: { kz: string; label: string; bemessung?: keyof JournalKennzahlen; steuer?: keyof JournalKennzahlen }[] = [
  { kz: "81", label: "Steuerpflichtige Umsätze 19 %", bemessung: "kz81", steuer: "tax81" },
  { kz: "86", label: "Steuerpflichtige Umsätze 7 %", bemessung: "kz86", steuer: "tax86" },
  { kz: "21", label: "Nicht steuerbare sonstige Leistungen im EU-Ausland (Reverse Charge)", bemessung: "kz21" },
  { kz: "60", label: "Bauleistungen, für die der Kunde die Steuer schuldet (§ 13b UStG)", bemessung: "kz60" },
  { kz: "45", label: "Übrige nicht steuerbare Umsätze (Leistungsort nicht im Inland)", bemessung: "kz45" },
  { kz: "50", label: "Minderung der Bemessungsgrundlage bei Forderungsausfall (in Kz 81 und 86 enthalten)", bemessung: "kz50" },
  { kz: "48", label: "Steuerfreie Umsätze ohne Vorsteuerabzug", bemessung: "kz48" },
  { kz: "41", label: "Steuerfreie innergemeinschaftliche Lieferungen", bemessung: "kz41" },
  { kz: "43", label: "Weitere steuerfreie Umsätze mit Vorsteuerabzug (Ausfuhr, § 4 Nr. 2 bis 7)", bemessung: "kz43" },
  { kz: "46 / 47", label: "Leistungen eines Unternehmers aus dem EU-Ausland (§ 13b Abs. 1 UStG)", bemessung: "kz46", steuer: "kz47" },
  { kz: "84 / 85", label: "Andere Leistungen, für die du die Steuer schuldest (§ 13b Abs. 2 UStG)", bemessung: "kz84", steuer: "kz85" },
  { kz: "89", label: "Innergemeinschaftliche Erwerbe 19 %", bemessung: "kz89", steuer: "tax89" },
  { kz: "93", label: "Innergemeinschaftliche Erwerbe 7 %", bemessung: "kz93", steuer: "tax93" },
  { kz: "66", label: "Vorsteuer aus Rechnungen anderer Unternehmer", steuer: "kz66" },
  { kz: "67", label: "Vorsteuer aus Leistungen nach § 13b UStG", steuer: "kz67" },
  { kz: "61", label: "Vorsteuer aus innergemeinschaftlichem Erwerb", steuer: "kz61" },
  { kz: "62", label: "Entstandene Einfuhrumsatzsteuer", steuer: "kz62" },
  { kz: "–", label: "Regulär besteuerte Umsätze zu 0 %, in keiner Kennzahl gemeldet", bemessung: "steuerfrei" },
];

/** Zeilen der Gruppe, die etwas tragen */
const belegteZeilen = (k: JournalKennzahlen) => ZEILEN.filter((z) => (z.bemessung && k[z.bemessung] !== 0) || (z.steuer && k[z.steuer] !== 0));

const QUARTALE = [1, 2, 3, 4].map((q) => ({ value: String(40 + q), label: `${q}. Quartal` }));
const ZEITRAEUME = [...MONTHS.map((name, i) => ({ value: String(i + 1), label: name })), ...QUARTALE];

/**
 * Umsatzsteuer je Betrieb (#484, Stufe 2a): Umsatzsteuer, Vorsteuer und Zahllast je Betrieb und je Gruppe ohne Betrieb, darunter
 * Kz 83 der Voranmeldung. Je Gruppe klappt der Knopf „Kennzahlen“ die Zeilen auf, die etwas tragen. Am Handy stehen die Tabellen als
 * Karten untereinander (`stack-table`).
 */
export function BetriebeUstAnsicht({ data, jahr }: { data: Bericht; jahr: number }) {
  const navigate = useNavigate();
  const [offen, setOffen] = useState<ReadonlySet<string>>(new Set());
  const zeitraum = data.period.month;
  const wechseln = (neu: { jahr: number; zeitraum: number }) =>
    void navigate({ to: "/auswertungen", search: { jahr: neu.jahr, betriebe: "ja", betriebeAnsicht: "umsatzsteuer", ustZeitraum: neu.zeitraum } });
  const umschalten = (gruppe: string) =>
    setOffen((bisher) => {
      const neu = new Set(bisher);
      if (!neu.delete(gruppe)) neu.add(gruppe);
      return neu;
    });
  const { gesendet } = data.kz83;
  return (
    <>
      <header className="page-head">
        <div>
          <Link to="/auswertungen" search={{ jahr }}>
            Auswertungen
          </Link>
          <h1>Betriebe</h1>
        </div>
        <div className="actions">
          <BetriebeSchalter ansicht="umsatzsteuer" jahr={jahr} zeitraum={zeitraum} />
          <JahrAuswahl jahr={jahr} jahre={naheJahre(jahr)} onWahl={(neu) => wechseln({ jahr: neu, zeitraum })} />
          <ZeitraumAuswahl label="Zeitraum" wert={String(zeitraum)} optionen={ZEITRAEUME} onWahl={(neu) => wechseln({ jahr, zeitraum: Number(neu) })} />
        </div>
      </header>
      <section className="card" aria-labelledby="betriebe-ust">
        <h2 id="betriebe-ust">Umsatzsteuer je Betrieb · {data.zeitraum}</h2>
        <p className="muted small">
          Die Kennzahlen der{" "}
          <Link to="/umsatzsteuer/$zeitraum" params={{ zeitraum: periodKey(data.period) }}>
            Voranmeldung
          </Link>{" "}
          nach der KOST1 der Buchungszeilen,{" "}
          {data.versteuerung === "ist" ? "Umsatzsteuer nach Zahlungseingang (Ist)" : "Umsatzsteuer nach Rechnungsdatum (Soll)"}, Vorsteuer nach Belegdatum. Alle
          Gruppen zusammen ergeben die Voranmeldung, wie gebucht; Bemessungsgrundlagen sind noch nicht auf volle Euro abgeschnitten. Zeilen ohne KOST1 und was
          nicht aus Buchungen kommt stehen in „Ohne KOST1“ und gehören zum Betrieb für Buchungen ohne KOST1. Eine negative Zahllast ist ein Guthaben.
        </p>
        <table className="report-table stack-table kost1-tabelle">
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
            </tr>
          </thead>
          <tbody>
            {data.gruppen.map((g) => (
              <Fragment key={g.gruppe}>
                <GruppenZeile gruppe={g} offen={offen.has(g.gruppe)} onUmschalten={() => umschalten(g.gruppe)} />
                {offen.has(g.gruppe) && <KennzahlenZeile gruppe={g} rest={g.gruppe === "ohneKost1" && data.rest !== null} />}
              </Fragment>
            ))}
          </tbody>
          <SummenZeilen data={data} />
        </table>
        {gesendet && (
          <div className="banner banner-warn" role="status">
            {gesendet.sentAt ? `Am ${formatDate(gesendet.sentAt.slice(0, 10))} gesendet` : "Gesendet"} mit Kz 83 {formatEuro(gesendet.kz83)}: Das ist nicht die
            Kz 83 der Voranmeldung aus den Buchungen. Prüfe die{" "}
            <Link to="/umsatzsteuer/$zeitraum" params={{ zeitraum: periodKey(data.period) }}>
              Voranmeldung
            </Link>
            .
          </div>
        )}
      </section>
    </>
  );
}

/** Summe aller Gruppen und darunter Kz 83 der Voranmeldung mit dem, was beide trennt: Rundung auf volle Euro und Sondervorauszahlung */
function SummenZeilen({ data }: { data: Bericht }) {
  const { rundung, sondervorauszahlung, voranmeldung } = data.kz83;
  return (
    <tfoot>
      <tr>
        <th scope="row">Alle Gruppen</th>
        <td className="num" data-label="Umsatzsteuer">
          {formatEuro(data.gesamt.umsatzsteuer)}
        </td>
        <td className="num" data-label="Vorsteuer">
          {formatEuro(data.gesamt.vorsteuer)}
        </td>
        <td className="num" data-label="Zahllast">
          {formatEuro(data.gesamt.zahllast)}
        </td>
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
        </tr>
      )}
      <tr>
        <th scope="row" colSpan={3}>
          Kz 83 der Voranmeldung
        </th>
        <td className="num" data-label="Betrag">
          <strong>{formatEuro(voranmeldung)}</strong>
        </td>
      </tr>
    </tfoot>
  );
}

function GruppenZeile({ gruppe: g, offen, onUmschalten }: { gruppe: Gruppe; offen: boolean; onUmschalten: () => void }) {
  const n = belegteZeilen(g.kennzahlen).length;
  const id = `ust-${g.gruppe}`;
  return (
    <tr>
      <th scope="row" className="gruppe-name">
        {g.name}
        {g.hinweis && <div className="small muted">{g.hinweis}</div>}
        {n > 0 && (
          <button type="button" className="kz-sources-toggle" aria-expanded={offen} aria-controls={`${id}-kennzahlen`} onClick={onUmschalten}>
            {n} {n === 1 ? "Kennzahl" : "Kennzahlen"}
            <span className="visually-hidden"> von {g.name}</span>
          </button>
        )}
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
    </tr>
  );
}

function KennzahlenZeile({ gruppe: g, rest }: { gruppe: Gruppe; rest: boolean }) {
  return (
    <tr className="kz-detail" id={`ust-${g.gruppe}-kennzahlen`}>
      <td colSpan={4}>
        <table className="report-table stack-table">
          <caption className="visually-hidden">Kennzahlen von {g.name}</caption>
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
            {belegteZeilen(g.kennzahlen).map((z) => (
              <tr key={z.kz}>
                <td data-label="Kz">{z.kz}</td>
                <td>{z.label}</td>
                <td className="num" data-label="Bemessung">
                  {z.bemessung ? formatEuro(g.kennzahlen[z.bemessung]) : ""}
                </td>
                <td className="num" data-label="Steuer">
                  {z.steuer ? formatEuro(g.kennzahlen[z.steuer]) : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rest && (
          <p className="small muted">
            Enthält, was die Voranmeldung nicht aus Buchungen nimmt: die private Nutzung von Fahrzeugen, entnommene Anlagen und bei Ist die Umsätze nach Kz 43
            und 48 im Monat der Leistung.
          </p>
        )}
      </td>
    </tr>
  );
}
