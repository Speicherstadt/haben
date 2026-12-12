import { TAX_TREATMENTS, vatTerritory } from "@haben/core";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { FORMAT_OPTIONEN, VARIANT_TITLE } from "../lib/invoice.ts";
import type { DraftInput } from "../server/modules/rechnungen/index.ts";
import { Accordion } from "./Accordion.tsx";
import { ArbeitskostenField } from "./ArbeitskostenField.tsx";
import { DeliveryAddressFields } from "./DeliveryAddressFields.tsx";
import { Field } from "./Field.tsx";
import { type Aufklappen, EinklappAbschnitt } from "./firma/EinklappAbschnitt.tsx";
import { InvoiceEditorPlan } from "./InvoiceEditorPlan.tsx";
import { ABSCHNITT_ID, bezugKurz, dokumentKurz, steuerKurz, zahlungKurz } from "./invoice-editor-abschnitte.ts";
import { AttachmentsInEInvoiceField, InvoiceCurrencyFields, InvoiceVariantFields, TERRITORY_HINT_ID } from "./InvoiceEditorDetails.tsx";
import { InvoicePaymentFields, InvoiceTaxFields } from "./InvoiceEditorFields.tsx";
import { FORMAT_HINT } from "./InvoiceEditorHinweise.tsx";
import { OrderReferenceFields } from "./OrderReferenceFields.tsx";
import { PropertyRetentionField } from "./PropertyRetentionField.tsx";
import { Select } from "./Select.tsx";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

// Karte unter den Positionen: was eine Vorgabe hat oder selten gebraucht wird, eingeklappt, der gesetzte Wert in der Überschrift
// (#355). Die Reihenfolge folgt dem Blatt: Zahlung, Steuer, Bezug und Lieferung, zuletzt Art und Format des Dokuments. Offen
// oder zu hält der Editor (use-invoice-editor-abschnitte), damit ein Fehler an einem Feld darin den Abschnitt aufklappt.

type Abschnitt = "zahlung" | "steuer" | "bezug" | "dokument" | "plan";

/** Alles Seltene in einer Karte, eine Zeile je Abschnitt; im Angebot mit dem Zahlungsplan, zuletzt die Anhänge (DESIGN.md, Beleg-Editoren) */
export function InvoiceEditorAbschnitte({ editor, anhaenge }: { editor: InvoiceEditorModel; anhaenge?: ReactNode }) {
  const { arbeitskostenAusweisen, attachmentsInEInvoice, bankverbindungen, contact, delivery, editable, error, format, kind, language } = editor;
  const { propertyRetention, quote, references, setArbeitskostenAusweisen, setAttachmentsInEInvoice, setDelivery, setFormat } = editor;
  const { setLanguage, setPropertyRetention, setReferences, touch } = editor;
  const { abschnitt, nachlauf } = useAbschnitteHalten(editor);
  const territoryDescription = editable && vatTerritory(contact?.land, contact?.plz) ? TERRITORY_HINT_ID : undefined;
  const kurz = abschnitteKurz(editor);
  return (
    <Accordion style={nachlauf ? { marginBottom: nachlauf } : undefined}>
      {(!quote || bankverbindungen.length > 0) && (
        <EinklappAbschnitt titel="Zahlung" kurz={kurz.zahlung} ebene={2} {...abschnitt("zahlung")}>
          <Raster>
            <InvoicePaymentFields editor={editor} />
          </Raster>
        </EinklappAbschnitt>
      )}
      {quote && <InvoiceEditorPlan editor={editor} aufklappen={abschnitt("plan")} />}
      <EinklappAbschnitt titel={kind === "rechnung" || quote ? "Steuer und Währung" : "Steuer"} kurz={kurz.steuer} ebene={2} {...abschnitt("steuer")}>
        <Raster>
          <InvoiceTaxFields editor={editor} territoryDescription={territoryDescription} />
          {(kind === "rechnung" || quote) && <InvoiceCurrencyFields editor={editor} />}
        </Raster>
        {!quote && <PropertyRetentionField checked={propertyRetention} onChange={touch(setPropertyRetention)} inherited={!editable} />}
        <ArbeitskostenField checked={arbeitskostenAusweisen} onChange={setArbeitskostenAusweisen} />
      </EinklappAbschnitt>
      <EinklappAbschnitt titel="Bestellung und Lieferung" kurz={kurz.bezug} ebene={2} {...abschnitt("bezug")}>
        <Raster>
          <OrderReferenceFields value={references} onChange={touch(setReferences)} disabled={!editable} />
          <DeliveryAddressFields
            value={delivery}
            onChange={touch(setDelivery)}
            customerLand={contact?.land}
            saved={contact?.lieferanschriften ?? []}
            error={error}
            disabled={!editable}
          />
        </Raster>
      </EinklappAbschnitt>
      <EinklappAbschnitt titel={quote ? "Sprache" : "Rechnungsart, E-Rechnung und Sprache"} kurz={kurz.dokument} ebene={2} {...abschnitt("dokument")}>
        <Raster>
          <InvoiceVariantFields editor={editor} />
          {!quote && (
            <Field label="E-Rechnungsformat" hint={FORMAT_HINT} style={{ gridColumn: "1 / -1" }}>
              {(control) => (
                <Select
                  {...control}
                  name="format"
                  value={format}
                  options={FORMAT_OPTIONEN}
                  onChange={(value) => touch(setFormat)(value as DraftInput["format"])}
                />
              )}
            </Field>
          )}
          {!quote && <AttachmentsInEInvoiceField checked={attachmentsInEInvoice} onChange={touch(setAttachmentsInEInvoice)} />}
          <Field
            label="Sprache"
            hint="Texte im PDF und in der E-Mail; die E-Rechnung selbst bleibt maschinenlesbar wie gehabt."
            style={{ gridColumn: "1 / -1" }}
          >
            {(control) => (
              <Select
                {...control}
                name="language"
                value={language}
                options={[
                  { value: "de", label: "Deutsch" },
                  { value: "en", label: "Englisch" },
                ]}
                disabled={!editable}
                onChange={(value) => touch(setLanguage)(value as "de" | "en")}
              />
            )}
          </Field>
        </Raster>
      </EinklappAbschnitt>
      {anhaenge}
    </Accordion>
  );
}

const Raster = ({ children }: { children: ReactNode }) => <div className="form-grid">{children}</div>;

/**
 * Die angeklickte Zeile bleibt unter der Maus: Wächst oder schrumpft die Seite beim Umschalten, gleicht das Rollen den Versatz
 * aus. Am Seitenende reicht Rollen nicht, wenn ein Abschnitt zuklappt und die Seite kürzer wird: Dann hält freier Platz unter
 * der Karte (`nachlauf`) die Zeile an ihrer Stelle; er verschwindet wieder, sobald er unter dem Bildrand liegt.
 */
function useAbschnitteHalten(editor: InvoiceEditorModel) {
  const halten = useRef<{ zeile: HTMLElement; oben: number } | null>(null);
  const [nachlauf, setNachlauf] = useState(0);
  // Nach jedem Bild, nicht nur nach einem Wechsel von offen und zu: Auch ein Fehler, der einen Abschnitt aufklappt, verschiebt;
  // ohne gemerkte Zeile kehrt der Effekt gleich zurück
  useLayoutEffect(() => {
    const gehalten = halten.current;
    if (!gehalten) return;
    const versatz = () => gehalten.zeile.getBoundingClientRect().top - gehalten.oben;
    if (versatz() !== 0) window.scrollBy(0, versatz());
    const rest = versatz();
    if (rest > 0.5) setNachlauf((bisher) => bisher + rest);
    else halten.current = null;
  });
  useEffect(() => {
    if (nachlauf === 0) return;
    const kuerzen = () => {
      const frei = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
      if (frei > 0 && !halten.current) setNachlauf((bisher) => Math.max(0, bisher - frei));
    };
    window.addEventListener("scroll", kuerzen, { passive: true });
    return () => window.removeEventListener("scroll", kuerzen);
  }, [nachlauf]);
  const abschnitt = (id: Abschnitt): Aufklappen & { id: string } => {
    const { offen, onOffen } = editor.abschnitt(id);
    return {
      id: ABSCHNITT_ID[id],
      offen,
      onOffen: (neu: boolean) => {
        const zeile = document.getElementById(ABSCHNITT_ID[id])?.closest("summary");
        if (zeile) halten.current = { zeile, oben: zeile.getBoundingClientRect().top };
        onOffen(neu);
      },
    };
  };
  return { abschnitt, nachlauf };
}

/** Was in den Abschnitten gesetzt ist, für ihre Überschriften */
function abschnitteKurz(editor: InvoiceEditorModel): Record<Exclude<Abschnitt, "plan">, string> {
  const { alreadyPaid, arbeitskostenAusweisen, attachmentsInEInvoice, currencyCode, delivery, dueDate, exchangeRate, foreign, format } = editor;
  const { hasIssueDate, kind, language, paymentMethod, paymentTermDays, propertyRetention, quote, references, skonto, taxTreatment, variant } = editor;
  return {
    zahlung: zahlungKurz({
      rechnung: kind === "rechnung",
      zahlungsart: alreadyPaid ? "bereits_bezahlt" : paymentMethod,
      tage: paymentTermDays,
      faellig: hasIssueDate ? dueDate : null,
      skonto: skonto.stufen.length > 0,
    }),
    steuer: steuerKurz({
      behandlung: TAX_TREATMENTS[taxTreatment].kurz,
      waehrung: kind === "rechnung" || quote ? currencyCode : null,
      kurs: foreign && !quote ? exchangeRate : "",
      grundstueck: !quote && propertyRetention,
      arbeitskosten: arbeitskostenAusweisen,
    }),
    bezug: bezugKurz({ ...references, delivery: delivery.art !== "kunde" }),
    dokument: dokumentKurz({
      art: kind === "rechnung" ? (variant ? VARIANT_TITLE[variant] : "Rechnung") : null,
      format: quote ? null : format,
      anhaengeImXml: !quote && attachmentsInEInvoice,
      language,
    }),
  };
}
