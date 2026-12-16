import { Link, useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { ArchiveSearch } from "../../routes/_app/archiv/index.tsx";
import { FilterLeiste, FilterSuche, useTextInAdresse } from "../ListenFilter.tsx";

export function ArchivFilter({
  search,
  label,
  suchfeld,
  zaehler,
  children,
}: {
  search: ArchiveSearch;
  label: string;
  suchfeld: string;
  zaehler: string;
  children: ReactNode;
}) {
  const navigate = useNavigate({ from: "/archiv/" });
  const [term, setTerm] = useTextInAdresse(
    search.suche,
    (suche) => void navigate({ search: (prev) => ({ ...prev, suche, seite: undefined }), replace: true, resetScroll: false }),
  );
  return (
    <FilterLeiste label={label} zaehler={zaehler}>
      <FilterSuche label={suchfeld} placeholder={`Suchen: ${suchfeld}`} value={term} onChange={setTerm} maxLength={100} />
      {children}
    </FilterLeiste>
  );
}

export function ArchivFilterZuruecksetzen({ search }: { search: ArchiveSearch }) {
  return (
    <Link to="/archiv" search={{ ansicht: search.ansicht, jahr: search.jahr }}>
      Filter zurücksetzen
    </Link>
  );
}
