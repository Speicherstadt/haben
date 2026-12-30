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
        Die Sicherung enthält keine Serienvorlagen. Hast du welche, lege sie vor der Kündigung als{" "}
        <Link to="/rechnungen/wiederkehrend">wiederkehrende Rechnungen</Link> neu an und beende sie in Lexware Office, sonst kommt die nächste Rechnung nicht
        oder doppelt.
      </p>
    );
  }
  if (taken + ended === 0) return null;
  return (
    <p className="small" style={{ margin: 0 }}>
      {taken > 0 && (
        <>
          {vorlagen(taken)} für <Link to="/rechnungen/wiederkehrend">wiederkehrende Rechnungen</Link>{" "}
          {recurring.imported > 0 ? "pausiert übernommen; prüfe und aktiviere sie dort." : "schon früher übernommen."}
        </>
      )}
      {taken > 0 && ended > 0 && " "}
      {ended > 0 && `${vorlagen(ended)} nicht übernommen, weil in Lexware Office beendet.`}
    </p>
  );
}
