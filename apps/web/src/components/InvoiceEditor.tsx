import { distinctVatRates } from "@haben/core";
import type { ComponentProps } from "react";
import { useLoadedState } from "../lib/use-loaded-state.ts";
import { DesignPanel, useDesignDraft } from "./DesignPanel.tsx";
import { PreviewLayout, useDocumentPreview } from "./DocumentPreview.tsx";
import { Icon } from "./Icon.tsx";
import { FINALIZE_HINT_ID } from "./InvoiceEditorHinweise.tsx";
import { InvoiceEditorPreview } from "./InvoiceEditorPreview.tsx";
import { useInvoiceCopy } from "./InvoiceCopyButton.tsx";
import { InvoiceEditorActions } from "./InvoiceEditorActions.tsx";
import { InvoiceEditorPlan } from "./InvoiceEditorPlan.tsx";
import { previewInput } from "./invoice-editor-preview-input.ts";
import { InvoiceEditorDetails } from "./InvoiceEditorDetails.tsx";
import { InvoiceDeductsCard } from "./InvoiceDeductsCard.tsx";
import { InvoiceEditorDialogs } from "./InvoiceEditorDialogs.tsx";
import { InvoiceEditorHead } from "./InvoiceEditorHead.tsx";
import { InvoiceEditorLines } from "./InvoiceEditorLines.tsx";
import type { InvoiceEditorProps } from "./invoice-editor-types.ts";
import { useInvoiceEditor } from "./use-invoice-editor.ts";

export type { AbschlagOption, EditorInitial, QuoteOption } from "./invoice-editor-types.ts";
export { previewNumber } from "./invoice-editor-number.ts";

type EditorDesignPanelProps = Omit<ComponentProps<typeof DesignPanel>, "vatRates" | "layoutType"> & {
  kind: string;
  lines: readonly (Parameters<typeof distinctVatRates>[0][number] & { valid: boolean })[];
};

/** Gestaltung neben der Vorschau; Storno und Korrektur folgen dem Layout der Rechnung */
function EditorDesignPanel({ kind, lines, ...rest }: EditorDesignPanelProps) {
  return <DesignPanel {...rest} vatRates={distinctVatRates(lines.filter((l) => l.valid))} layoutType={kind === "angebot" ? "angebot" : "rechnung"} />;
}

export function InvoiceEditor(props: InvoiceEditorProps) {
  const editor = useInvoiceEditor(props);
  const {
    abschnitt,
    alreadyPaid,
    attachments,
    busy,
    copySource,
    form,
    format,
    id,
    kind,
    onSave,
    parsed,
    prepareCopy,
    quote,
    run,
    schluss,
    seller,
    setConfirmingDelete,
  } = editor;
  const onCopy = useInvoiceCopy(copySource, { busy, run }, prepareCopy);
  const preview = useDocumentPreview();
  const designDraft = useDesignDraft(seller.design);
  const [logo, setLogo] = useLoadedState(seller.logo ?? null);

  return (
    <>
      <InvoiceEditorDialogs editor={editor} />
      <InvoiceEditorHead editor={editor} preview={preview} replaces={props.replaces} />

      <PreviewLayout
        preview={preview}
        design={{
          panel: <EditorDesignPanel draft={designDraft} kind={kind} lines={parsed} logo={logo} onLogoChanged={setLogo} />,
          onClosed: designDraft.discard,
        }}
        label="Vorschau"
        caption={quote ? "PDF" : format === "zugferd" ? "PDF/A-3 mit eingebettetem XML" : "XRechnung (XML) mit PDF-Sichtkopie"}
        sheet={<InvoiceEditorPreview alreadyPaid={alreadyPaid} revision={logo} design={designDraft} input={previewInput(editor)} />}
      >
        <form ref={form} id="invoice-form" className="stack" onSubmit={onSave} noValidate>
          {/* Während eine Aktion läuft, gesperrt: Nach dem Speichern baut die Seite den Editor mit dem gespeicherten Stand neu auf,
              beim ersten Speichern auf der Adresse des Entwurfs, sonst mit dem neuen `updatedAt` im `key`. Was man bis dahin
              tippt, ginge verloren (#1148) */}
          <fieldset className="stack fieldset-plain" disabled={busy}>
            <InvoiceEditorDetails editor={editor} />

            {schluss && <InvoiceDeductsCard editor={editor} />}

            <InvoiceEditorLines editor={editor} />

            {quote && <InvoiceEditorPlan editor={editor} />}

            {attachments?.(abschnitt("anhaenge"))}

            <div className="banner banner-info" id={FINALIZE_HINT_ID}>
              <Icon name="info" />
              <span>
                {quote
                  ? "Nach dem Festschreiben bekommt das Angebot seine Nummer und ist nicht mehr änderbar. Nimmt der Kunde an, machst du daraus mit einem Klick eine Rechnung."
                  : "Nach dem Festschreiben bekommt die Rechnung ihre endgültige Nummer und ist nicht mehr änderbar. Korrekturen laufen über eine Stornorechnung oder Rechnungskorrektur."}
              </span>
            </div>
            {id && (
              <div className="actions">
                <button type="button" className="btn btn-danger" onClick={() => setConfirmingDelete(true)} disabled={busy}>
                  Entwurf löschen
                </button>
              </div>
            )}
          </fieldset>
        </form>
      </PreviewLayout>
      <InvoiceEditorActions editor={editor} preview={preview} onCopy={onCopy} />
    </>
  );
}
