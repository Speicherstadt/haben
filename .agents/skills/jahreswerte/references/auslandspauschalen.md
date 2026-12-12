# Auslandspauschalen nachziehen

Befund `ausland-<Jahr>-fehlt`. Das BMF macht die Pauschbeträge für Verpflegungsmehraufwendungen im Ausland je Jahr bekannt, meist im November oder Dezember; Code in `packages/core/src/auslandspauschalen.ts`.

1. Das PDF „Steuerliche Behandlung von Reisekosten und Reisekostenvergütungen bei betrieblich und beruflich veranlassten Auslandsreisen ab 1. Januar <Jahr>“ laden: bundesfinanzministerium.de (BMF-Schreiben, Lohnsteuer; antwortet Rechnern in der Cloud oft mit 503) oder die Kopie beim Bayerischen Landesamt für Steuern (lfst.bayern.de, Steuerinfos, Auslandssachverhalte).
2. `bun scripts/auslandspauschalen/bmf.ts <Schreiben.pdf> packages/core/src/auslandspauschalen/<Jahr>.json` (braucht `pdftotext`). Das Skript bricht ab, wenn eine Zeile nicht passt; die Zahl der Zeilen mit der Übersicht vergleichen und die fett gedruckten Änderungen stichprobenartig prüfen.
3. Das Jahr in `SCHREIBEN` eintragen, mit Datum, Geschäftszeichen und Fundstelle im BStBl (sobald bekannt; die amtlichen Handbücher nennen sie, LStH Anhang 25). Verlängert das BMF die Beträge des Vorjahres ohne neue Übersicht, bekommt das Jahr die Tabelle des Vorjahres mit der Fundstelle des verlängernden Schreibens (2022: BMF-Schreiben vom 27. September 2021).
4. In `auslandspauschalen.test.ts` die Jahre nachziehen und veröffentlichte Landessätze für Teil- und Ganztage prüfen, einschließlich der im Fließtext zugeordneten Staaten. Arbeitnehmerbeispiele zur Mahlzeitenkürzung nicht auf die Unternehmerberechnung übertragen (Abgrenzung in `docs/pauschalen.md`, „Verpflegungsmehraufwand“).
