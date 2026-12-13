import { gueltigesZahlungsziel } from "../lib/invoice.ts";
import {
  amountError,
  type Allocation,
  dauerbelegSummen,
  KLEINBETRAG_GRENZE,
  KLEINBETRAG_HINWEIS,
  parseEuro,
  type Cents,
  type Recurrence,
  type Rechtsform,
} from "@haben/core";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { savedAsChoice, type ContactChoice } from "./ContactCombobox.tsx";
import { DauerbelegVorschau } from "./DauerbelegVorschau.tsx";
import { NewContactDialog } from "./NewContactDialog.tsx";
import {
  aendereBetragszeile,
  betragszeileAus,
  betragszeileAusVorlage,
  bruttoLesbar,
  kleinbetraegeAus,
  steuerausweisUmschalten,
  type Betragszeile,
} from "../lib/betragszeile.ts";
import {
  aendereVorlagenZeile,
  anteilMitFlaeche,
  dauerbelegPlatzhalter,
  flaechenBetraege,
  formularBetraege,
  naechsteTermine,
  nullNebenBetrag,
  satzSchonDarueber,
  neuePosition,
  ohneSteuerausweis,
  ohneSteuerausweisBeimLaden,
  steuerausweisZurueck,
  zeilenAusVorlage,
} from "../lib/dauerbeleg.ts";
import { flaecheZeileFehler } from "../lib/flaeche.ts";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { DAUERBELEG_ABSCHNITT_ID, DAUERBELEG_FELDER, DauerbelegAbschnitte } from "./DauerbelegAbschnitte.tsx";
import type { SteuerNachweis } from "./DauerbelegDokument.tsx";
import { DauerbelegPositionen } from "./DauerbelegPositionen.tsx";
import { DauerbelegDaten, type DauerbelegState, DauerbelegTermine, RATES, type Rate } from "./DauerbelegTeile.tsx";
import { type Aktion, useAbschnitte } from "./use-abschnitte.ts";

export interface DauerbelegValues {
  name: string;
  supplierName: string;
  supplierUstId: string;
  supplierContactId: string | null;
  reference: string;
  payment: "bank" | "privat" | "kasse";
  /** Positionen der Vorlage (#1975): Kategorie, Beschreibung, Schlüssel und an einer Entnahme der Verweis auf ihre Zeile */
  amounts: {
    taxRate: Rate;
    net: number;
    tax: number;
    category: string;
    description?: string;
    key?: string;
    parentKey?: string | null;
    /** Nur an einer Entnahme: die Fläche, aus der ihr Betrag entsteht (#2812) */
    allocation?: Allocation | null;
  }[];
  taxShown: boolean;
  /** Kleinbetragsrechnung: Endbetrag mit Steuersatz bis 250 € je Termin (§ 33 UStDV, #1101) */
  kleinbetrag: boolean;
  note: string;
  recurrence: Recurrence;
  nextDate: string;
  endDate: string | null;
  dueDays: number;
}

const KEIN_SATZ: Rate[] = [0];
let nextKey = 1;

/** ID des Formulars: Speichern steht im Seitenkopf und in der Leiste am Handy (`form`) */
export const DAUERBELEG_FORM_ID = "dauerbeleg-form";

/** Länge des Lieferantennamens wie auf dem Server (`supplierName` in `server/modules/belege/dauerbelege.ts`) */
const LIEFERANT_MAX = 200;

/**
 * Formular für einen Dauerbeleg wie die Serie (DESIGN.md, Beleg-Editoren): Vorlagedaten, Termine, Positionen, das Seltene
 * eingeklappt; daneben der nächste Beleg und `seite`. Beim Anlegen ist der Vertrag Pflicht, beim Ändern ersetzt eine neue
 * Datei ihn nur für künftige Belege.
 */
export function DauerbelegForm({
  initial,
  suppliers,
  categories,
  kleinunternehmer,
  rechtsform,
  isNew,
  withoutFile = false,
  vertrag = null,
  laeuft = true,
  anchorDay,
  busy,
  run,
  erfolg,
  seite,
  onSubmit,
  onDirtyChange,
}: {
  initial: DauerbelegValues;
  suppliers: ContactChoice[];
  categories: { value: string; label: string }[];
  kleinunternehmer: boolean;
  rechtsform: Rechtsform;
  isNew: boolean;
  /** Übernommene Vorlage ohne Datei: Die Datei ist vor dem Fortsetzen nötig */
  withoutFile?: boolean;
  /** Die hinterlegte Datei einer gespeicherten Vorlage, am Feld verlinkt */
  vertrag?: { href: string; name: string; groesse: string } | null;
  /**
   * Ob die Vorlage aktiv ist. Pausiert oder beendet entsteht am nächsten Termin kein Beleg, Fortsetzen macht beim ersten
   * Termin ab heute weiter: Die Karte „Nächster Beleg“ fehlt dann, statt einen Termin zu nennen, an dem nichts entsteht
   */
  laeuft?: boolean;
  /** Gespeicherter Ankertag einer Vorlage: Ein unveränderter Monatstermin behält ihn (naechsteTermine) */
  anchorDay?: number;
  busy: boolean;
  run: Aktion;
  /** Meldung nach dem Speichern */
  erfolg?: string;
  /** In der Spalte neben dem Formular, unter dem nächsten Beleg: angelegte Belege, Herkunft aus sevDesk */
  seite?: ReactNode;
  onSubmit: (values: DauerbelegValues, file: File | null) => Promise<unknown>;
  /** Meldet ungespeicherte Änderungen an die Seite; nach dem Neuaufbau mit dem gespeicherten Stand wieder false */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [v, setV] = useState<DauerbelegState>(() => dauerbelegState(initial));
  const set = (patch: Partial<DauerbelegState>) => setV((prev) => ({ ...prev, ...patch }));
  /** Getippter Name, wenn der Dialog für einen neuen Lieferanten offen ist; null = geschlossen */
  const [newSupplierName, setNewSupplierName] = useState<string | null>(null);
  const { nachweis, amounts, chooseNachweis, updateAmount, removeAmount, addRate, addFlaeche } = useBetraege(initial);
  const fileRef = useRef<HTMLInputElement>(null);
  // Ob eine Datei gewählt ist, für die Prüfung beim Speichern; die Datei selbst liest submit aus fileRef
  const [hasFile, setHasFile] = useState(false);
  // Ein ungültig getipptes Datum lässt den letzten gültigen Termin stehen; seine Werte gehören dann nicht ins Menü
  const [terminUngueltig, setTerminUngueltig] = useState(false);
  // Ein vertipptes Ende lässt das vorige in `v` stehen: Die folgenden Termine richteten sich sonst nach einem Ende, das nicht mehr gilt
  const [endeUngueltig, setEndeUngueltig] = useState(false);
  const platzhalter = dauerbelegPlatzhalter(terminUngueltig ? "" : v.nextDate);
  const pickSupplier = (supplier: ContactChoice | null) =>
    set(supplier ? { supplierContactId: supplier.id, supplierName: supplier.name, supplierUstId: supplier.ustId } : { supplierContactId: null });

  const klein = nachweis === "kleinbetrag" ? kleinbetraegeAus(amounts) : [];
  const parsed = amounts.map((a, i) => betragAus(a, nachweis, klein[i]));
  // Eine Fläche an der Entnahme teilt ihren Betrag (#2812): die Entnahme folgt dem Satz, die Position behält den Rest
  const sums = dauerbelegSummen(flaechenBetraege(parsed, amounts).betraege);
  const ungueltig = parsed.some((a, i) => amounts[i]!.flaeche === undefined && !a.valid);
  const fehler = dauerbelegErrors(v, amounts, nachweis, ungueltig, sums.gross, isNew && !hasFile);
  const { form, error, check } = useSubmitCheck(fehler);
  const abschnitte = useAbschnitte({ ids: DAUERBELEG_ABSCHNITT_ID, felder: DAUERBELEG_FELDER, formId: DAUERBELEG_FORM_ID, busy, runAction: run });
  // Nach einem Fehler beim Speichern steht der Fokus wieder im gesperrten Feld
  useFokusNachSperre(busy);
  // Ob die Steuer von Hand kam und welcher Betrag zuletzt eingegeben wurde, speichert Haben nicht: Zurückgetippt ist nichts offen
  const betraege = amounts.map(({ key: _key, taxTouched: _taxTouched, basis: _basis, ...a }) => a);
  useAenderungenMelden({ v, nachweis, betraege }, hasFile, onDirtyChange);

  function submit(event: FormEvent) {
    event.preventDefault();
    abschnitte.vorPruefung(fehler);
    if (!check()) return;
    const values: DauerbelegValues = {
      ...v,
      name: v.name.trim(),
      supplierName: v.supplierName.trim(),
      supplierUstId: v.supplierUstId.trim(),
      reference: v.reference.trim(),
      // Jede Zeile trägt ihre Kategorie und ist damit eine Position (#1975, #355); die Prüfung oben verlangt sie. Eine
      // Fläche teilt ihre Position und schreibt die Entnahme als eigene Zeile (#2812).
      amounts: formularBetraege(parsed, amounts),
      taxShown: nachweis === "ausweis",
      kleinbetrag: nachweis === "kleinbetrag",
      endDate: v.endDate || null,
      dueDays: Number(v.dueDays),
    };
    const file = fileRef.current?.files?.[0] ?? null;
    void abschnitte.run(() => onSubmit(values, file), erfolg);
  }

  return (
    <div className="editor-grid serie-grid">
      <form ref={form} id={DAUERBELEG_FORM_ID} className="stack" onSubmit={submit} aria-label="Dauerbeleg" noValidate>
        {/* Gesperrt, solange gespeichert oder pausiert wird: Danach baut die Seite das Formular mit dem neuen `updatedAt` im
            `key` neu auf, und was man bis dahin tippt, ginge verloren (#1793) */}
        <fieldset className="stack fieldset-plain" disabled={busy}>
          <DauerbelegDaten
            v={v}
            set={set}
            error={error}
            suppliers={suppliers}
            rechtsform={rechtsform}
            pickSupplier={pickSupplier}
            onCreateSupplier={setNewSupplierName}
            platzhalter={platzhalter}
            dokument={{ isNew, withoutFile, fileRef, setHasFile, nachweis, chooseNachweis, kleinunternehmer, aktuell: vertrag }}
          />
          <DauerbelegTermine v={v} set={set} error={error} isNew={isNew} onTerminUngueltig={setTerminUngueltig} onEndeUngueltig={setEndeUngueltig} />
          <DauerbelegPositionen
            error={error}
            categories={categories}
            amounts={amounts}
            parsed={parsed}
            nachweis={nachweis}
            sums={sums}
            updateAmount={updateAmount}
            removeAmount={removeAmount}
            addRate={addRate}
            addFlaeche={addFlaeche}
          />
          <DauerbelegAbschnitte v={v} set={set} error={error} platzhalter={platzhalter} abschnitt={abschnitte.abschnitt} />
        </fieldset>
      </form>
      <div className="stack">
        {laeuft && (
          <DauerbelegVorschau
            v={v}
            gross={sums.gross}
            termine={
              terminUngueltig || endeUngueltig
                ? []
                : naechsteTermine(v, anchorDay === undefined ? null : { nextDate: initial.nextDate, recurrence: initial.recurrence, anchorDay }, 3)
            }
          />
        )}
        {seite}
      </div>
      <NewContactDialog
        rolle="lieferant"
        name={newSupplierName}
        prefill={{ name: v.supplierName, ...(v.supplierUstId ? { ustId: v.supplierUstId } : {}) }}
        onSaved={(saved) => pickSupplier(savedAsChoice(saved))}
        onPickExisting={(id) => pickSupplier(suppliers.find((c) => c.id === id) ?? null)}
        onClose={() => setNewSupplierName(null)}
      />
    </div>
  );
}

/** Ungespeichert ist, was vom Stand beim Aufbau abweicht, und eine gewählte Datei; zurückgetippt ist nichts mehr offen */
function useAenderungenMelden(stand: unknown, hasFile: boolean, onDirtyChange?: (dirty: boolean) => void) {
  const jetzt = JSON.stringify(stand);
  const [anfang] = useState(jetzt);
  const dirty = hasFile || jetzt !== anfang;
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
}

function dauerbelegState({ amounts: _amounts, taxShown: _taxShown, kleinbetrag: _kleinbetrag, ...values }: DauerbelegValues): DauerbelegState {
  return { ...values, endDate: values.endDate ?? "", dueDays: String(values.dueDays) };
}

/** Fehler je Feld für die Prüfung beim Speichern; null, wo alles stimmt */
export function dauerbelegErrors(
  v: DauerbelegState,
  amounts: Betragszeile[],
  nachweis: SteuerNachweis,
  ungueltig: boolean,
  gross: number,
  fileMissing: boolean,
): Record<string, string | null> {
  const BETRAG = amountError("den Betrag", 85_000);
  const taxShown = nachweis === "ausweis";
  const nurBrutto = nachweis === "kleinbetrag";
  const kein = (text: string) => parseEuro(text) === null || parseEuro(text)! < 0;
  // Eine Fläche hängt an der Kategorie ihrer Position (#2875): Der Hinweis steht an der sichtbaren Position, nicht erst nach
  // dem Speichern an der ausgeblendeten Entnahme
  const kategorieVon = (zeile: Betragszeile) => amounts.find((z) => z.zeilenKey === zeile.parentKey)?.category ?? "";
  return {
    ...Object.fromEntries(
      amounts.flatMap((a, i) => [
        // Eine Entnahme mit Fläche trägt ihre Beträge aus der Fläche (#2812), sie hat keine eigenen Betragsfelder
        ...(a.flaeche
          ? [[`flaeche-${a.key}`, flaecheZeileFehler(kategorieVon(a), a.flaeche)]]
          : [
              [`kategorie-${a.key}`, a.category ? null : "Wähle die Kategorie."],
              [`netto-${a.key}`, !nurBrutto && kein(a.net) ? BETRAG : null],
              [`steuer-${a.key}`, taxShown && kein(a.tax) ? BETRAG : null],
              // Ein vertipptes Brutto lässt die vorigen Beträge stehen; gespeichert würde dann etwas anderes als eingegeben
              [`brutto-${a.key}`, (taxShown && !bruttoLesbar(a)) || (nurBrutto && kein(a.gross)) ? BETRAG : null],
            ]),
        [
          `satz-${a.key}`,
          !satzSchonDarueber(amounts, i)
            ? null
            : taxShown || nurBrutto
              ? "Diesen Satz gibt es schon in einer Zeile darüber."
              : "Ohne Steuerausweis steht jede Kategorie nur einmal. Fasse die Beträge in einer Position zusammen.",
        ],
      ]),
    ),
    summe: ungueltig ? null : gross <= 0 ? "Der Betrag je Beleg muss über 0 liegen." : nurBrutto && gross > KLEINBETRAG_GRENZE ? KLEINBETRAG_HINWEIS : null,
    name: v.name.trim() === "" ? "Trag eine Bezeichnung ein, etwa Büromiete Hafenstraße." : null,
    supplier:
      v.supplierName.trim() === ""
        ? "Trag den Lieferanten ein."
        : v.supplierName.trim().length > LIEFERANT_MAX
          ? `Der Name hat höchstens ${LIEFERANT_MAX} Zeichen.`
          : null,
    nextDate: v.nextDate ? null : "Wähle den Tag des ersten Belegs.",
    endDate: v.endDate && v.endDate < v.nextDate ? "Wähle einen Tag ab dem ersten Beleg." : null,
    due: gueltigesZahlungsziel(v.dueDays) ? null : "Trag ganze Tage von 0 bis 120 ein.",
    file: fileMissing ? "Wähle den Vertrag oder die Dauerrechnung." : null,
  };
}

/**
 * Betrag einer Zeile in Cent. Mit Steuerausweis Netto und Steuer wie eingegeben, ohne Steuer nur das Netto. Bei der
 * Kleinbetragsrechnung zählt nur der Endbetrag: Haben teilt ihn auf wie am Beleg (`kleinbetraegeAus`, § 35 Abs. 1 UStDV),
 * so wie es der Server nachrechnet.
 */
function betragAus(zeile: Betragszeile, nachweis: SteuerNachweis, betrag: { net: Cents; tax: Cents } | null | undefined) {
  // Die Zeilen teilen Betragszeile mit dem Beleg, der auch einen eigenen Satz kennt (#696); eine Vorlage wählt nur aus RATES
  const a = { ...zeile, taxRate: zeile.taxRate as Rate };
  if (nachweis === "kleinbetrag") {
    return betrag ? { taxRate: a.taxRate, ...betrag, valid: true } : { taxRate: a.taxRate, net: 0, tax: 0, valid: false };
  }
  const net = parseEuro(a.net);
  const tax = nachweis === "ausweis" ? parseEuro(a.tax) : 0;
  return { taxRate: a.taxRate, net: net ?? 0, tax: tax ?? 0, valid: net !== null && net >= 0 && tax !== null && tax >= 0 };
}

/**
 * Beträge je Satz und was das Dokument zur Steuer sagt. Bei der Kleinbetragsrechnung ist der Endbetrag die einzige Eingabe:
 * Ein anderer Satz teilt ihn neu auf, statt die Steuer aus dem verborgenen Netto zu rechnen (10,00 € + 1,90 € folgt auch aus
 * dem Netto, Review #1996); beim Wechsel bleibt der bisher sichtbare Betrag der Endbetrag.
 */
function useBetraege(initial: DauerbelegValues) {
  const [nachweis, setNachweis] = useState<SteuerNachweis>(initial.taxShown ? "ausweis" : initial.kleinbetrag ? "kleinbetrag" : "keine");
  // Stand vor dem Wechsel auf „Nicht ausgewiesen“, damit der Weg zurück nichts ändert (steuerausweisZurueck)
  const vorKeine = useRef<{ von: SteuerNachweis; vorher: Betragszeile[]; ohne: Betragszeile[] } | null>(null);
  const [amounts, setAmounts] = useState<Betragszeile[]>(() => {
    // Eine Entnahme nach Fläche kommt mit ihrer Position als eine Zeile ins Formular (#2812): Die Fläche teilt den ganzen
    // Betrag, den dann die Position trägt; erst das Speichern spaltet die Entnahme wieder ab.
    const geladen = zeilenAusVorlage(initial.amounts);
    const zeilen = geladen.map((a, i) => {
      const zeile = betragszeileAusVorlage(nextKey++, a, initial.taxShown || initial.kleinbetrag, nullNebenBetrag(geladen, i));
      // Jede Zeile braucht ihren Schlüssel, damit eine Entnahme auf ihre Ausgangsposition verweisen kann (#2812)
      const mitSchluessel = { ...zeile, zeilenKey: zeile.zeilenKey ?? crypto.randomUUID() };
      return initial.kleinbetrag ? { ...mitSchluessel, basis: "gross" as const } : mitSchluessel;
    });
    // Ohne Steuerausweis steht jede Position mit 0 %, auch eine ältere Vorlage mit anderem Satz und ohne Steuer
    return initial.taxShown || initial.kleinbetrag ? zeilen : ohneSteuerausweisBeimLaden(zeilen);
  });

  // Selbst geschuldete Steuer (§ 13b) gibt es am Dauerbeleg nicht; eine Entnahme nach Fläche folgt dem Satz ihrer Position
  function updateAmount(key: number, patch: Partial<Omit<Betragszeile, "key">>) {
    setAmounts((prev) => aendereVorlagenZeile(prev, key, patch));
  }

  function chooseNachweis(neu: SteuerNachweis) {
    const bisher = nachweis;
    const gemerkt = vorKeine.current;
    setNachweis(neu);
    setAmounts((prev) => {
      const umgeschaltet = steuerausweisUmschalten(prev, neu !== "keine");
      if (neu === "keine") {
        const ohne = ohneSteuerausweis(umgeschaltet);
        vorKeine.current = { von: bisher, vorher: prev, ohne };
        return ohne;
      }
      // Zurück, woher man kam: unberührte Positionen wie vorher, ein Fehlklick ändert nichts (steuerausweisZurueck)
      if (bisher === "keine" && gemerkt?.von === neu) return steuerausweisZurueck(umgeschaltet, gemerkt);
      if (neu !== "kleinbetrag") return umgeschaltet;
      // Ohne Steuer war das Netto sichtbar, mit Steuerausweis das Brutto
      return umgeschaltet.map((zeile, i) => aendereBetragszeile(zeile, { gross: bisher === "keine" ? prev[i]!.net : prev[i]!.gross }, false));
    });
  }

  /**
   * Eine Position mit der Kategorie der letzten und deren erstem freien Satz, wie am Beleg (#2274). Ist dort jeder Satz
   * vergeben, kommt sie ohne Kategorie: Gewählt wird sie dann an der Position, der doppelte Satz meldet sich am Feld.
   */
  function addRate() {
    setAmounts((prev) => {
      // Ohne Steuerausweis gibt es nur 0 %: Trägt die Kategorie ihn schon, kommt die Position ohne Kategorie
      const { taxRate, category } = neuePosition(prev, nachweis === "keine" ? KEIN_SATZ : RATES);
      return [...prev, { ...betragszeileAus(nextKey++, taxRate, 0, 0, true, false), category, zeilenKey: crypto.randomUUID() }];
    });
  }

  /**
   * Eine Entnahme nach Fläche unter der Position (#2812): Ihre Beträge entstehen beim Speichern aus der Fläche. Steht darunter
   * schon eine Entnahme (Privatanteil nach Prozent aus #1975), wird sie zur Zeile nach Fläche, statt eine zweite anzulegen.
   */
  function addFlaeche(key: number) {
    setAmounts((prev) => anteilMitFlaeche(prev, key, nextKey++));
  }

  /** Mit der Position geht ihre Unterzeile mit; ein Verweis ins Leere wäre keine Fläche mehr (#2812) */
  function removeAmount(key: number) {
    setAmounts((prev) => {
      const weg = prev.find((x) => x.key === key);
      return prev.filter((x) => x.key !== key && (weg?.zeilenKey === undefined || x.parentKey !== weg.zeilenKey));
    });
  }

  return { nachweis, amounts, chooseNachweis, updateAmount, removeAmount, addRate, addFlaeche };
}
