import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { importMessages, type AbrufAusnahme, type ImportMessage } from "../../components/BankImportMeldungen.tsx";
import { errorMessage } from "../../lib/format.ts";
import { importStatements } from "../../server/functions/bank-csv.ts";

type ImportAntwort = Awaited<ReturnType<typeof importStatements>>;
type Meldungsergebnis = { meldungen: ImportMessage[]; erfolgreich: boolean };

/** Meldungen zu den hochgeladenen Kontoauszügen, je Datei */
function importErgebnisse(results: ImportAntwort, files: File[]): ImportMessage[] {
  return results.flatMap((r, i) =>
    "error" in r && r.error
      ? [
          {
            tone: "danger" as const,
            text: r.error,
            datei: r.zuordnen ? { file: files[i]!, aktion: "Spalten zuordnen" as const } : undefined,
            kontoWaehlen: r.kontoWaehlen ? files[i] : undefined,
          },
        ]
      : "added" in r
        ? importMessages(r, files[i])
        : [],
  );
}

/** Nur die erfolgreich nachgeholte Ausnahme aus der laufenden Gruppe entfernen. */
export function abrufNachtrag(bisher: ImportMessage[], ausnahme: AbrufAusnahme, { meldungen, erfolgreich }: Meldungsergebnis): ImportMessage[] {
  return [...(erfolgreich ? bisher.filter((m) => m.abrufAusnahme !== ausnahme) : bisher), ...meldungen];
}

export function useDateienImportieren() {
  const router = useRouter();
  const importFiles = useServerFn(importStatements);
  return async (files: File[], accountId: string | null, ausnahme?: Pick<AbrufAusnahme, "zuordnungBestaetigung">): Promise<Meldungsergebnis> => {
    const form = new FormData();
    for (const file of files) form.append("files", file);
    if (accountId) form.append("accountId", accountId);
    if (ausnahme) {
      form.append("trotzAbruf", "ja");
      if (ausnahme.zuordnungBestaetigung) form.append("zuordnungBestaetigung", ausnahme.zuordnungBestaetigung);
    }
    try {
      const results = await importFiles({ data: form });
      return { meldungen: importErgebnisse(results, files), erfolgreich: results.some((r) => "added" in r) };
    } catch (error) {
      return { meldungen: [{ tone: "danger", text: errorMessage(error) }], erfolgreich: false };
    } finally {
      void router.invalidate();
    }
  };
}

/** Verwaltet die Gruppe der Meldungen, auch bei einer nachträglichen Kontowahl oder Ausnahme. */
export function useDateiMeldungen() {
  const importFiles = useDateienImportieren();
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<ImportMessage[]>([]);

  async function importieren(files: File[], accountId: string | null) {
    if (files.length === 0 || busy) return;
    setBusy(true);
    setMessages([]);
    try {
      setMessages((await importFiles(files, accountId)).meldungen);
    } finally {
      setBusy(false);
    }
  }

  async function kontoGewaehlt(file: File, accountId: string) {
    if (busy) return;
    setBusy(true);
    try {
      const { meldungen } = await importFiles([file], accountId);
      setMessages((bisher) => [...bisher.filter((m) => m.kontoWaehlen !== file), ...meldungen]);
    } finally {
      setBusy(false);
    }
  }

  async function trotzAbruf(ausnahme: AbrufAusnahme) {
    if (busy) return;
    setBusy(true);
    try {
      const nachtrag = await importFiles([ausnahme.file], ausnahme.accountId, ausnahme);
      setMessages((bisher) => abrufNachtrag(bisher, ausnahme, nachtrag));
    } finally {
      setBusy(false);
    }
  }

  return { busy, messages, setMessages, importieren, kontoGewaehlt, trotzAbruf };
}
