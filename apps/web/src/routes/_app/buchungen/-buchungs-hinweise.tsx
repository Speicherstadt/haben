import { SACHENTNAHME_KONTEN, type ManualKind } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { useId } from "react";
import { Optionsfelder } from "../../../components/Optionsfelder.tsx";
import type { Data } from "./neu.tsx";

// Texte und Wahl der Art über den Feldern der manuellen Buchung (neu.tsx)

/** Was sich hier buchen lässt und was nicht */
export function Buchungshinweise({
  kontenrahmen,
  gmbh,
  bilanz,
  mitSchluesseln,
}: {
  kontenrahmen: Data["kontenrahmen"];
  gmbh: boolean;
  bilanz: boolean;
  mitSchluesseln: boolean;
}) {
  return (
    <>
      {!bilanz && (
        <p className="muted small" style={{ margin: 0 }}>
          <strong>Der Bank-Anfangsbestand braucht keine Buchung.</strong> Enthält der letzte Import oder Abruf einen Endsaldo, siehst du ihn unter{" "}
          <Link to="/bank">Bank</Link>.
        </p>
      )}
      <p className="muted small" style={{ margin: 0, maxWidth: 760 }}>
        Soll an Haben auf frei gewählten Konten ({kontenrahmen}),{" "}
        {gmbh ? "etwa das Stammkapital, ein Gesellschafterdarlehen oder eine falsche Kontierung" : "etwa eine Ausgabe ohne Beleg gegen Privat"}. Bank, Kasse,
        offene Posten, Umsatzsteuer, Erlöse aus Rechnungen und Anlagen führen ihre eigenen Seiten und lassen sich hier nicht bebuchen.
        {mitSchluesseln &&
          ` Mit Steuerschlüssel bucht eine Zeile auf das Erlöskonto des Satzes, etwa eine Leistung für private Zwecke gegen ${gmbh ? "das Gesellschafter-Verrechnungskonto" : "Privat"}, oder als Sachentnahme auf ${SACHENTNAHME_KONTEN[kontenrahmen][1900]} (19 %) bzw. ${SACHENTNAHME_KONTEN[kontenrahmen][700]} (7 %), wenn Waren oder Gegenstände des Betriebs privat entnommen werden; der Betrag ist brutto, Haben teilt ihn in Netto und Umsatzsteuer. Vorsteuer gibt es nur mit Beleg.`}{" "}
        Die Buchung ist sofort festgeschrieben; korrigiert wird per Storno.
      </p>
    </>
  );
}

const ARTEN: { value: ManualKind; label: string }[] = [
  { value: "umbuchung", label: "Umbuchung" },
  { value: "eroeffnung", label: "Eröffnungsbuchung" },
];

/** Umbuchung oder Eröffnungsbuchung; die Wahl gibt es nur bei GmbH und UG */
export function ArtDerBuchung({ kind, onChange }: { kind: ManualKind; onChange: (kind: ManualKind) => void }) {
  const hinweis = useId();
  return (
    <>
      <Optionsfelder label="Art der Buchung" options={ARTEN} value={kind} onChange={onChange} describedBy={hinweis} />
      <p id={hinweis} className="small muted" style={{ margin: 0 }}>
        Eröffnungsbuchung: Salden aus der bisherigen Buchhaltung zum 1. Januar des ersten Jahres in Haben, Bestandskonten und der Kontostand der Bank gegen 9000
        Saldenvorträge. Offene Rechnungen und Belege kommen einzeln über den Umzug, Anlagen über das Anlagenverzeichnis. Liegt der DATEV-Stapel der bisherigen
        Buchhaltung im Archiv, schlägt Haben die ganze Eröffnung aus seiner Schlussbilanz vor (unter dem Formular).
      </p>
    </>
  );
}
