import { Link } from "@tanstack/react-router";
import type { ImportRow } from "./migration-quellen.ts";

type Recurring = NonNullable<NonNullable<ImportRow["progress"]>["lexofficeRecurring"]>;

const vorlagen = (count: number) => `${count} ${count === 1 ? "Vorlage" : "Vorlagen"}`;

/** Serienvorlagen aus Lexware Office nach dem Abruf; ohne API nennt Haben, dass sie fehlen (#4518) */
export function LexofficeVorlagen({ recurring }: { recurring: Recurring | undefined }) {
  if (!recurring) return null;
  const { ended, unavailable } = recurring;
  const taken = recurring.imported + recurring.known;
  if (unavailable) {
    return (
      <p className="small" style={{ margin: 0 }}>
        Serienvorlagen enthält die Sicherung nicht. Lege sie als <Link to="/rechnungen/wiederkehrend">wiederkehrende Rechnungen</Link> neu an, bevor du in
        Lexware Office kündigst.
      </p>
    );
  }
  if (taken + ended === 0) return null;
  return (
    <p className="small" style={{ margin: 0 }}>
      {taken > 0 && (
        <>
          {vorlagen(taken)} für <Link to="/rechnungen/wiederkehrend">wiederkehrende Rechnungen</Link> pausiert übernommen; prüfe und aktiviere sie dort.
        </>
      )}
      {taken > 0 && ended > 0 && " "}
      {ended > 0 && `${vorlagen(ended)} nicht übernommen, weil in Lexware Office beendet.`}
    </p>
  );
}
