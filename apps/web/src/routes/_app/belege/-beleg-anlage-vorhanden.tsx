import { formatEuro } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Combobox } from "../../../components/Combobox.tsx";
import { Field } from "../../../components/Field.tsx";
import { searchOptions } from "../../../lib/combobox.ts";
import { formatDate } from "../../../lib/format.ts";
import type { AnlageAngabe } from "./-beleg-anlagen.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

type Vorhandene = Detail["vorhandeneAnlagen"][number];

const NEU = { id: null, name: "Neues Anlagegut" };

/** Unterscheidet Anlagen mit gleichem Namen; eine Anlage im Bau (#3466) ist noch nicht angeschafft */
const merkmal = (a: Vorhandene) =>
  `${a.imBau ? "im Bau seit" : a.herstellung ? "fertiggestellt am" : "angeschafft am"} ${formatDate(a.acquisitionDate)}, ${formatEuro(a.cost)}`;

/** Satz am Feld: Wohin die Kosten gehen und was bleibt */
function wirkung(gewaehlt: Vorhandene | undefined, gebucht: boolean): { kosten: string; vorher: string; nachher: string } {
  const kosten = gewaehlt?.herstellung ? "Herstellungskosten" : "Anschaffungskosten";
  if (gebucht) return { kosten, vorher: "haben die", nachher: " erhöht." };
  const zusatz = gewaehlt ? ` (${merkmal(gewaehlt)})` : "";
  if (gewaehlt?.imBau) return { kosten, vorher: "kommen zu den", nachher: `${zusatz}. Abgeschrieben wird erst ab der Fertigstellung an der Anlage.` };
  return { kosten, vorher: "erhöhen die", nachher: `${zusatz}. Art und Abschreibung bleiben.` };
}

/**
 * Ob die Positionen ein neues Anlagegut ergeben oder die Anschaffungskosten eines vorhandenen erhöhen (#3938), bei einer Anlage
 * im Bau ihre Herstellungskosten (#3466). Ohne Anlagen im Bestand gibt es nichts zu wählen, das Feld fehlt.
 */
export function VorhandeneAnlage({
  anlage,
  vorhandene,
  readOnly,
  gebucht,
  onChange,
}: {
  anlage: AnlageAngabe;
  vorhandene: Detail["vorhandeneAnlagen"];
  readOnly: boolean;
  /** Gesperrt ist das Feld auch am Entwurf, etwa für die Steuerberatung */
  gebucht: boolean;
  onChange: (wahl: Pick<AnlageAngabe, "assetId" | "name">) => void;
}) {
  /** Was gerade getippt ist; null = es steht die Wahl im Feld */
  const [query, setQuery] = useState<string | null>(null);
  /** Bezeichnung des neuen Anlageguts, falls die Person zu ihm zurückkehrt */
  const [eigenerName, setEigenerName] = useState("");
  if (!anlage.assetId && (readOnly || vorhandene.length === 0)) return null;
  const gewaehlt = vorhandene.find((a) => a.id === anlage.assetId);
  // Am gebuchten Beleg und nach einem Abgang steht die Anlage nicht mehr zur Wahl, ihr Name kommt dann vom Beleg
  const name = anlage.assetId ? (gewaehlt?.name ?? anlage.name) : NEU.name;
  const satz = wirkung(gewaehlt, gebucht);
  const waehlen = (wahl: Vorhandene | typeof NEU) => {
    setQuery(null);
    if (wahl.id === anlage.assetId) return;
    if (!anlage.assetId) setEigenerName(anlage.name);
    onChange({ assetId: wahl.id, name: wahl.id ? wahl.name : eigenerName });
  };
  return (
    <Field
      label="Kosten gehören zu"
      // Ziel für den Fokus wie die Bezeichnung einer neuen (ersterName in -beleg-anlage.tsx)
      className={anlage.assetId ? "anlage-vorhanden" : ""}
      style={{ gridColumn: "1 / -1" }}
      announceHint
      hint={
        anlage.assetId && (
          <>
            Die Positionen {satz.vorher} {satz.kosten} von{" "}
            <Link to="/anlagen/$id" params={{ id: anlage.assetId }}>
              {name}
            </Link>
            {satz.nachher}
          </>
        )
      }
    >
      {(control) => (
        <Combobox<Vorhandene | typeof NEU>
          {...control}
          commitOnTab
          value={query ?? name}
          onInput={setQuery}
          // Gesucht wird nur unter den Anlagen, „Neues Anlagegut“ steht dann in der Fußzeile
          search={() =>
            searchOptions(query ? vorhandene : [NEU, ...vorhandene], query ?? "", (a) =>
              a.id ? [a.name, formatDate(a.acquisitionDate), formatEuro(a.cost)] : [a.name],
            )
          }
          describe={(a) => ({ key: a.id ?? "neu", label: a.name, ...(a.id ? { meta: merkmal(a) } : {}), selected: a.id === anlage.assetId })}
          onPick={waehlen}
          onBlur={() => setQuery(null)}
          actions={query ? [{ key: "neu", label: NEU.name, icon: "plus", run: () => waehlen(NEU) }] : []}
          noHits="Keine Anlage passt."
          disabled={readOnly}
        />
      )}
    </Field>
  );
}
