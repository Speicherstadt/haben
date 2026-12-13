import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ActionBar } from "../../../components/ActionBar.tsx";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { DAUERBELEG_FORM_ID } from "../../../components/DauerbelegForm.tsx";
import { type ActionMenuItem, MoreActionsMenu } from "../../../components/MoreActionsMenu.tsx";
import { DauerbelegStatus } from "../../../components/RecurringStatus.tsx";
import type { useAction } from "../../../lib/use-action.ts";
import { changeDauerbelegStatus, type getDauerbelegDetail, removeDauerbeleg } from "../../../server/functions/dauerbelege.ts";

type Vorlage = Awaited<ReturnType<typeof getDauerbelegDetail>>["vorlage"];
type StatusAktion = "pausieren" | "fortsetzen" | "beenden";

const STATUS_AKTION = {
  pausieren: { done: "Pausiert.", verlust: "Beim Pausieren" },
  fortsetzen: { done: "Fortgesetzt.", verlust: "Beim Fortsetzen" },
  beenden: { done: "Beendet.", verlust: "Beim Beenden" },
} as const;

const verlust = (aktion: StatusAktion) => `Das Formular hat ungespeicherte Änderungen. ${STATUS_AKTION[aktion].verlust} gehen sie verloren.`;

/**
 * Kopf der Seite wie bei der Serie (DESIGN.md, Beleg-Editoren): Speichern oben, Pausieren oder Fortsetzen, Beenden und
 * Löschen im ⋯; am Handy dieselben Knöpfe in der Leiste unten (`leiste`). Rot ist nur Löschen: Beenden lässt sich mit
 * Fortsetzen zurücknehmen (#355). Löschen fragt immer nach, die Wechsel des Zustands nur bei ungespeicherten Änderungen,
 * die der Neuaufbau des Formulars verwirft (#1805). Löschen nennt sie nicht: Mit der Vorlage ist auch das Formular weg.
 */
export function useDauerbelegKopf({
  vorlage,
  ohneBelege,
  dirty,
  busy,
  run,
}: {
  vorlage: Vorlage;
  ohneBelege: boolean;
  dirty: boolean;
  busy: boolean;
  run: ReturnType<typeof useAction>["run"];
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const changeStatus = useServerFn(changeDauerbelegStatus);
  const remove = useServerFn(removeDauerbeleg);
  const [confirming, setConfirming] = useState<StatusAktion | "loeschen" | null>(null);
  const wechsel = confirming === "loeschen" ? null : confirming;

  const status = (aktion: StatusAktion) =>
    run(async () => {
      await changeStatus({ data: { id: vorlage.id, aktion } });
      await router.invalidate({ sync: true });
    }, STATUS_AKTION[aktion].done);
  const wechseln = (aktion: StatusAktion) => (dirty ? setConfirming(aktion) : void status(aktion));
  const eintrag = (aktion: StatusAktion, label: string) => ({ key: aktion, label, disabled: busy, onSelect: () => wechseln(aktion) });

  const menue: ActionMenuItem[] = [
    ...(vorlage.status === "aktiv" ? [eintrag("pausieren", "Pausieren")] : [eintrag("fortsetzen", "Fortsetzen")]),
    ...(vorlage.status !== "beendet" ? [eintrag("beenden", "Beenden")] : []),
    // Löschen geht nur, solange noch kein Beleg entstanden ist
    ...(ohneBelege
      ? [
          {
            key: "loeschen",
            label: "Vorlage löschen",
            danger: true,
            trenner: true,
            disabled: busy,
            onSelect: () => setConfirming("loeschen"),
          },
        ]
      : []),
  ];
  const speichern = (
    <button type="submit" form={DAUERBELEG_FORM_ID} className="btn btn-primary" disabled={busy}>
      Speichern
    </button>
  );
  const mehr = menue.length > 0 && <MoreActionsMenu items={menue} />;

  const kopf = (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">
            <Link to="/dauerbelege">Dauerbelege</Link> › Vorlage
          </div>
          <div className="title-with-status">
            <h1>{vorlage.name}</h1>
            <DauerbelegStatus status={vorlage.status} nextDate={vorlage.nextDate} lastError={vorlage.lastError} />
          </div>
        </div>
        <div className="actions editor-actions">
          {speichern}
          {mehr}
        </div>
      </div>
      <ConfirmDialog
        open={wechsel !== null}
        title={`${vorlage.name} ${wechsel}?`}
        confirmLabel={`Trotzdem ${wechsel}`}
        danger
        onConfirm={() => wechsel && status(wechsel)}
        onClose={() => setConfirming(null)}
      >
        <p>{wechsel && verlust(wechsel)}</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirming === "loeschen"}
        title={`${vorlage.name} löschen?`}
        confirmLabel="Vorlage löschen"
        danger
        onConfirm={() =>
          run(async () => {
            await remove({ data: vorlage.id });
            await navigate({ to: "/dauerbelege" });
          })
        }
        onClose={() => setConfirming(null)}
      >
        <p>Die Vorlage wird endgültig entfernt. Das lässt sich nicht rückgängig machen.</p>
      </ConfirmDialog>
    </>
  );
  // Am Handy: ⋯ links wie am Beleg, Speichern rechts
  const leiste = (
    <ActionBar>
      {mehr}
      {speichern}
    </ActionBar>
  );
  return { kopf, leiste };
}
