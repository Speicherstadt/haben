import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { useAction } from "../lib/use-action.ts";
import { useBereichAktiv } from "../lib/use-bereich.ts";
import { dismissDauerbelegZurRechnung } from "../server/functions/dauerbelege.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { Icon } from "./Icon.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

interface Rechnung {
  id: string;
  supplierName: string;
}

function Vorschlag({ rechnung, busy, onAblehnen }: { rechnung: Rechnung; busy: boolean; onAblehnen: () => void }) {
  const [frage, setFrage] = useState(false);
  if (!useBereichAktiv("/dauerbelege")) return null;
  return (
    <section aria-label="Wiederkehrende Rechnung" className="banner banner-info">
      <Icon name="info" />
      <div className="stack" style={{ gap: 8 }}>
        <div>
          <strong>Wiederkehrende Rechnung?</strong>
          <div>
            Sie gilt für ein Jahr. Mit einem Dauerbeleg legt Haben zum nächsten Termin einen Beleg an, und der Vertrag steht unter „Verträge“. Diese Rechnung
            buchst du wie gewohnt.
          </div>
        </div>
        <div className="actions">
          <Link to="/dauerbelege/neu" search={{ beleg: rechnung.id }} className="btn btn-sm">
            Als Dauerbeleg anlegen
          </Link>
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setFrage(true)}>
            Nicht mehr vorschlagen
          </button>
        </div>
      </div>
      <ConfirmDialog
        open={frage}
        title={`Für „${rechnung.supplierName}“ keinen Dauerbeleg mehr vorschlagen?`}
        confirmLabel="Nicht mehr vorschlagen"
        danger
        onConfirm={onAblehnen}
        onClose={() => setFrage(false)}
      >
        <p>
          Das gilt für alle Rechnungen dieses Lieferanten und lässt sich nicht zurücknehmen. Einen Dauerbeleg kannst du weiterhin im Menü der Rechnung anlegen.
        </p>
      </ConfirmDialog>
    </section>
  );
}

/**
 * Rechnung über ein Jahr ohne Dauerbeleg zum Lieferanten (#4479). Der Hinweis öffnet nur das ausgefüllte Formular. Die Meldung
 * nach „Nicht mehr vorschlagen“ bleibt stehen: Der Knopf, auf dem der Fokus stand, ist dann weg.
 */
export function WiederkehrendeRechnung({ rechnung, vorschlagen }: { rechnung: Rechnung; vorschlagen: boolean }) {
  const router = useRouter();
  const dismiss = useServerFn(dismissDauerbelegZurRechnung);
  const { busy, notice, setNotice, run } = useAction();

  async function ablehnen() {
    const gelungen = await run(async () => {
      await dismiss({ data: rechnung.id });
      await router.invalidate();
    });
    if (gelungen) setNotice({ tone: "ok", text: `Für „${rechnung.supplierName}“ kommt kein Vorschlag mehr.`, fokus: true });
  }

  return (
    <>
      <NoticeBanner notice={notice} />
      {vorschlagen && <Vorschlag rechnung={rechnung} busy={busy} onAblehnen={() => void ablehnen()} />}
    </>
  );
}
