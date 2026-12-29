---
title: "Entwicklung: Migrationen der Datenbank"
description: >-
  Migrationen für Haben anlegen und prüfen: Reihenfolge, Trigger, versiegelte Tabellen ändern und was beim
  Zusammenführen gilt.
# Für Entwickler: nicht in der Suche der Website (entwicklung-befehle.md, „Navigation und Suche“)
search:
  exclude: true
---

# Migrationen

Das Schema steht in `apps/web/src/server/db/schema.ts`, die Migrationen in `apps/web/drizzle/`.

1. Schema anpassen.
2. `bun run db:generate` erzeugt die SQL-Migration und den Snapshot in `drizzle/meta/`. Snapshots nie von Hand schreiben.
3. `bun run db:migrate` wendet sie lokal an. Im Container passiert das beim Start automatisch.

Trigger und Funktionen (Festschreibung, Versionierung, Audit-Log) kann drizzle-kit nicht aus dem Schema ableiten. Sie stehen in eigenen SQL-Migrationen, z. B. `0001_festschreibung.sql`, `0003_rechnungen_trigger.sql` oder `0010_lexoffice_trigger.sql`. Eine leere Migration dafür legst du so an und schreibst das SQL von Hand hinein:

```sh
cd apps/web && bun --bun drizzle-kit generate --custom --name=mein_trigger
```

Jede Triggerfunktion bekommt `SET search_path = public, pg_temp`. Schreibt sie in eine [nur von Triggern beschriebene Tabelle](architektur-sicherheit.md#unveränderbarkeit-und-manipulationserkennung), braucht sie auch `SECURITY DEFINER`. [`CREATE OR REPLACE FUNCTION`](https://www.postgresql.org/docs/18/sql-createfunction.html) verwirft beides; eine Migration, die eine solche Funktion neu anlegt, schreibt es wieder dazu. `apps/web/src/server/db/roles-audit-trigger.test.ts` prüft beides an allen Triggerfunktionen.

Ausführen darf eine neue Funktion zunächst [jede Rolle (`PUBLIC`)](https://www.postgresql.org/docs/18/ddl-priv.html#DDL-PRIV-DEFAULT); eine Triggerfunktion mit `SECURITY DEFINER` bekommt deshalb `REVOKE EXECUTE … FROM PUBLIC` dazu (wie in `0475_triggerfunktionen_ohne_public.sql`), sonst meldet die Prüfung der Sperren sie.

Ändert eine Migration Trigger, `haben_*`-Funktionen, Erweiterungen oder den Standardwert einer Spalte in einer Tabelle, die in ein Siegel eingeht (auch mit einer neuen Spalte), oder in `audit_log`, `audit_chain`, `seals` oder den Tabellen der Siegel, muss auch der ausgelieferte Sollbestand zur [Manipulationserkennung](buchhaltung-siegel.md) aktualisiert werden:

- `TEST_DATABASE_URL=postgres://haben:haben@localhost:5432/haben_test bun apps/web/src/server/db/write-trigger-inventory.ts` erzeugt ihn ausschließlich aus einer dafür neu angelegten und frisch migrierten Testdatenbank. `apps/web/src/server/db/trigger-inventory.test.ts` schlägt fehl, solange `trigger-inventory.json` daneben abweicht.
- Zeilensicherheit, Policies und Regeln in `public` meldet die Prüfung immer; eine Migration legt keine an.
- Eine Funktion, die eine Migration anlegt, heißt `haben_…` oder gehört zu einem Trigger, sonst meldet die Prüfung sie als zusätzliche Funktion; den Namen einer eingebauten Funktion trägt sie nie.
- Beim Wechsel der PostgreSQL-Hauptversion den Sollbestand neu erzeugen: Die von [`pg_get_functiondef` und `pg_get_expr`](https://www.postgresql.org/docs/18/functions-info.html#FUNCTIONS-INFO-CATALOG-TABLE) rekonstruierte SQL-Darstellung kann sich ändern, und der Sollbestand enthält die eingebauten Funktionen dieser Version, die nicht fest eingebaut sind, und die Objekte der Erweiterungen.

**Abgelöste Spalte.** Bleibt eine Spalte nach einem Umbau nur für Altbestand stehen, trage sie in `apps/web/src/server/db/retired-columns.ts` ein und lege in einer Migration je einen Trigger für INSERT und UPDATE an (Vorbild `0640_abgeloeste_spalten.sql`).

Neue Werte lehnt die Datenbank dann ab, auch in Tests. An offenen Zeilen gehen Leeren und alle anderen Änderungen weiter. Braucht ein Test Altbestand, schreibt er ihn mit `altbestandSchreiben` (`apps/web/src/server/test-db.ts`).

**Migrationswarteschlange.** Unter GitHub Actions → Migrationswarteschlange siehst du in der Zusammenfassung des täglichen Laufs, welche offenen PRs dieselbe Nummer beanspruchen oder auf einen anderen PR warten. Du kannst den Workflow auf `main` auch von Hand starten. Er liest nur den aktuellen Stand. Die Reihenfolge ist ein Vorschlag. Der Maintainer gibt weiterhin Bescheid, wann du dran bist.

Die Vorschau vergleicht bei PRs mit SQL-Migration den eigenen Anteil mit `main`. Lassen sich Basis oder Sollbestand nicht ermitteln, erhält der PR einen Prüfhinweis und keinen Platz. Sie nennt Konfliktdateien und gemeinsam geänderte Objekte im Sollbestand, auch wenn Git sie zusammenführen könnte.

Für PRs ohne weitere Dateikonflikte prüft sie auch das Zusammenspiel zu zweit. „Nur Metadaten/Inventar“ bedeutet, dass Git nur dort Konflikte sieht und keine gemeinsamen Änderungen am selben Inventarobjekt auffallen. Das sagt nichts über die Wirkung des SQL aus.

Dazu lädt Git die Commits ohne Checkout in ein temporäres Verzeichnis (`git merge-tree` mit `--merge-base`). Enthält ein PR einen Vorgänger, zählt dessen unveränderte SQL-Datei am selben Pfad nur beim Vorgänger. Bei gleichem Inhalt allein prüfe den Hinweis von Hand. Ändert sich der Stand während der Analyse, wiederholt die Vorschau den Vergleich einmal.

Ohne Vorgabe sortiert die Vorschau nach PR-Nummer. Nur PRs mit neuen SQL-Migrationen für `main` erhalten einen Platz. Entwürfe, abhängige und pausierte PRs bleiben ohne Platz sichtbar. Ein Mergekonflikt ändert die Reihenfolge nicht. Ändert sich der Stand beim Einlesen, starte den Lauf erneut. Ist eine Dateiliste unvollständig, prüfe den PR auf GitHub.

Mit `folge` legst du fest, welche PRs einen Platz bekommen und in welcher Reihenfolge. Mit `pause` setzt du einzelne aus. Trenne die Nummern durch Kommas. Lässt du ein Feld leer, gilt die jeweilige Repository-Variable `MIGRATIONSFOLGE` oder `MIGRATIONSPAUSE`, sofern gesetzt. Im folgenden lokalen Beispiel pausiert PR 3210.

```sh
MIGRATIONSFOLGE=3163,3210,3212 MIGRATIONSPAUSE=3210 bun scripts/prs/migrationen.ts
```

**Vor der Freigabe** kommen Pull Requests mit Migration einzeln dran. Gleiche deinen PR-Branch mit `main` ab, sobald du dran bist. Bei aufeinander aufbauenden PRs warte zuerst den Merge des Vorgängers ab und prüfe die Basis. Alle Migrationen seit dem gemeinsamen Vorfahren müssen deine eigenen sein. Bestehende Migrationen bleiben unverändert, weil sie auf laufenden Installationen schon angewendet sind.

Ändern sich bis zum Merge auf `main` die Migrationen, das Schema oder der Sollbestand, wiederhole den Abgleich. Andere Änderungen auf `main` erfordern keinen erneuten Abgleich. Ein neuer Push auf den PR-Branch erfordert eine neue Freigabe.

Starte im sauberen Arbeitsverzeichnis mit installierten Paketen, Git mit `merge-tree --write-tree` und einer Testdatenbank auf PostgreSQL 19. Verwende den Befehl nur für vertrauten Code. Er führt Schema und Migrationen aus beiden Branches aus.

**Ältere PR-Branches** können über `origin/main` in einem Fork neue Migrationen übersehen oder die Option `--pruefliste` ignorieren. Ruft `scripts/migrationen/abgleichen.ts` noch `origin/main` ab, fehlt es oder kennt es die benötigte Option nicht, nutze einen aktuellen Checkout von `Speicherstadt/haben` auf `main` mit installierten Paketen. Bleibe im Stammverzeichnis deines PR-Branches und ersetze `bun run db:reconcile` durch `bun ../haben-main/scripts/migrationen/abgleichen.ts`. Fehlt `db:pruefliste`, verwende entsprechend `bun ../haben-main/scripts/migrationen/pruefliste.ts`.

```sh
TEST_DATABASE_URL=postgres://haben:haben@localhost:5432/haben_test bun run db:reconcile
```

Der Abgleich holt `main` direkt von `Speicherstadt/haben` und zeigt den Commit an. Das gilt auch, wenn `origin` auf deinen Fork zeigt oder fehlt. Enthält dein Branch diesen Stand bereits, endet der Abgleich ohne Änderungen.

Sonst probiert das Skript den Merge in einem temporären Verzeichnis. Drizzle erzeugt höchstens einen Schema-Schritt und beliebig viele eigene SQL-Schritte in der bisherigen Reihenfolge neu. Ohne ausdrückliche Anmeldung zur Prüfliste muss das SQL bytegenau gleich bleiben. Eine frische Datenbank liefert den Sollbestand. Schlägt der Abruf fehl oder ändert sich `main` während der Probe, beginnt kein Merge.

**Prüfliste ergänzen.** Bei einer [nur anhängbaren Tabelle ohne Siegel](entwicklung.md#konventionen) gibt `bun run db:pruefliste allocation_files` die vollständige Funktion `haben_audited_append_only_tables()` auf Basis von `HEAD` aus. Ersetze den Beispielnamen durch die neue Tabelle, mehrere durch Kommas getrennt ohne Leerzeichen. Übernimm die Ausgabe als eigenen Schritt nach den Triggern in die neue Custom-Migration. Erzeuge anschließend den Sollbestand.

Fügt ein anderer PR vor dir Tabellen hinzu, gib beim lokalen Abgleich deine eigenen Namen nochmals an, etwa `bun run db:reconcile --pruefliste=allocation_files`. Voraussetzung ist eine konstante Liste wie in `0482_bilanzbeginn_schutz.sql`.

Nur diese Funktion wird aus der Liste auf `main` und den angemeldeten Namen sortiert neu erzeugt. PostgreSQL prüft die Definitionen, der Abgleich vergleicht den Sollbestand und die tatsächlichen Trigger. Bei Löschungen, Duplikaten, unangemeldeten Ergänzungen oder anderen Funktionskonflikten bricht er ab. Der Workflow der Warteschlange führt den Generator nie aus.

- Bei abweichendem SQL, mehreren Schema-Schritten, Änderungen derselben Triggerfunktion oder Konflikten im Quellcode führst du die Änderungen von Hand zusammen. Das gilt auch für Schema-Migrationen mit ergänztem SQL, etwa bei [versiegelten Tabellen](#versiegelte-tabellen-ändern). Erzeuge Journal und Snapshots immer mit Drizzle.
- Gelingt die Probe, steht der Merge ohne Commit bereit. Bei neuer Nummer nennt `db:reconcile` die `.ts`- und `.md`-Dateien mit dem vollständigen alten Migrationsnamen. Prüfe reine Nummernverweise selbst. Kontrolliere die Änderungen mit `git diff --cached MERGE_HEAD`, passe Verweise an und führe die betroffenen Tests aus. Mit `git merge --abort` verwirfst du den vorbereiteten Merge.

Die **Migrationsprüfung der CI** kannst du lokal auf dem zusammengeführten Stand gegen den aktuellen Zielbranch wiederholen. Verwende wie beim Abgleich nur vertrauten Code und eine separate Testinstanz mit dem Recht `CREATEDB`. Der Befehl liest auch neue Dateien im Arbeitsverzeichnis. Er verändert den Checkout nicht.

```sh
git fetch --no-tags https://github.com/Speicherstadt/haben.git refs/heads/main &&
  TEST_DATABASE_URL=postgres://haben:haben@localhost:5432/haben_test bun run db:check-migrations FETCH_HEAD
```

Der Check vergleicht Journal, SQL und Snapshots mit dem Zielbranch und lässt Drizzle das Schema gegen den letzten Snapshot prüfen. Anschließend vergleicht er eine Neuinstallation mit dem Update eines Bestands vom Zielbranch in zwei frischen Datenbanken.

Auf beiden Wegen müssen alle Tabellen und Spalten des letzten Snapshots vorhanden sein. Prüfe bei Abweichungen die gemeldete Migration, die Siegel, die Audit-Kette und den Sollbestand. Neue Siegelformate müssen dieselben Definitionen wie bei der Neuinstallation protokollieren. Für andere beabsichtigte Ergänzungen der Audit-Kette gehört ein eigener Nachweis in die Migrationsprüfung.

Rechnet eine Datenmigration mit Logik, die nur in TypeScript steht (etwa aus `@haben/core`), schreibst du sie nicht in SQL nach, sondern als Schritt in `apps/web/src/server/db/migrate.ts`:

- nach den SQL-Migrationen, unter derselben Sperre;
- in einer Transaktion mit dem Akteur `system:migration`;
- so, dass ein weiterer Start nichts mehr findet.

Weil dieser Schritt erst nach allen SQL-Migrationen läuft, darf keine spätere SQL-Migration die Spalten entfernen oder umdeuten, die er liest, solange eine Installation ihn noch vor sich haben kann. Braucht ein Versionssprung eine Zwischenversion, prüft die SQL-Migration die betroffenen Daten vor der Änderung und nennt im Fehlerfall den Updateweg.

Im Betrieb laufen Migrationen nie neben der App: Der Container migriert, bevor er den Server startet (`deploy/entrypoint.sh`, in der Entwicklung `deploy/dev/start.sh`), und jeder Weg in `deploy/` beendet beim Update den alten Container vor dem neuen, Helm mit `strategy: Recreate`; ein neuer Weg muss das ebenso halten. Zwei gleichzeitig startende Container migrieren über eine Sperre in `migrate.ts` nacheinander.

Eine Migration darf deshalb Tabellen sperren (`LOCK TABLE`), ohne die Reihenfolge auf die App abzustimmen, deren Schreibzugriffe selbst verschieden sperren (die Kette im Audit-Log mal vor, mal nach der Tabelle, die sie schreiben).

Ein Update, das den neuen startet, solange der alte noch läuft (Rolling Update), ist nicht vorgesehen, schon weil die Migrationen nur vorwärts gehen ([Kubernetes](kubernetes.md)). Lokal kann `bun run db:migrate` neben dem Dev-Server an einer solchen Sperre abbrechen; dann den Server kurz anhalten.

## Versiegelte Tabellen ändern

Ein Siegel geht über ein Dokument, das eine Dokumentfunktion je Art und Format (`haben_doc_<art>_<format>`, mit `BEGIN ATOMIC`) aus den Tabellen baut ([Unveränderbarkeit](architektur-sicherheit.md#unveränderbarkeit-und-manipulationserkennung)). Eine Migration an einer versiegelten Tabelle oder ihren Kindtabellen steht zwischen `SELECT haben_migration_begin();` und `SELECT haben_migration_check();`.

Die Prüfung danach bricht ab, wenn es einen Befund gibt, den es vorher nicht gab, oder einer fehlt. Beseitigt die Migration einen Befund mit Absicht, sagt sie es mit `haben_migration_check(befunde_beseitigen => true)`.

`haben_seal_format` legt ein neues Format an und bricht ab, wenn seine Dokumentfunktion eine Spalte oder Kindtabelle nicht mehr liest, die das vorige Format las.

Eine gewollte Ausnahme nennt die Migration mit `weglassen => '{tabelle.spalte}'` oder `'{tabelle}'`. Das neue Format steht im Audit-Log: Die Migration setzt vorher selbst `SELECT set_config('haben.actor', 'system:migration', true);`, weil eine frühere ihn zurückgesetzt haben kann; sonst gilt eine neue Instanz als Bestand mit Daten.

| Änderung | Was die Migration dazu tut |
| --- | --- |
| Tabelle oder Spalte umbenennen | Die Dokumentfunktionen folgen dem Umbenennen. Die Feldnamen im Dokument bleiben gleich. Ausdrücke mit alten Namen anpassen, etwa in PL/pgSQL-Triggern oder Aufrufen von `haben_seal_builder_sql` |
| Neue Spalte | ein neues Format mit der Spalte, sonst schlägt `siegel-dokumente.test.ts` fehl; kein Standardwert, der an festgeschriebenen Zeilen etwas einträgt |
| Neue Kindtabelle | ein neues Format mit ihr unter `teile` in der Beschreibung der Art; `siegel-dokumente.test.ts` merkt nicht, wenn es fehlt. Die `teile` des vorigen Formats bleiben |
| Standardwert ändern oder entfernen | nur die Klammer und ein neuer Sollbestand; die Prüfung vergleicht mit dem Wert beim Anlegen des Formats |
| Typ ändern, Spalte verlegen | Postgres lehnt das ab, solange eine Dokumentfunktion die Spalte liest. Die Migration löscht die Funktionen, ändert das Schema und legt sie unter demselben Namen neu an, sodass sie für die alten Zeilen dasselbe Dokument liefern; ein neues Format für neue Siegel |
| Neue Art | `haben_seal_rows` um die Art ergänzen, Dokumentfunktion und Format 1 anlegen, Trigger `EXECUTE FUNCTION haben_seal('<art>')` |

```sql
SELECT haben_migration_begin();
ALTER TABLE pauschalen ADD COLUMN vermerk text;
-- Neues Format aus der Beschreibung der Art wie in 0480 (tabelle, teile, spalten, ohne, zusatz), mit allen teile des vorigen;
-- die Funktion lässt sich auch von Hand schreiben
DO $$ BEGIN EXECUTE haben_seal_builder_sql('haben_doc_pauschalen_2', '{"tabelle": "pauschalen"}'); END $$;
SELECT haben_seal_format('pauschalen', 'haben_doc_pauschalen_2', haben_seal_paths('pauschalen', '{}'));
SELECT haben_migration_check();
```

Der Abgleich braucht jede Spalte, deren Werte in Dokumenten stehen ([bausteine#48](https://github.com/Speicherstadt/bausteine/issues/48)). Solange es Siegel eines Formats gibt, bleiben das Format und seine Dokumentfunktion erhalten.
