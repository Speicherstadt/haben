/**
 * Prüft die gebaute Website; was geprüft wird, steht in @speicherstadt/docs/check: Links und Anker, die Angaben für
 * Suchmaschinen und Sprachmodelle, noindex nur auf 404 und Weiterleitungen, Markdown, das als Text stehen blieb (auch
 * Listen), das Datum unter jeder Seite, keine fremden Schriften. Hier stehen die Regeln, die nur Haben hat.
 */
import { join } from "node:path";
import { runCheck } from "@speicherstadt/docs/check";
import { LANGUAGES, SITE } from "../src/site.ts";

await runCheck(join(import.meta.dirname, "../dist"), {
  site: SITE,
  languages: Object.keys(LANGUAGES),
  llms: true,
  everywhere: ["teufel-it.de/de/impressum/", "speicherstadt.org/datenschutz/"],
  required: [
    ["index.html", "application/ld+json"],
    // Alte Adressen mit Schrägstrich
    ["api/index.html", "url=../api.html"],
    // Alte Adressen der AGB und der Auftragsverarbeitung führen auf haben.cloud
    ["gehostet-agb.html", 'content="0; url=https://haben.cloud/agb/"'],
    ["gehostet-avv.html", 'content="0; url=https://haben.cloud/avv/"'],
    ["robots.txt", "Content-Signal: search=yes, ai-input=yes, ai-train=yes"],
    ["llms.txt", `](${SITE}/rechnungen.md): `],
    ["rechnungen.html", `rel="alternate" type="text/markdown" href="${SITE}/rechnungen.md"`],
  ],
});
