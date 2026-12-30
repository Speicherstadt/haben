# Vorläufig nach dem PAP des Vorjahres

Erscheint der PAP zu spät, kann das BMF anordnen, bis auf Weiteres nach dem des Vorjahres zu rechnen (2027: Schreiben vom 4.12.2026, IV C 5 - S 2361/00025/017/034). Ohne ein solches Schreiben bleibt das Jahr gesperrt, auch wenn ein Entwurf des PAP vorliegt.

## Jahr vorläufig freigeben

1. In `packages/core/src/lohnsteuer/index.ts` das Jahr mit Fundstelle in `PAP_UEBERGANG` eintragen. Haben rechnet dann, und jede Abrechnung der Stufe A trägt den Vermerk „Lohnsteuer vorläufig“, auch im PDF.
2. In `lohnsteuer.test.ts` und `docs/lohn.md` das Jahr nennen.
3. Das Issue `pap-<Jahr>-fehlt` bleibt offen (`Refs #…`). Der Workflow meldet den PAP trotzdem als `pap-<Jahr>`, sobald er erscheint.

## Der PAP erscheint

Zusätzlich zu den Schritten unter „Lohnsteuer: PAP“:

1. Das Schreiben zur Bekanntmachung lesen: ab wann der neue PAP gilt und wie die Monate davor zu korrigieren sind (§ 41c EStG). Gilt er erst ab einem Monat, braucht Haben für das Jahr beide.
2. Mit dem Eintrag in `PAP_JAHRE` den in `PAP_UEBERGANG` entfernen und in `packages/core/src/sozialversicherung/werte.test.ts` den PAP des Jahres eintragen.
3. Festgeschriebene Abrechnungen mit dem Vermerk sind nach dem alten PAP gerechnet: im Pull Request sagen, wie die Korrektur geht.
4. Offene Entwürfe mit dem Vermerk lehnt `festschreiben` (`apps/web/src/server/modules/lohn/payroll.ts`) dann ab, sie sind neu zu berechnen. Die Meldung dort nennt nur geänderte Firmendaten als Grund: den neuen PAP ergänzen.
