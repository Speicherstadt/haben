import { type BasisPoints, type BuchungsregelBedingung, type BuchungsregelFeld, parseEuro } from "@haben/core";
import { type FormEvent, useState } from "react";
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
}): { eingabe: RegelEingabe } | { fehler: string } {
  if (!alleKonten && kontoIds.length === 0) return { fehler: "Bitte mindestens ein Konto hinzufügen oder die Regel für alle Konten anlegen." };
  const aufbereitet: BuchungsregelBedingung[] = [];
  for (const [index, bedingung] of bedingungen.entries()) {
    if (!bedingung.feld) return { fehler: `Bedingung ${index + 1}: Bitte ein Feld wählen.` };
    if (!bedingung.operator) return { fehler: `Bedingung ${index + 1}: Bitte eine Bedingung wählen.` };
    if (bedingung.feld === "betrag") {
      const betrag = parseEuro(bedingung.betrag);
      if (betrag === null) return { fehler: `Bedingung ${index + 1}: Bitte einen Betrag angeben.` };
      aufbereitet.push({ feld: "betrag", operator: bedingung.operator, betrag });
    } else {
      if (!bedingung.text.trim()) return { fehler: `Bedingung ${index + 1}: Bitte einen Text angeben.` };
      aufbereitet.push({ feld: bedingung.feld, operator: bedingung.operator, text: bedingung.text.trim() });
    }
  }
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
  const [fehler, setFehler] = useState<string | null>(null);
  const kontoVerfuegbar = data.konten.some((konto) => !kontoIds.includes(konto.id));

  function setzeBedingung(index: number, aenderung: Partial<BedingungForm>) {
    setBedingungen((alle) => alle.map((bedingung, i) => (i === index ? { ...bedingung, ...aenderung } : bedingung)));
  }

  function setzeFeld(index: number, feld: BuchungsregelFeld | "") {
    setzeBedingung(index, { feld, operator: "", text: "", betrag: "" });
  }
  function hinzufuegenKonto() {
    const naechstes = data.konten.find((konto) => !kontoIds.includes(konto.id));
    setAlleKonten(false);
    setKontoIds((alle) => [...alle, naechstes?.id ?? ""]);
  }
  function setzeKonto(index: number, id: string) {
    setKontoIds((alle) => alle.map((kontoId, i) => (i === index ? id : kontoId)));
  }
  function entferneKonto(index: number) {
    setKontoIds((alle) => alle.filter((_, i) => i !== index));
  }
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFehler(null);
    const ergebnis = eingabeAusForm({ regel, aktiv, alleBedingungen, alleKonten, kontoIds, bedingungen, kategorie });
    if ("fehler" in ergebnis) setFehler(ergebnis.fehler);
    else onSave(ergebnis.eingabe);
  }

  return (
    <form className="stack" style={{ gap: 24 }} onSubmit={onSubmit} noValidate>
      <div className="stack" style={{ gap: 12 }}>
        <GeltungWahl alleKonten={alleKonten} onChange={setAlleKonten} />
        <KontenAuswahl
          konten={data.konten}
          kontoIds={kontoIds}
          alleKonten={alleKonten}
          busy={busy}
          verfuegbar={kontoVerfuegbar}
          onHinzufuegen={hinzufuegenKonto}
          onSetzen={setzeKonto}
          onEntfernen={entferneKonto}
        />
      </div>

      <BedingungenFelder
        bedingungen={bedingungen}
        alleBedingungen={alleBedingungen}
        busy={busy}
        onAendern={setzeBedingung}
        onFeld={setzeFeld}
        onEntfernen={(index) => setBedingungen((alle) => alle.filter((_, i) => i !== index))}
        onHinzufuegen={() => setBedingungen((alle) => [...alle, neueBedingung()])}
        onVerknuepfung={setAlleBedingungen}
      />

      <ZielAuswahl data={data} kategorie={kategorie} onChange={setKategorie} />

      {notice?.tone === "danger" && <NoticeBanner notice={notice} />}

      {fehler && (
        <div className="banner banner-danger" role="alert">
          {fehler}
        </div>
      )}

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
