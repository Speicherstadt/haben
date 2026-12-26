import { Erklaerung } from "../../components/Erklaerung.tsx";
import { FristStatus } from "../../components/FristStatus.tsx";
import { formatDate } from "../../lib/format.ts";
import { siehtSeite } from "../../lib/rollen.ts";
import type { getFristen } from "../../server/functions/fristen.ts";

type Frist = Awaited<ReturnType<typeof getFristen>>["fristen"][number];

/** Der Name des Vertrags; was der Tag ist, sagt hier schon die Spalte */
const vertragsname = (titel: string) => titel.replace(/^Letzter Kündigungstag: /, "");

/**
 * Letzte Kündigungstage laufender Verträge (#4050) in eigener Karte unter den Steuerfristen, damit niemand die einen für die
 * anderen hält. Abgehakte bleiben in der Liste, bis der Tag vorbei ist. Ohne Laufzeit an einer Vorlage fehlt die Karte.
 */
export function Vertragsfristen({ fristen, today, rolle }: { fristen: Frist[]; today: string; rolle: Parameters<typeof siehtSeite>[0] }) {
  if (fristen.length === 0) return null;
  return (
    <section className="card fristen-card" aria-labelledby="vertragsfristen">
      <h2 id="vertragsfristen">Vertragsfristen</h2>
      <table className="report-table stack-table fristen-table fristen-vertraege">
        <thead>
          <tr>
            <th scope="col">Kündigen bis</th>
            <th scope="col">Vertrag</th>
            <th scope="col">Vertragsende</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {fristen.map((frist) => {
            const name = vertragsname(frist.titel);
            return (
              <tr key={frist.id} className="fristen-zeile">
                <td data-label="Datum">{formatDate(frist.datum)}</td>
                <td data-label="Frist">
                  <span className="fristen-titel">
                    {siehtSeite(rolle, frist.link) ? <a href={frist.link}>{name}</a> : name}
                    <Erklaerung name={`Erklärung zu ${name}`}>{frist.detail}</Erklaerung>
                  </span>
                </td>
                <td data-label="Vertragsende">{frist.vertragsende && formatDate(frist.vertragsende)}</td>
                <td data-label="Status">
                  <FristStatus frist={frist} today={today} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
