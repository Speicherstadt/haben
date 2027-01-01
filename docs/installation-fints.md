---
title: "Kontoabruf über FinTS und Vivid"
description: >-
  Kontoabruf über FinTS und Vivid einrichten: Registrierungsnummer, Konten verbinden, Adresse der Bank und was
  bei Fehlern hilft.
---

# FinTS und Vivid

## Kontoabruf über Vivid

Konten bei Vivid Business holt Haben über die [API von Vivid](https://api.prime.vivid.money/sme-integration/docs/). Ohne API-Schlüssel bindest du Vivid wie jede andere Bank über Enable Banking an.

1. Lege in Vivid Business unter **API › Add API token** einen Schlüssel mit den Rechten `accounts:read` und `transactions:read` an.
2. Öffne in Haben **Einstellungen › Bank › Konten hinzufügen › Bank hinzufügen**, wähle **Vivid Business** und klicke **Weiter**. Füge den Schlüssel ein, wähle bei Bedarf **Umsätze abrufen ab** und klicke **Verbinden**.

Haben prüft den Schlüssel, speichert ihn verschlüsselt, ordnet die Konten in Euro über die IBAN zu und ruft danach einmal täglich ab. Ein Konto ruft Haben nur über einen Weg ab: Kam es bisher über Enable Banking oder FinTS, holt es ab jetzt Vivid. Der Server braucht HTTPS-Zugriff auf `api.prime.vivid.money`.

Was die API nicht hergibt:

- **Nur 90 Tage:** Ältere Umsätze importierst du vor dem Verbinden per Datei.
- **Kein Verwendungszweck:** Bei Überweisungen steht nur „Überweisung“, die [Vorschläge](bank-vorschlaege.md) gehen dort nur nach Betrag. Bei Kartenzahlungen steht der Händler als Gegenseite.
- **Kein Buchungstag:** Haben nimmt den Tag der Zahlung, bei Karten den der Freigabe; er kann vom Kontoauszug abweichen. Vorgemerkte Kartenzahlungen stehen [grau über der Liste](bank-abruf.md#vorgemerkte-umsätze), bis Vivid sie bucht.
- **Kein Kontostand:** Haben übernimmt keinen und prüft keine Salden.

Nach dem Verbinden steht jedes Konto unter **Einstellungen › Bank** mit eigener Zeile. **Jetzt abrufen** holt alle Konten desselben Schlüssels; scheitert eins, stehen Status und Grund nur an seiner Zeile. Hat Vivid eine Störung, versucht Haben es am nächsten Tag wieder. Nennt Vivid ein Konto nicht mehr, hilft **Jetzt abrufen** nicht: Leg es [still](bank-konto-entfernen.md#konto-stilllegen) oder trage unter **⋯ › Zugang ändern** einen Schlüssel ein, der es freigibt.

Ein Schlüssel gilt höchstens 180 Tage. Ist er abgelaufen, in Vivid gelöscht oder fehlt ihm ein Recht, stehen seine Konten auf **Fehlgeschlagen**, und Haben ruft nicht mehr von selbst ab. Trage dann mit **Zugang ändern** einen neuen ein; Haben macht dort weiter, wo es aufgehört hat. Gibt der neue ein Konto nicht frei, behält es den alten; weitere Konten in Euro kommen dazu. **⋯ › Trennen** beendet den Abruf aller Konten des Schlüssels und löscht ihn in Haben; in Vivid gilt er, bis du ihn dort löschst.

## Kontoabruf über FinTS

Optional. Über FinTS (früher HBCI) holt Haben die Umsätze direkt bei der Bank, ohne Enable Banking und ohne Vertrag mit einem Dienst dazwischen. Die meisten Sparkassen, Volks- und Raiffeisenbanken und viele Direktbanken bieten FinTS mit PIN/TAN an, Neobanken meist nicht; dort bleiben Enable Banking oder der Dateiimport.

> [!WARNING]
> **Betreibst du Haben für andere, etwa als Hoster oder IT-Dienstleister, schalte FinTS ab.**
>
> - **Für dich selbst** ist FinTS kein Problem: Du rufst mit deiner eigenen PIN deine eigenen Konten ab, mit Software, über die du selbst verfügst, auch auf einem selbst verwalteten Mietserver. Das ist wie Online-Banking und fällt nicht unter das Aufsichtsrecht ([Merkblatt ZAG der BaFin, B.VII](https://www.bafin.de/SharedDocs/Veroeffentlichungen/DE/Merkblatt/mb_111222_zag.html): ausgenommen ist Software „im Verfügungsbereich des Zahlungsdienstnutzers“).
> - **Für andere** ist es ein Dienst: Deine Kunden geben PIN und TAN auf deinem Server ein, und du rufst damit ihre Konten ab. Genau daran knüpft die BaFin an. Du erbringst dann einen Kontoinformationsdienst und musst bei der BaFin registriert sein ([§ 34 ZAG](https://www.gesetze-im-internet.de/zag_2018/__34.html)); ohne Registrierung ist das strafbar, auch fahrlässig ([§ 63 Abs. 1 Nr. 4, Abs. 3 ZAG](https://www.gesetze-im-internet.de/zag_2018/__63.html)). Auch eine eigene Instanz je Kunde hilft nach unserer Einschätzung nicht, solange du Server und Schlüssel hast.
> - **Auf dem Server des Kunden:** Richtest du Haben nur auf einem Server ein, den dein Kunde selbst betreibt, ruft er seine Konten selbst ab, und FinTS darf an bleiben.
>
> Instanzen, die du mit [`haben-instanzen`](installation-instanzen-werkzeug.md) anlegst, haben FinTS von Anfang an aus. Sonst zum Abschalten `FINTS_PRODUKT_ID` leer lassen und die Nummer im Image ausblenden: in `compose.override.yml` beim Dienst `app` unter `volumes` `- /dev/null:/app/fints-produkt-id:ro`, bei Quadlets in `haben-app.container` `Volume=/dev/null:/app/fints-produkt-id:ro`. Enable Banking mit eigenem Vertrag des Kunden und der Dateiimport bleiben: Dort kommen PIN und TAN nicht auf deinen Server.

### Registrierungsnummer

FinTS-Zugang gibt es nur für Software, die bei der Deutschen Kreditwirtschaft (DK) registriert ist. Das offizielle Image von Docker Hub und GHCR bringt die Registrierungsnummer des Projekts mit, du trägst nichts ein.

Images bis Version 0.17.0 haben die Nummer noch nicht; dort bleibt FinTS bis zum Update aus. **Beantrage dafür keine eigene Registrierung:** Die DK registriert das Produkt, nicht die Installation, und will von Betreibern eines unveränderten Haben keine Anträge ([Klarstellung der DK in #2423](https://github.com/Speicherstadt/haben/issues/2423)).

> [!NOTE]
> Eine neue Nummer gilt nicht sofort bei allen Banken: Die DK gibt Registrierungen gesammelt weiter, und jede Bank übernimmt sie selbst, das dauert Tage bis Wochen ([Hinweis der DK in #654](https://github.com/Speicherstadt/haben/issues/654#issuecomment-6915898298)). Bis dahin lehnt die Bank die Anmeldung ab, etwa mit „FinTS-Produkt ist nicht registriert“ oder „Das Kundenprodukt wird nicht unterstützt.“; Haben weist darauf hin. Dann später noch einmal versuchen.

### Konten verbinden

1. Unter **Einstellungen › Bank** **Konten hinzufügen › Bank hinzufügen › FinTS (PIN/TAN)** wählen.
2. Unter **Bank (optional)** nach Name, Bankleitzahl oder deutscher IBAN suchen. Die Suche bleibt im Browser. Wähle einen Treffer, um Bankleitzahl und [FinTS-Adresse](#die-fints-adresse-der-bank) zu übernehmen, oder trage beides von Hand ein.
3. **Prüfe die vollständige Adresse bei deiner Bank.** Dorthin sendet Haben beim Verbinden den Anmeldenamen und die PIN. Trage beide ein, die Kunden-ID nur, wenn die Bank sie getrennt nennt.
4. Klicke **Verbinden**. Wähle das TAN-Verfahren (etwa pushTAN oder chipTAN) und das TAN-Medium, wenn Haben danach fragt.
5. Verlangt die Bank eine Freigabe, gib die TAN ein und klicke **TAN senden** oder gib in der App der Bank frei und klicke **Freigegeben, weiter**. Eine offene Freigabe wartet zehn Minuten.
6. Für den Abruf kommen Eurokonten mit IBAN infrage, deren Umsätze die Bank bereitstellt. Ist es nur eines, übernimmt Haben es automatisch. Bei mehreren prüfe die Auswahl und entferne etwa den Haken beim privaten Girokonto.

Haben ordnet die Konten über die IBAN zu, legt fehlende an, holt die ersten Umsätze und ruft danach einmal täglich ab. Ein Konto ruft Haben nur über einen Weg ab: Kam es bisher über Enable Banking oder Vivid, holt es ab jetzt FinTS.

Unter **Einstellungen › Bank** stehen an jedem Konto:

- **Jetzt abrufen**;
- unter **⋯** **Zugang ändern**: neue PIN, andere Konten; ein abgewähltes behält seine Umsätze. **Umsätze abrufen ab** zeigt den Tag, den du gewählt hast, sonst den Jahresbeginn. Ein neuer Tag gilt nur für Konten, die Haben noch nicht abruft;
- unter **⋯** **Trennen**: löscht PIN und Bankdaten, die Umsätze bleiben.

Haben nimmt CAMT, wenn die Bank es für das Konto anbietet, sonst MT940. Manche Banken schicken CAMT immer oder bei einzelnen Abrufen ohne gebuchten Saldo, etwa Vivid Business. Die Umsätze übernimmt Haben trotzdem; das Konto zeigt dann den [letzten Kontostand, den die Bank genannt hat](bank-konten.md), plus die Umsätze danach. Nannte sie noch nie einen, trag den [Anfangsbestand](bank-von-hand.md#anfangsbestand) ein.

??? info "Jahr bei MT940"

    MT940 nennt beim Buchungstag kein Jahr; Haben nimmt es aus Anfangs- und Endsaldo des Auszugs. Passt der Tag in kein oder in mehr als ein Jahr dazwischen, nimmt es das Jahr, in dem der Buchungstag der Wertstellung am nächsten liegt: Eine Erstattung, deren Wertstellung über ein halbes Jahr zurückliegt, landet dann im Vorjahr.

??? info "Buchungstag bei CAMT"

    Nennt die Bank zu einem Umsatz keinen Buchungstag, nimmt Haben die Wertstellung. Reicht sie später einen anderen Tag nach, kommt der Umsatz noch einmal: [als Dublette markieren](bank-dubletten.md#dubletten). Fehlen beide Tage, überspringt Haben den Umsatz und vermerkt das im [Abrufprotokoll](bank-konten.md#verbindungen).

Was an die Bank geht: Produktnummer und Version von Haben, Anmeldename und PIN und danach Abrufe von Umsätzen der Konten, über TLS direkt zur Bank.

Die PIN speichert Haben verschlüsselt in der Datenbank wie das SMTP-Passwort, damit der tägliche Abruf ohne dich läuft; im Audit-Log steht sie nicht. Eine TAN speichert Haben nie. Zahlungen auslösen kann Haben über FinTS nicht.

### Wenn etwas schiefgeht

| Status am Konto | Was du tust |
| --- | --- |
| **Freigabe nötig** | Banken verlangen auch zum Lesen regelmäßig eine TAN, spätestens nach 180 Tagen ([Art. 10 der Delegierten Verordnung (EU) 2018/389](https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:02018R0389-20230725)). **Jetzt abrufen** klicken und freigeben. Push-Anfragen, die der tägliche Abruf oder ein [KI-Assistent](ki-assistenten-aufgaben.md#bankabgleich-im-gespräch) auslöst, musst du nicht freigeben. |
| **Fehlgeschlagen** mit **Zugang ändern** | Die Bank hat den Abruf abgelehnt oder nennt eines der Konten nicht mehr. Der Grund steht an allen Konten der Verbindung. Haben versucht es nicht wieder, denn nach wenigen falschen PINs sperrt die Bank den Zugang. Unter **Zugang ändern** die neue PIN eintragen oder die Konten neu wählen. Lehnt die Bank den Zeitraum ab, dort einen späteren Tag unter **Umsätze abrufen ab** wählen. |
| **Fehlgeschlagen** mit **Jetzt abrufen** | Nichts: Haben versucht es am nächsten Tag wieder, etwa wenn die Bank nicht erreichbar war. Bleibt ein Fehler beim Lesen der Umsätze, die Umsätze dieses Kontos ab dem Tag nach dem letzten vorhandenen als Datei aus dem Online-Banking importieren; der Abruf macht danach weiter. |

### Die FinTS-Adresse der Bank

Die Adresse beginnt mit `https://`. Du findest sie bei deiner Bank unter HBCI oder FinTS mit PIN/TAN. Übernimm auch den Pfad hinter dem Domainnamen. Änderst du die Bankleitzahl eines Treffers, leert Haben die vorgeschlagene Adresse. Änderst du die Bankleitzahl oder Adresse, gib die Zugangsdaten erneut ein.

Die Suche enthält eine Auswahl von Banken. Bei einer deutschen IBAN sucht sie nach den Stellen 5 bis 12. Bei der Bankleitzahl `50050201` kannst du zwischen der Frankfurter Sparkasse und [1822direkt](https://www.1822direkt.de/fileadmin/Home/Dokumente/PDF/Service/Einrichtung_PIN_TAN_in_HBCI.pdf) wählen. Für 1822direkt trägt Haben die FinTS-Bankleitzahl `50050222` ein.

Fehlt eine Bank oder hat sich ihre Adresse geändert? [Melde die Bank mit einer öffentlichen Quelle für Bankleitzahl und Adresse](mitwirken.md#issues-schreiben), ohne IBAN oder Zugangsdaten. Geprüfte Änderungen kommen mit einem Update. Gespeicherte Verbindungen behalten ihre Adresse, bis du sie unter **Zugang ändern** selbst anpasst.

Manche Banken laufen über den Zugang einer anderen. **FYRST** nutzt den der Postbank ([Angaben](https://github.com/Speicherstadt/haben/issues/2502#issuecomment-7413285527) und [BestSign](https://github.com/Speicherstadt/haben/issues/2502#issuecomment-7414061524) aus #2502):

- Bankleitzahl `10010010`, auch wenn deine IBAN eine andere enthält;
- FinTS-Adresse `https://hbci.postbank.de/banking/hbci.do`;
- als Anmeldename die PostbankID, als PIN ihr Passwort, Kunden-ID leer;
- als TAN-Verfahren BestSign oder BestSign Push, danach als TAN-Medium das BestSign-Gerät. So klappt der Abruf der Umsätze.

<a id="produkt-registrieren"></a>

### Eigene Nummer

Eine eigene Registrierung braucht nur, wer Haben selbst baut oder ändert: Ein eigener Build ist ein eigenes Produkt und hat keine Nummer, FinTS bleibt dort aus.

1. Das Formular der [Produktregistrierung](https://www.fints.org/de/hersteller/produktregistrierung) ausfüllen und an die DK schicken, Produktkategorie **Web-Server**, als Produktname „Haben (eigener Build)“. Die Registrierung ist derzeit kostenlos ([FAQ der DK](https://www.fints.org/de/hersteller/faq-produktregistrierung)); die DK nennt 10 bis 15 Werktage.
2. Die Registrierungsnummer aus der Antwort als `FINTS_PRODUKT_ID` eintragen und Haben neu starten:

    ```sh
    # Compose
    echo 'FINTS_PRODUKT_ID=<Registrierungsnummer>' >> .env
    docker compose up -d

    # Quadlets: in haben.env FINTS_PRODUKT_ID=<Registrierungsnummer>
    systemctl --user restart haben-app
    ```

    Mit dem [Werkzeug für mehrere Instanzen](installation-instanzen-werkzeug.md) setzt `neu --fints-produkt-id <Registrierungsnummer>` sie gleich beim Anlegen.

`FINTS_PRODUKT_ID` geht der Nummer im Image vor; sollte die Nummer des Projekts einmal gesperrt sein, hilft eine eigene sofort weiter. Ob sie gilt, sagt erst die Bank. Die DK will sie nur im registrierten Produkt sehen ([Antwort der DK in #654](https://github.com/Speicherstadt/haben/issues/654#issuecomment-6820986969)): Trag sie in `.env` bzw. `haben.env` ein, nicht in ein öffentliches Repository.
