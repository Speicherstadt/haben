# Vorläufig nach dem PAP des Vorjahres

Erscheint der PAP zu spät, kann das BMF anordnen, bis auf Weiteres nach dem des Vorjahres zu rechnen (2027: Schreiben vom 4.12.2026, IV C 5 - S 2361/00025/017/034).

## Jahr vorläufig freigeben

1. In `packages/core/src/lohnsteuer/index.ts` das Jahr mit Fundstelle in `PAP_UEBERGANG` eintragen. Haben rechnet dann, und jede Abrechnung der Stufe A trägt den Vermerk „Lohnsteuer vorläufig“, auch im PDF.
2. In `lohnsteuer.test.ts`, `LOHN_BMF` (`apps/web/e2e/gmbh-lohn.spec.ts`), `docs/lohn.md` und `docs/roadmap.md` das Jahr nennen, das Schreiben in `docs/lohn-pflichten.md`.
3. Das Issue `pap-<Jahr>-fehlt` bleibt offen (`Refs #…`).

## Der PAP erscheint

Zusätzlich zu den Schritten unter „Lohnsteuer: PAP“:

1. Das Schreiben zur Bekanntmachung lesen: ab wann der neue PAP gilt und wie die Monate davor zu korrigieren sind (§ 41c EStG).
2. Gilt er für das ganze Jahr: mit dem Eintrag in `PAP_JAHRE` den in `PAP_UEBERGANG` entfernen. Gilt er erst ab einem Monat: `lohnsteuer()` wählt bisher nur nach dem Jahr und braucht dann den Monat; davor bleibt es beim PAP des Vorjahres. In beiden Fällen in `packages/core/src/sozialversicherung/werte.test.ts` den PAP des Jahres und in `LOHN_BMF` die neuen Beträge eintragen.
3. Festgeschriebene Abrechnungen mit dem Vermerk sind nach dem alten PAP gerechnet: im Pull Request sagen, wie die Korrektur geht.
4. Offene Entwürfe mit dem Vermerk lehnt `festschreiben` (`apps/web/src/server/modules/lohn/payroll.ts`) dann ab, sie sind neu zu berechnen. Die Meldung dort nennt nur geänderte Firmendaten als Grund: den neuen PAP ergänzen.
5. Doku: in `docs/lohn.md` den Absatz zum vorläufigen Jahr ersetzen (wie die Monate davor zu korrigieren sind), in `docs/roadmap.md` den Satz streichen, in `docs/lohn-pflichten.md` den PAP als Quelle nennen.
