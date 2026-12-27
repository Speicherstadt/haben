import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Combobox } from "../../../components/Combobox.tsx";
import { Field } from "../../../components/Field.tsx";
import { formatDate } from "../../../lib/format.ts";
import { searchOptions } from "../../../lib/combobox.ts";
import type { AnlageAngabe } from "./-beleg-anlagen.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

const NEU = { id: null, name: "Neues Anlagegut", acquisitionDate: null };

/**
 * Ob die Positionen ein neues Anlagegut ergeben oder die Anschaffungskosten eines vorhandenen erhöhen (#3938). Ohne Anlagen im
 * Bestand gibt es nichts zu wählen, das Feld fehlt.
 */
export function VorhandeneAnlage({
  anlage,
  vorhandene,
  readOnly,
  onChange,
}: {
  anlage: AnlageAngabe;
  vorhandene: Detail["vorhandeneAnlagen"];
  readOnly: boolean;
  onChange: (wahl: Pick<AnlageAngabe, "assetId" | "name">) => void;
}) {
  /** Was gerade getippt ist; null = es steht die Wahl im Feld */
  const [query, setQuery] = useState<string | null>(null);
  if (!anlage.assetId && (readOnly || vorhandene.length === 0)) return null;
  // Eine inzwischen abgegangene Anlage steht nicht mehr zur Wahl, ihr Name kommt dann vom Beleg
  const name = anlage.assetId ? (vorhandene.find((a) => a.id === anlage.assetId)?.name ?? anlage.name) : NEU.name;
  return (
    <>
      <Field label="Kosten gehören zu" style={{ gridColumn: "1 / -1" }}>
        {(control) => (
          <Combobox
            {...control}
            commitOnTab
            value={query ?? name}
            onInput={setQuery}
            search={() => searchOptions([NEU, ...vorhandene], query ?? "", (a) => [a.name])}
            describe={(a) => ({
              key: a.id ?? "neu",
              label: a.name,
              meta: a.acquisitionDate ? `angeschafft am ${formatDate(a.acquisitionDate)}` : "",
              selected: a.id === anlage.assetId,
            })}
            onPick={(a) => {
              setQuery(null);
              if (a.id !== anlage.assetId) onChange({ assetId: a.id, name: a.id ? a.name : "" });
            }}
            onBlur={() => setQuery(null)}
            noHits="Keine Anlage passt."
            disabled={readOnly}
          />
        )}
      </Field>
      {anlage.assetId && (
        <p className="small muted" style={{ margin: 0, gridColumn: "1 / -1" }}>
          Die Positionen erhöhen die Anschaffungskosten von{" "}
          <Link to="/anlagen/$id" params={{ id: anlage.assetId }}>
            {name}
          </Link>
          . Art und Abschreibung bleiben.
        </p>
      )}
    </>
  );
}
