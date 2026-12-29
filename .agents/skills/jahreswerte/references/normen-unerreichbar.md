# Befund `normen-unerreichbar`

Aus dem Skill [`jahreswerte`](../SKILL.md#normen). Die genannten Normen waren zwei Läufe hintereinander nicht abrufbar, ihre Änderungen bemerkt der Workflow so lange nicht.

1. Den Grund in den Warnungen im Log lesen (`gh run view <id> --log`; zum Spiegel docs/entwicklung-jahreswerte.md, „Jahreswerte“):
   - `Spiegel ohne lesbares stand.json`: Das Auschecken von Speicherstadt/haben-normen ist gescheitert; den Grund nennt der Schritt `actions/checkout` im Log.
   - `älter als drei Tage` oder `beim Spiegeln nicht erreichbar`: Ist `abgerufen` in `stand.json` von Speicherstadt/haben-normen älter als einen Tag, steht der Job still. Dann anhalten und der Person sagen, dass der Betreiber des Jobs Bescheid braucht.
   - `nicht im Spiegel`: Ist die Norm oder ihre Adresse neu in `normen.json`, nach dem Merge den nächsten Abruf abwarten.
2. Auf dem eigenen Rechner `bun scripts/jahreswerte/pruefen.ts --trocken` laufen lassen. Meldet er für eine der Normen `norm-<id>`, die Schritte dazu im Skill unter „Normen“; ohne Befund ist nichts zu ändern. Erreicht auch dieser Rechner die Seite nicht (etwa in einer Cloud-Session), die Person bitten, den Befehl auf ihrem auszuführen.
3. Das Issue schließen, sobald im Log eines Laufs keine Warnung `nicht erreichbar` oder `nicht abgerufen` zu einer Norm mehr steht (`gh run view <id> --log`). Bleibt eine Norm danach zwei Läufe unerreichbar, entsteht ein neues.
