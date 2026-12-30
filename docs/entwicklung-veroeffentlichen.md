---
title: "Entwicklung: eine Version veröffentlichen"
description: >-
  Releases von Haben veröffentlichen: Ablauf, Erweiterung in den Stores, Release Candidates und ein Fix für
  die fertige Version.
# Für Entwickler: nicht in der Suche der Website (entwicklung-befehle.md, „Navigation und Suche“)
search:
  exclude: true
---

# Veröffentlichen

Warum alles auf `main` bleibt und wann es welche Version gibt, steht unter [Releases](releases.md).

Ein Tag `vX.Y.Z` veröffentlicht eine Version über `.github/workflows/release.yml`:

1. Der Tag muss zu `version` in der `package.json` im Wurzelverzeichnis passen.
2. Die reguläre CI (`ci.yml`) mit allen Jobs und die Vollprüfung (`ci-voll.yml`) laufen, auch wenn `main` schon grün ist: Dort lässt die CI aus, was eine Änderung nicht betrifft.
3. Das Image geht für `linux/amd64` und `linux/arm64` als `:x.y.z`, `:x.y` und `:latest` nach Docker Hub (`tristanteu/haben`) und GHCR (`ghcr.io/speicherstadt/haben`).
4. Danach entsteht das GitHub-Release mit erzeugten Notizen und der Erweiterung „Haben für Mein ELSTER“ als ZIP für Chrome und für Firefox ([Erweiterung in den Stores](#erweiterung-in-den-stores)). Der Job `sollbestand` hängt den Sollbestand der Sperren als `haben-sollbestand-X.Y.Z.json` an und schreibt seine Prüfsumme in die Notizen ([Manipulationserkennung](buchhaltung-siegel.md)).

    Derselbe Job hängt die OpenAPI-Beschreibung als `haben-openapi-X.Y.Z.json` an ([REST-API](api.md)). Über die Notizen kommen von Hand die [Hinweise für das Release](mitwirken.md#branches-titel-und-commits) aus den Pull Requests. Eine fertige Version schließt die umgesetzten Issues (siehe [Branches, Titel und Commits](mitwirken.md#branches-titel-und-commits)).

Vor dem Tag erzeugt `bun scripts/plz-orte/erzeugen.ts` (mit Netz) die Orte zur PLZ für das Kontaktformular neu aus GeoNames ([Kontakte](kontakte-felder.md#ort-zur-plz)) und schreibt Datenstand und SHA-256 der Quelle nach `scripts/plz-orte/quelle.json`; die geänderten Dateien kommen per Pull Request auf `main`. Entfallene PLZ nennt das Skript; sie sieht der Maintainer vor dem Merge an.

Den Tag legt Actions › *Bump version* (`bump.yml`) mit patch, minor oder major an: Er committet `Release vX.Y.Z` auf `main` (für einen Fix auf `release/X.Y`, siehe unten) und taggt, mit dem Deploy Key aus `BUMP_DEPLOY_KEY`, der auf der Bypass-Liste des Rulesets steht ([firsttris/workflows](https://github.com/firsttris/workflows#bump-version)).

Wer selbst auf der Bypass-Liste steht, kann lokal `bun run release:patch` (oder `:minor`, `:major`) nehmen. Von Hand gestartet (Actions › Release › Run workflow) veröffentlicht der Workflow nur `:edge`, ohne Release.

Secrets im Environment `release` (*Settings › Environments*), nicht unter den Secrets des Repositorys: Die bekäme jeder Workflow, auch einer, den jemand mit Schreibrecht auf einem eigenen Branch pusht. Das Environment gibt sie nur an den Branch `main` und die Tags `v*`.

Tags `v*` dürfen laut Ruleset nur der Maintainer und der Deploy Key anlegen, verschieben und löschen, sonst käme jeder mit einem eigenen Tag an die Secrets. Die Jobs aus firsttris/workflows laufen im Environment; die Workflows hier übergeben die Secrets trotzdem mit Namen, sonst sind sie dort leer ([firsttris/workflows](https://github.com/firsttris/workflows#secrets-in-the-environment-release)).

- `DOCKER_PAT`: Docker-Hub-Token mit Schreibrecht für `tristanteu/haben`. Für GHCR reicht `GITHUB_TOKEN`, das Paket muss nach dem ersten Push einmal auf öffentlich gestellt werden.
- `BUMP_DEPLOY_KEY`: privater Schlüssel des Deploy Keys mit Schreibrecht, für *Bump version* und *Update screenshots*.

Unter den Secrets des Repositorys:

- `FINTS_PRODUKT_ID`: die Registrierungsnummer des Projekts für FinTS, die `release.yml` als Build-Secret ins Image gibt (`:edge` und `:next` eingeschlossen). Eine neue Nummer kommt erst mit dem nächsten Commit ins Image, nicht mit einem zweiten Lauf desselben.

    Fehlt das Secret in `Speicherstadt/haben` oder kann es keine Nummer sein, bricht der Job `fints-nummer` das Release ab, bevor das Image der App gebaut wird; ein Fork baut ohne Nummer. Geheim ist sie nicht: Jede Instanz schickt sie an die Bank, und sie steht im Image.

## Erweiterung in den Stores

Eine fertige Version, die `apps/elster-helfer` (ohne `store/`) oder `scripts/elster-helfer/paket.ts` seit der vorigen fertigen Version geändert hat, lädt die Erweiterung nach dem GitHub-Release mit [`browser-extension-stores.yml`](https://github.com/firsttris/workflows#browser-extension-stores) hoch: in den **Chrome Web Store** als Entwurf, den man im Dashboard zur Prüfung einreicht, zu **Mozilla Add-ons** mit dem Quellarchiv des Tags und zu **Microsoft Edge Add-ons** mit dem Paket für Chrome. Die Stores prüfen jede Version, deshalb nur dann.

Die Variable `EXTENSION_STORES` des Repositorys nennt die Stores, etwa `chrome firefox edge`; ohne sie geht nichts hin. Ein Store kommt dazu, sobald sein Eintrag besteht: Die erste Version reicht der Maintainer im Dashboard ein, mit Texten und Bildern aus [`apps/elster-helfer/store/`](https://github.com/Speicherstadt/haben/tree/main/apps/elster-helfer/store); daher stammen die IDs für die Secrets.

| Store | Secrets | Woher |
| --- | --- | --- |
| Chrome Web Store | `CHROME_EXTENSION_ID`, `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, `CHROME_REFRESH_TOKEN` | [chrome-webstore-upload-keys](https://github.com/fregante/chrome-webstore-upload-keys); die ID der Erweiterung im Dashboard nach dem ersten Upload |
| Mozilla Add-ons | `AMO_JWT_ISSUER`, `AMO_JWT_SECRET` | [API-Schlüssel](https://addons.mozilla.org/developers/addon/api/key/) |
| Microsoft Edge Add-ons | `EDGE_PRODUCT_ID`, `EDGE_CLIENT_ID`, `EDGE_API_KEY` | [Publish API](https://partner.microsoft.com/dashboard/microsoftedge/publishapi) |

Die Secrets liegen unter denen des Repositorys, nicht im Environment `release`: `browser-extension-stores.yml` läuft in keinem Environment. Jeder mit Schreibrecht käme über einen eigenen Workflow an sie heran, und die Schlüssel gelten für das ganze Konto beim jeweiligen Store, nicht nur für diese Erweiterung.

Eine vorhandene Version erneut hochladen, etwa nach einer Ablehnung: Actions › *Erweiterung in die Stores* auf dem Tag starten und die Stores anhaken, oder `gh workflow run erweiterung-stores.yml --ref v<Version> -f firefox=true`.

## Release Candidates

Größere Änderungen, etwa Migrationen oder Änderungen an Festschreibung, Audit-Log, Siegeln oder ELSTER, gehen vorher als Release Candidate raus. Alles bleibt auf `main`, die RCs sind nur Tags:

1. *Bump version* → `preminor` (oder `prepatch`, `premajor`): aus `0.1.9` wird `v0.2.0-rc.1`. Das Image heißt `:0.2.0-rc.1` und `:next`; `:latest` bleibt auf `0.1.9`, das GitHub-Release ist ein Pre-release.
2. Fehler gefunden: fixen, dann *Bump version* → `prerelease` → `v0.2.0-rc.2`.
3. Läuft stabil: *Bump version* → `patch` → `v0.2.0`, jetzt auch `:latest`.

Zwischen RC und fertiger Version nur Fixes mergen, sonst geht Ungetestetes mit raus. RCs nur mit Backup testen: Eine Migration aus einem RC ist danach schon auf den Testinstanzen angewendet und wird nicht mehr geändert. Ausgelöst wird ein Release nur auf Freigabe des Maintainers; die Schritte stehen im Skill [`release`](https://github.com/Speicherstadt/haben/blob/main/.agents/skills/release/SKILL.md).

## Fix für die fertige Version

Sind seit der fertigen Version schon neue Funktionen auf `main`, kommt ein Fix über einen kurzen Branch:

1. Fix per Pull Request auf `main` mergen.
2. `git branch release/0.17 v0.17.0` am letzten Tag von 0.17 (nach einem Patch von `main` also `v0.17.1`) und pushen, falls es ihn noch nicht gibt.
3. Den Fix mit `git cherry-pick -x <commit>` übernehmen, als Pull Request gegen `release/0.17`.
4. *Bump version* → `patch` mit „Use workflow from“ `release/0.17`: taggt die nächste Patch-Version auf dem Branch, `release.yml` veröffentlicht wie sonst.

Auf `release/*` keine Migration und nur Fixes für die neueste fertige Version: Jeder Tag ohne `-` (kein Release Candidate) setzt `:latest`, ein `v0.17.1` nach `v0.18.0` stellte es zurück.

Vor dem ersten Fix über `release/*` legt der Maintainer dafür ein Ruleset an wie für `main` (Pull Request, Status-Checks), dazu „Restrict creations“ und „Restrict deletions“, mit dem Deploy Key aus `BUMP_DEPLOY_KEY` auf der Bypass-Liste. Erst dann kommt `release/*` ins Environment `release`, sonst bekäme jeder Branch dieses Namens die Secrets und damit jeder, der einen anlegen darf.
