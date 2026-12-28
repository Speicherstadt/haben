import { useState } from "react";
import { FINTS_BANKEN, sucheFintsBank } from "../lib/fints-banken.ts";
import { Combobox } from "./Combobox.tsx";
import { Field } from "./Field.tsx";
import { NewTabLink } from "./NewTabLink.tsx";

export const FINTS_ANLEITUNG = "https://github.com/Speicherstadt/haben/blob/main/docs/installation-anbindungen.md#kontoabruf-über-fints";

interface Bank {
  blz: string;
  url: string;
}

/** Nur die Auswahl setzt beide Felder. Bei manuellen Änderungen darf kein fremder Bankname stehen bleiben. */
export function FintsBankfelder({
  bank,
  zugangGeleert,
  onChange,
  fehler,
  busy,
}: {
  bank: Bank;
  zugangGeleert: boolean;
  onChange: (bank: Bank) => void;
  fehler: (feld: "blz" | "url") => string | undefined;
  busy: boolean;
}) {
  const [suche, setSuche] = useState<string | null>(null);
  const gewaehlt = FINTS_BANKEN.find((b) => b.blz === bank.blz && b.url === bank.url);

  return (
    <>
      <Field
        label="Bank (optional)"
        announceHint
        hint={
          zugangGeleert
            ? "Bankleitzahl oder Adresse geändert. Gib deine Zugangsdaten erneut ein."
            : gewaehlt
              ? "Bankleitzahl und Adresse sind eingetragen. Du kannst beide ändern."
              : "Die Suche bleibt im Browser. Fehlt deine Bank, trage die Daten unten ein."
        }
      >
        {(control) => (
          <Combobox
            {...control}
            autoFocus
            disabled={busy}
            placeholder="Name, BLZ oder deutsche IBAN"
            value={suche ?? gewaehlt?.name ?? ""}
            onInput={setSuche}
            onBlur={() => setSuche(null)}
            search={() => sucheFintsBank(suche ?? "")}
            describe={(b) => ({
              key: b.blz,
              label: b.name,
              meta: b.kontoBlz ? `FinTS-BLZ ${b.blz} · IBAN-BLZ ${b.kontoBlz}` : `BLZ ${b.blz}`,
              selected: b === gewaehlt,
            })}
            noHits="Keine Bank gefunden. Prüfe die Eingabe oder trage die Daten von Hand ein."
            onPick={({ blz, url }) => {
              setSuche(null);
              onChange({ blz, url });
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
          />
        )}
      </Field>
      <Field label="Bankleitzahl" error={fehler("blz")} hint="Acht Ziffern, meist die Stellen 5 bis 12 der deutschen IBAN.">
        {(control) => (
          <input
            {...control}
            value={bank.blz}
            onChange={(e) => onChange({ blz: e.target.value, url: gewaehlt ? "" : bank.url })}
            inputMode="numeric"
            required
          />
        )}
      </Field>
      <FintsAdresse url={bank.url} fehler={fehler("url")} onChange={(url) => onChange({ ...bank, url })} />
    </>
  );
}

/** Auch lange Pfade sollen auf dem Handy vollständig zu sehen sein. */
function FintsAdresse({ url, fehler, onChange }: { url: string; fehler: string | undefined; onChange: (url: string) => void }) {
  return (
    <Field
      label="FinTS-Adresse der Bank"
      error={fehler}
      hint={
        <>
          Prüfe die Adresse anhand der FinTS-Angaben deiner Bank. Dorthin sendet Haben Anmeldename und PIN.{" "}
          <NewTabLink href={FINTS_ANLEITUNG}>Anleitung</NewTabLink>
        </>
      }
    >
      {(control) => (
        <textarea
          {...control}
          rows={2}
          inputMode="url"
          autoComplete="off"
          style={{ fieldSizing: "content", minHeight: "var(--control-h)" }}
          value={url}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://"
          required
          spellCheck={false}
        />
      )}
    </Field>
  );
}
