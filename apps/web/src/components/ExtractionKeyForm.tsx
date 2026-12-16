import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { useAction } from "../lib/use-action.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import type { getExtractionSettings } from "../server/functions/documents.ts";
import { deleteExtractionKeyFn, saveExtractionKeyFn } from "../server/functions/documents.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { Field } from "./Field.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

type Settings = Awaited<ReturnType<typeof getExtractionSettings>>;
type Provider = "anthropic" | "openai" | "openrouter" | "ollama" | "openai-compatible";

/**
 * Anbieter, die sich hier einrichten lassen. OpenAI, OpenRouter, Ollama und ein eigener Dienst sprechen alle die
 * OpenAI-kompatible Schnittstelle; sie unterscheiden sich in Adresse, Vorgaben und Schlüsselform.
 */
const PROVIDERS: Record<
  Provider,
  {
    label: string;
    /** Vorgabe für die Adresse; leer heißt, der Anbieter hat keine */
    endpoint: string;
    /** Feste Adresse, die das Formular nicht zeigt */
    endpointFixed: boolean;
    keyRequired: boolean;
    keyLabel: string;
    keyHint: string;
    keyPlaceholder: string;
    keyPattern?: RegExp;
    keyError?: string;
    modelHint?: string;
    modelPlaceholder?: string;
  }
> = {
  anthropic: {
    label: "Anthropic (Claude, Cloud)",
    endpoint: "",
    endpointFixed: true,
    keyRequired: true,
    keyLabel: "Anthropic-API-Schlüssel",
    keyHint: "Aus der Anthropic Console. Haben speichert ihn verschlüsselt und zeigt ihn nicht wieder an; die Kosten rechnet Anthropic mit dir ab.",
    keyPlaceholder: "sk-ant-…",
    keyPattern: /^sk-ant-[A-Za-z0-9_-]+$/,
    keyError: "Ein Schlüssel der Anthropic-API beginnt mit sk-ant- und hat keine Leerzeichen.",
  },
  openai: {
    label: "OpenAI (Cloud)",
    endpoint: "https://api.openai.com/v1",
    endpointFixed: true,
    keyRequired: true,
    keyLabel: "OpenAI-API-Schlüssel",
    keyHint: "Aus der OpenAI-Plattform. Die Kosten rechnet OpenAI mit dir ab; das Modell muss Bilder lesen können.",
    keyPlaceholder: "sk-…",
    keyPattern: /^sk-[A-Za-z0-9_-]+$/,
    keyError: "Ein Schlüssel der OpenAI-API beginnt mit sk- und hat keine Leerzeichen.",
    modelHint: "Modellname wie in der OpenAI-Modellliste, etwa gpt-5.2 oder gpt-4.1-mini.",
    modelPlaceholder: "z. B. gpt-5.2",
  },
  openrouter: {
    label: "OpenRouter (Cloud)",
    endpoint: "https://openrouter.ai/api/v1",
    endpointFixed: true,
    keyRequired: true,
    keyLabel: "OpenRouter-API-Schlüssel",
    keyHint: "Aus den OpenRouter-Einstellungen. Die Kosten rechnet OpenRouter mit dir ab; das Modell muss Bilder lesen können.",
    keyPlaceholder: "sk-or-v1-…",
    keyPattern: /^sk-or-v1-[A-Za-z0-9_-]+$/,
    keyError: "Ein Schlüssel von OpenRouter beginnt mit sk-or-v1- und hat keine Leerzeichen.",
    modelHint: "Modellname wie in der Modellliste von OpenRouter, mit Bildeingabe, etwa qwen/qwen2.5-vl-72b-instruct.",
    modelPlaceholder: "z. B. qwen/qwen2.5-vl-72b-instruct",
  },
  ollama: {
    label: "Ollama (selbst betrieben)",
    endpoint: "http://localhost:11434/v1",
    endpointFixed: false,
    keyRequired: false,
    keyLabel: "Schlüssel (meist keiner)",
    keyHint: "Ollama verlangt normalerweise keinen Schlüssel. Nur wenn ein Proxy davor einen verlangt, trägst du ihn hier ein.",
    keyPlaceholder: "leer lassen, wenn keiner nötig ist",
    modelHint:
      "Vision-Modell aus Ollama, etwa qwen2.5vl:7b. Im Container ist localhost der Container; läuft Ollama auf dem Server, steht hier die Adresse des Servers.",
    modelPlaceholder: "z. B. qwen2.5vl:7b",
  },
  "openai-compatible": {
    label: "Eigener Dienst (OpenAI-kompatibel)",
    endpoint: "",
    endpointFixed: false,
    keyRequired: false,
    keyLabel: "Schlüssel (optional)",
    keyHint: "Nur wenn der Dienst einen verlangt; Haben schickt sonst keinen. Der Schlüssel steht nie in der Oberfläche oder im Log.",
    keyPlaceholder: "leer lassen, wenn keiner nötig ist",
    modelHint: "Modellname des Dienstes, mit Bildeingabe. Ein reines Textmodell liest nur die Textschicht, keine Scans.",
    modelPlaceholder: "z. B. qwen2.5vl:7b",
  },
};

const PROVIDER_ORDER: Provider[] = ["anthropic", "openai", "openrouter", "ollama", "openai-compatible"];

/**
 * Einstellungen › KI-Assistenten und API: Zugang der Belegauslesung eintragen, ersetzen oder entfernen — Anthropic,
 * OpenAI, OpenRouter, Ollama oder ein eigener OpenAI-kompatibler Dienst. Nur zu sehen, solange die Umgebung keinen
 * Anbieter vorgibt. Der Schlüssel kommt nie zurück in den Browser; beim Ersetzen trägst du ihn neu ein.
 */
export function ExtractionKeyForm({ settings }: { settings: Settings }) {
  const router = useRouter();
  const save = useServerFn(saveExtractionKeyFn);
  const remove = useServerFn(deleteExtractionKeyFn);
  const { busy, notice, run } = useAction();
  const stored = settings.source === "einstellungen";
  const [provider, setProvider] = useState<Provider>((settings.providerKind as Provider | undefined) ?? "anthropic");
  const [model, setModel] = useState(settings.model ?? "");
  const [endpoint, setEndpoint] = useState(settings.endpoint ?? "");
  const [key, setKey] = useState("");
  const [removing, setRemoving] = useState(false);

  const current = PROVIDERS[provider];
  const keyTrimmed = key.trim();
  const keyError = !keyTrimmed
    ? current.keyRequired
      ? "Bitte den Schlüssel eintragen."
      : null
    : /\s/.test(keyTrimmed)
      ? "Ein Schlüssel enthält keine Leerzeichen."
      : current.keyPattern && !current.keyPattern.test(keyTrimmed)
        ? (current.keyError ?? null)
        : null;
  const modelError =
    provider === "anthropic" || model.trim()
      ? /\s/.test(model.trim())
        ? "Ein Modellname enthält keine Leerzeichen."
        : null
      : "Bitte den Modellnamen eintragen.";
  const endpointError =
    provider === "openai-compatible" && !endpoint.trim()
      ? "Bitte die Adresse des Dienstes eintragen."
      : endpoint.trim() && !/^https?:\/\/\S+$/.test(endpoint.trim())
        ? "Bitte eine vollständige Adresse mit http:// oder https:// eintragen."
        : null;
  const { form, error, check } = useSubmitCheck({ key: keyError, model: modelError, endpoint: endpointError });

  const changeProvider = (next: Provider) => {
    setProvider(next);
    // Adresse und Modell gehören zum Anbieter: beim Wechsel gilt dessen Vorgabe, keine Reste des vorherigen
    setEndpoint(PROVIDERS[next].endpoint);
    if (next !== "anthropic") setModel("");
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!check()) return;
    void run(async () => {
      await save({
        data: {
          provider,
          model: provider === "anthropic" ? null : model.trim() || null,
          endpoint: provider === "anthropic" || current.endpointFixed ? null : endpoint.trim() || null,
          apiKey: keyTrimmed || null,
        },
      });
      setKey("");
      await router.invalidate();
    }, `Zugang gespeichert. Neue Belege liest ${current.label} jetzt aus.`);
  };

  return (
    <>
      <ConfirmDialog
        open={removing}
        title="Zugang entfernen?"
        confirmLabel="Entfernen"
        danger
        onConfirm={() =>
          void run(async () => {
            await remove();
            await router.invalidate();
          }, "Zugang entfernt. Die KI-Auslesung ist aus.")
        }
        onClose={() => setRemoving(false)}
      >
        <p>Haben vergisst Anbieter, Modell, Adresse und Schlüssel und liest neue Belege nicht mehr aus. Bereits ausgelesene Felder bleiben, wie sie sind.</p>
      </ConfirmDialog>
      <form ref={form} onSubmit={onSubmit} className="stack" style={{ gap: 12, maxWidth: 520 }} noValidate>
        <Field
          label="Anbieter"
          hint="Genau einer gilt. Ist auf dem Server ein Anbieter über Umgebungsvariablen gesetzt, hat der Vorrang und dieses Formular fehlt."
        >
          {(control) => (
            <select {...control} value={provider} onChange={(event) => changeProvider(event.target.value as Provider)}>
              {PROVIDER_ORDER.map((value) => (
                <option key={value} value={value}>
                  {PROVIDERS[value].label}
                </option>
              ))}
            </select>
          )}
        </Field>
        {provider !== "anthropic" && (
          <Field label="Modell" hint={current.modelHint} error={error("model")}>
            {(control) => (
              <input
                {...control}
                type="text"
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="off"
                value={model}
                placeholder={current.modelPlaceholder}
                onChange={(e) => setModel(e.target.value)}
              />
            )}
          </Field>
        )}
        {!current.endpointFixed && (
          <Field
            label={provider === "ollama" ? "Adresse (Ollama)" : "Adresse"}
            hint={
              provider === "ollama"
                ? "Basisadresse der OpenAI-kompatiblen Schnittstelle. Läuft Ollama auf demselben Server wie Haben, ist das je nach Betrieb host.docker.internal:11434 oder host.containers.internal:11434."
                : "Basisadresse des Dienstes, etwa https://ki.example.de/v1. /chat/completions hängt Haben selbst an."
            }
            error={error("endpoint")}
          >
            {(control) => (
              <input
                {...control}
                type="url"
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="off"
                value={endpoint}
                placeholder="http://localhost:11434/v1"
                onChange={(e) => setEndpoint(e.target.value)}
              />
            )}
          </Field>
        )}
        <Field label={current.keyLabel} hint={current.keyHint} error={error("key")}>
          {(control) => (
            <input
              {...control}
              type="password"
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="off"
              value={key}
              placeholder={stored ? "Neuen Schlüssel eintragen" : current.keyPlaceholder}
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
            {stored ? "Zugang ersetzen" : "Zugang speichern"}
          </button>
        </div>
      </form>
      <NoticeBanner notice={notice} />
    </>
  );
}
