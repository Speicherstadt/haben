import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { formatDate } from "../lib/format.ts";
import { previewForeignAdoption } from "../server/functions/fremdrechnung.ts";
import type { UebernahmeArt } from "../server/modules/rechnungen/index.ts";
import { SoWirdGebuchtAbschnitt, type VorschauErgebnis } from "./Buchungsvorschau.tsx";

/**
 * „So wird gebucht“ vor dem Übernehmen aus einem Fremdsystem (#3743): Buchungstag, Konten und Summen aus dem Stand des
 * Formulars (fremdrechnung-vorschau.ts). `angaben` sind dieselben, die „Übernehmen“ schickt.
 */
export function ForeignBookingPreview({
  file,
  art,
  angaben,
  stand = 0,
  vorab,
}: {
  file: File;
  art: UebernahmeArt;
  angaben: object | null;
  /** Zählt Änderungen, die nicht in den Angaben stehen (Kontakt über den Stift geändert), damit neu gerechnet wird */
  stand?: number;
  /** Was statt der Buchungen dasteht, solange es nichts zu rechnen gibt */
  vorab?: string | undefined;
}) {
  const [offen, setOffen] = useState(false);
  const vorschau = useServerFn(previewForeignAdoption);

  /** Kennung, unter der der Server die Datei schon hat: Sie geht nicht nach jeder Eingabe neu hoch */
  const geschickt = useRef<{ file: File; kennung: string } | null>(null);

  async function frage(angaben: unknown, kennung: string | undefined) {
    const form = new FormData();
    if (!kennung) form.set("file", file);
    form.set("vorschau", JSON.stringify({ art, angaben, datei: kennung }));
    return vorschau({ data: form });
  }

  async function rechne(eingabe: string): Promise<VorschauErgebnis> {
    const angaben = JSON.parse(eingabe)[0];
    const bekannt = geschickt.current?.file === file ? geschickt.current.kennung : undefined;
    const erste = await frage(angaben, bekannt);
    // Der Server hat die Datei nicht mehr (Neustart, abgelaufen): noch einmal mit ihr
    const ergebnis = "dateiFehlt" in erste ? await frage(angaben, undefined) : erste;
    if ("dateiFehlt" in ergebnis) throw new Error("Datei fehlt");
    geschickt.current = { file, kennung: ergebnis.datei };
    if ("problem" in ergebnis) return { problem: ergebnis.problem };
    return {
      ...ergebnis,
      buchungen: ergebnis.buchungen.map((b, i) => ({ schluessel: `uebernahme-${i}`, titel: `${b.titel} am ${formatDate(b.datum)}`, zeilen: b.zeilen })),
    };
  }

  return (
    <SoWirdGebuchtAbschnitt
      offen={offen}
      onOffen={setOffen}
      ebene={3}
      eingabe={JSON.stringify([angaben, stand])}
      rechne={rechne}
      vorab={vorab}
      ausfall="Die Vorschau lässt sich gerade nicht rechnen. Übernehmen geht trotzdem."
    />
  );
}
