// Schreibt die Schriften der Belege für die Auswahl „Schrift“ der Gestaltung als kleine WOFF2-Teilmengen nach
// apps/web/src/fonts/letterhead/: nur Latein (Grundbereich und Latin-1) mit €, Gedankenstrich und deutschen
// Anführungszeichen, je Schrift Normal und SemiBold. Die Liste zeigt nur Namen und die Probezeile; die vollen TTF in
// packages/dokumente/fonts bleiben für Typst. Statt rund 5 MB TTF lädt der Browser so rund 260 KB.
//
// Lizenz: Eine Teilmenge ist nach der SIL OFL 1.1 eine veränderte Fassung. Sie darf keinen reservierten Namen tragen
// (Lora, Source), deshalb bekommt jede intern den Namen aus LETTERHEAD_FONT_FILES („Belegschrift C“). Copyright, Marke
// und Lizenz (Name-IDs 0, 7, 13, 14) bleiben in der Datei; https://openfontlicense.org/webfonts-and-reserved-font-names/
//
// Neu erzeugen, wenn sich eine Datei in packages/dokumente/fonts oder LETTERHEAD_FONTS ändert. Braucht uv für fontTools
// mit Brotli, keine Abhängigkeit in package.json. Aufruf: bun scripts/letterhead-fonts/subset.ts
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { LETTERHEAD_FONTS, type LetterheadFont } from "../../packages/core/src/index.ts";
import { LETTERHEAD_FONT_FILES, subsetFileName } from "../../apps/web/src/lib/letterhead-font.ts";

const ROOT = join(import.meta.dirname, "../..");
const SOURCE = join(ROOT, "packages/dokumente/fonts");
const TARGET = join(ROOT, "apps/web/src/fonts/letterhead");
const UNICODES = "U+0020-007E,U+00A0-00FF,U+2013-2014,U+2018-201E,U+2026,U+20AC";
const FONTTOOLS = ["run", "--no-project", "--with", "fonttools[woff]"];

// Neue Namen: Familie (1, 4), Schnitt (2), Kennung (3), Version (5), PostScript (6); typografische Namen (16 bis 25) entfallen
const RENAME = `
import sys
from fontTools.ttLib import TTFont
path, family, weight = sys.argv[1:4]
font = TTFont(path)
names = font["name"]
for name_id in (16, 17, 18, 21, 22, 25):
    names.removeNames(nameID=name_id)
postscript = (family + "-" + weight).replace(" ", "")
renamed = {1: family if weight == "Regular" else family + " " + weight, 2: "Regular", 3: postscript + ";Haben",
           4: family + " " + weight, 5: "Teilmenge für Haben", 6: postscript}
for record in names.names:
    if record.nameID in renamed:
        record.string = renamed[record.nameID]
font.save(path)
`;

mkdirSync(TARGET, { recursive: true });
for (const font of Object.keys(LETTERHEAD_FONTS) as LetterheadFont[]) {
  const { regular, semibold, family } = LETTERHEAD_FONT_FILES[font];
  for (const [file, weight] of [
    [regular, "Regular"],
    [semibold, "SemiBold"],
  ] as const) {
    const target = join(TARGET, `${subsetFileName(font, weight)}.woff2`);
    execFileSync(
      "uv",
      [
        ...FONTTOOLS,
        "pyftsubset",
        join(SOURCE, `${file}.ttf`),
        `--unicodes=${UNICODES}`,
        "--flavor=woff2",
        "--layout-features=kern,liga,calt,lnum,tnum",
        "--no-hinting",
        "--name-IDs=*",
        "--name-languages=*",
        `--output-file=${target}`,
      ],
      { stdio: "inherit" },
    );
    execFileSync("uv", [...FONTTOOLS, "python", "-c", RENAME, target, family, weight], { stdio: "inherit" });
    console.log(file, "→", family, weight);
  }
}
