import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { useAction } from "../lib/use-action.ts";
import { saveTageskurs } from "../server/functions/company.ts";
import { NoticeBanner } from "./NoticeBanner.tsx";

/** Schalter „Tageskurs statt USt-Umrechnungskurs“ (§ 16 Abs. 6 UStG); bis #2459 ein Abschnitt der Firmendaten. Wie ArchiveSearchCard speichert der Haken sofort. */
export function TageskursCard({ tageskurs }: { tageskurs: boolean }) {
  const router = useRouter();
  const save = useServerFn(saveTageskurs);
  const { busy, notice, run } = useAction();
  const [checked, setChecked] = useState(tageskurs);

  async function onToggle(next: boolean) {
    // Kein `disabled` während des Speicherns: Ein deaktiviertes Kästchen verlöre den Tastaturfokus
    if (busy) return;
    setChecked(next);
    const ok = await run(
      async () => {
        await save({ data: { tageskurs: next } });
        await router.invalidate();
      },
      next ? "Tageskurs eingeschaltet." : "Tageskurs ausgeschaltet.",
    );
    // Ohne Speichern bleibt der Haken, wie er war
    if (!ok) setChecked(!next);
  }

  return (
    <section className="card" aria-labelledby="tageskurs-heading">
      <h2 id="tageskurs-heading">Tageskurs</h2>
      <div className="checkbox-hinted">
        <label className="checkbox">
          <input type="checkbox" checked={checked} onChange={(e) => void onToggle(e.target.checked)} aria-describedby="tageskurs-hint" />
          <span>Tageskurs statt USt-Umrechnungskurs (vom Finanzamt gestattet)</span>
        </label>
        <span id="tageskurs-hint" className="field-hint">
          Ohne Gestattung rechnet Haben Fremdwährung mit den monatlichen Umsatzsteuer-Umrechnungskursen des BMF um (§ 16 Abs. 6 UStG). Hat das Finanzamt den
          Tageskurs gestattet, trägst du an Beleg und Rechnung den Kurs mit Kursdatum ein, etwa aus der Bankabrechnung.
        </span>
      </div>
      <NoticeBanner notice={notice} />
    </section>
  );
}
