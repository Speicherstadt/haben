import { type BasisPoints, type BuchungsregelBedingung, type BuchungsregelFeld, parseEuro } from "@haben/core";
import { type FormEvent, useRef, useState } from "react";
import type { Notice } from "../lib/use-action.ts";
import type { getBuchungsregeln } from "../server/functions/buchungsregeln.ts";
import { FormDialog } from "./FormDialog.tsx";
import { BedingungenFelder, alsForm, neueBedingung, type BedingungForm } from "./BuchungsregelBedingungen.tsx";
import { GeltungWahl, KontenAuswahl } from "./BuchungsregelKonten.tsx";
import { KategorieFelder, type KategorieWahl } from "./KategorieFelder.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

type Data = Awaited<ReturnType<typeof getBuchungsregeln>>;
type Regel = Data["regeln"][number];

export type RegelEingabe = {
  id?: string;
  aktiv: boolean;
  alleBedingungen: boolean;
  alleKonten: boolean;
  kontoIds: string[];
  bedingungen: BuchungsregelBedingung[];
  kategorie: string;
  steuersatz: BasisPoints;
  ownAccountId?: string | null;
};

export function RegelDialog({
  dialog,
  data,
  busy,
  notice,
  onClose,
  onSave,
}: {
  dialog: { regel: Regel | null } | null;
  data: Data;
  busy: boolean;
  notice: Notice;
  onClose: () => void;
  onSave: (eingabe: RegelEingabe) => void;
}) {
  return (
    <FormDialog open={dialog !== null} title={dialog?.regel ? "Buchungsregel bearbeiten" : "Neue Buchungsregel"} onClose={onClose} gesperrt={busy}>
      {dialog && <RegelForm key={dialog.regel?.id ?? "neu"} data={data} regel={dialog.regel} busy={busy} notice={notice} onSave={onSave} onCancel={onClose} />}
    </FormDialog>
  );
}

function ZielAuswahl({ data, kategorie, onChange }: { data: Data; kategorie: KategorieWahl; onChange: (wahl: KategorieWahl) => void }) {
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="buchungsregel-abschnitt">Buchungsvorschlag</div>
      <div style={{ paddingLeft: 52 }}>
        <KategorieFelder
          options={{ kategorien: data.kategorien, kleinunternehmer: data.kleinunternehmer, ownAccounts: data.ownAccounts }}
          value={kategorie}
          amount={null}
          onChange={onChange}
        />
      </div>
    </div>
  );
}

function eingabeAusForm({
  regel,
  aktiv,
  alleBedingungen,
  alleKonten,
  kontoIds,
  bedingungen,
  kategorie,
}: {
  regel: Regel | null;
  aktiv: boolean;
  alleBedingungen: boolean;
  alleKonten: boolean;
  kontoIds: string[];
  bedingungen: BedingungForm[];
  kategorie: KategorieWahl;
}): { eingabe: RegelEingabe } | { feldFehler: Record<string, string>; ersteRef: string } {
  const feldFehler: Record<string, string> = {};
  const merke = (key: string, text: string) => {
    feldFehler[key] ??= text;
  };
  if (!alleKonten) {
    if (kontoIds.length === 0) merke("geltung", "Bitte mindestens ein Konto hinzufügen oder die Regel für alle Konten anlegen.");
    kontoIds.forEach((id, index) => {
      if (!id) merke(`konto-${index}`, "Bitte ein Konto wählen.");
    });
  }
  const aufbereitet: BuchungsregelBedingung[] = [];
  for (const [index, bedingung] of bedingungen.entries()) {
    if (!bedingung.feld) {
      merke(`feld-${index}`, "Bitte ein Feld wählen.");
      continue;
    }
    if (!bedingung.operator) {
      merke(`bedingung-${index}`, "Bitte eine Bedingung wählen.");
      continue;
    }
    if (bedingung.feld === "betrag") {
      const betrag = parseEuro(bedingung.betrag);
      if (betrag === null) {
        merke(`wert-${index}`, "Bitte einen Betrag angeben.");
        continue;
      }
      aufbereitet.push({ feld: "betrag", operator: bedingung.operator, betrag });
    } else {
      if (!bedingung.text.trim()) {
        merke(`wert-${index}`, "Bitte einen Text angeben.");
        continue;
      }
      aufbereitet.push({ feld: bedingung.feld, operator: bedingung.operator, text: bedingung.text.trim() });
    }
  }
  const ersteRef = Object.keys(feldFehler)[0];
  if (ersteRef) return { feldFehler, ersteRef };
  return {
    eingabe: {
      ...(regel ? { id: regel.id } : {}),
      aktiv,
      alleBedingungen,
      alleKonten,
      kontoIds,
      bedingungen: aufbereitet,
      kategorie: kategorie.kategorie,
      steuersatz: kategorie.steuersatz,
      ownAccountId: kategorie.ownAccountId ?? null,
    },
  };
}

function RegelForm({
  data,
  regel,
  busy,
  notice,
  onSave,
  onCancel,
}: {
  data: Data;
  regel: Regel | null;
  busy: boolean;
  notice: Notice;
  onSave: (eingabe: RegelEingabe) => void;
  onCancel: () => void;
}) {
  const aktiv = regel?.aktiv ?? true;
  const [alleBedingungen, setAlleBedingungen] = useState(regel?.alleBedingungen ?? true);
  const [alleKonten, setAlleKonten] = useState(regel?.alleKonten ?? true);
  const [kontoIds, setKontoIds] = useState<string[]>(regel?.kontoIds ?? []);
  const [bedingungen, setBedingungen] = useState<BedingungForm[]>(regel?.bedingungen.map(alsForm) ?? [neueBedingung()]);
  const [kategorie, setKategorie] = useState<KategorieWahl>(
    regel
      ? { kategorie: regel.kategorie, steuersatz: regel.steuersatz, ownAccountId: regel.ownAccountId ?? undefined }
      : { kategorie: "nichtSteuerbar", steuersatz: 0 },
  );
  const [feldFehler, setFeldFehler] = useState<Record<string, string>>({});
  const feldRefs = useRef<Record<string, HTMLInputElement | HTMLSelectElement | null>>({});
  const kontoVerfuegbar = data.konten.some((konto) => !kontoIds.includes(konto.id));

  function setzeBedingung(index: number, aenderung: Partial<BedingungForm>) {
    setFeldFehler({});
    setBedingungen((alle) => alle.map((bedingung, i) => (i === index ? { ...bedingung, ...aenderung } : bedingung)));
  }

  function setzeFeld(index: number, feld: BuchungsregelFeld | "") {
    setzeBedingung(index, { feld, operator: "", text: "", betrag: "" });
  }
  function hinzufuegenKonto() {
    const naechstes = data.konten.find((konto) => !kontoIds.includes(konto.id));
    setFeldFehler({});
    setAlleKonten(false);
    setKontoIds((alle) => [...alle, naechstes?.id ?? ""]);
  }
  function setzeKonto(index: number, id: string) {
    setFeldFehler({});
    setKontoIds((alle) => alle.map((kontoId, i) => (i === index ? id : kontoId)));
  }
  function entferneKonto(index: number) {
    setFeldFehler({});
    setKontoIds((alle) => alle.filter((_, i) => i !== index));
  }
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ergebnis = eingabeAusForm({ regel, aktiv, alleBedingungen, alleKonten, kontoIds, bedingungen, kategorie });
    if ("feldFehler" in ergebnis) {
      setFeldFehler(ergebnis.feldFehler);
      requestAnimationFrame(() => feldRefs.current[ergebnis.ersteRef]?.focus());
      return;
    }
    setFeldFehler({});
    onSave(ergebnis.eingabe);
  }

  return (
    <form className="stack" style={{ gap: 24 }} onSubmit={onSubmit} noValidate>
      <div className="stack" style={{ gap: 12 }}>
        <GeltungWahl
          alleKonten={alleKonten}
          error={feldFehler.geltung}
          geltungRef={(el) => {
            feldRefs.current.geltung = el;
          }}
          onChange={(alle) => {
            setFeldFehler({});
            setAlleKonten(alle);
          }}
        />
        <KontenAuswahl
          konten={data.konten}
          kontoIds={kontoIds}
          alleKonten={alleKonten}
          busy={busy}
          verfuegbar={kontoVerfuegbar}
          fehler={feldFehler}
          refs={feldRefs}
          onHinzufuegen={hinzufuegenKonto}
          onSetzen={setzeKonto}
          onEntfernen={entferneKonto}
        />
      </div>

      <BedingungenFelder
        bedingungen={bedingungen}
        alleBedingungen={alleBedingungen}
        busy={busy}
        fehler={feldFehler}
        refs={feldRefs}
        onAendern={setzeBedingung}
        onFeld={setzeFeld}
        onEntfernen={(index) => setBedingungen((alle) => alle.filter((_, i) => i !== index))}
        onHinzufuegen={() => setBedingungen((alle) => [...alle, neueBedingung()])}
        onVerknuepfung={setAlleBedingungen}
      />

      <ZielAuswahl data={data} kategorie={kategorie} onChange={setKategorie} />

      {notice?.tone === "danger" && <NoticeBanner notice={notice} />}

      <div className="actions">
        <button type="button" className="btn" disabled={busy} onClick={onCancel}>
          Abbrechen
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {regel ? "Speichern" : "Regel anlegen"}
        </button>
      </div>
    </form>
  );
}
