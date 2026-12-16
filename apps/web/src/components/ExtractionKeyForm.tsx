import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { useAction } from "../lib/use-action.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { deleteExtractionKeyFn, saveExtractionKeyFn } from "../server/functions/documents.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { Field } from "./Field.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

/** Wie extractionKeySchema auf dem Server, damit der Fehler am Feld steht statt nach dem Absenden */
const SCHLUESSEL = /^sk-ant-[A-Za-z0-9_-]+$/;

/**
 * Einstellungen › KI-Assistenten und API: Anthropic-Schlüssel für die Belegauslesung eintragen, ersetzen oder entfernen.
 * Nur zu sehen, solange die Umgebung keinen Anbieter vorgibt. Der Schlüssel kommt nie zurück in den Browser.
 */
export function ExtractionKeyForm({ stored }: { stored: boolean }) {
  const router = useRouter();
  const save = useServerFn(saveExtractionKeyFn);
  const remove = useServerFn(deleteExtractionKeyFn);
  const { busy, notice, run } = useAction();
  const [key, setKey] = useState("");
  const [removing, setRemoving] = useState(false);
  const { form, error, check } = useSubmitCheck({
    key: SCHLUESSEL.test(key.trim()) ? null : "Ein Schlüssel der Anthropic-API beginnt mit sk-ant- und hat keine Leerzeichen.",
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!check()) return;
    void run(async () => {
      await save({ data: key.trim() });
      setKey("");
      await router.invalidate();
    }, "Schlüssel gespeichert. Neue Belege liest Claude jetzt aus.");
  };

  return (
    <>
      <ConfirmDialog
        open={removing}
        title="Schlüssel entfernen?"
        confirmLabel="Entfernen"
        danger
        onConfirm={() =>
          void run(async () => {
            await remove();
            await router.invalidate();
          }, "Schlüssel entfernt. Die KI-Auslesung ist aus.")
        }
        onClose={() => setRemoving(false)}
      >
        <p>Haben vergisst den Schlüssel und liest neue Belege nicht mehr aus. Bereits ausgelesene Felder bleiben, wie sie sind.</p>
      </ConfirmDialog>
      <form ref={form} onSubmit={onSubmit} className="stack" style={{ gap: 12, maxWidth: 520 }} noValidate>
        <Field
          label="Anthropic-API-Schlüssel"
          hint="Aus der Anthropic Console. Haben speichert ihn verschlüsselt und zeigt ihn nicht wieder an; die Kosten rechnet Anthropic mit dir ab."
          error={error("key")}
        >
          {(control) => (
            <input
              {...control}
              type="password"
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="off"
              value={key}
              placeholder={stored ? "Neuen Schlüssel eintragen" : "sk-ant-…"}
              onChange={(e) => setKey(e.target.value)}
            />
          )}
        </Field>
        <div className="actions" style={{ flexWrap: "wrap" }}>
          {stored && (
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => setRemoving(true)}>
              Entfernen
            </button>
          )}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {stored ? "Schlüssel ersetzen" : "Schlüssel speichern"}
          </button>
        </div>
      </form>
      <NoticeBanner notice={notice} />
    </>
  );
}
