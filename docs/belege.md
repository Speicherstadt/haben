---
title: "Belege und Eingangsrechnungen erfassen, E-Rechnungen auslesen"
description: >-
  Eingangsrechnungen und Quittungen ablegen: E-Rechnungen (ZUGFeRD, XRechnung) liest Haben direkt
  aus, PDFs und Fotos per KI. Prüfen, kategorisieren, buchen.
---

# Belege und Eingangsrechnungen

Unter **Belege** legst du Eingangsrechnungen und Quittungen ab. E-Rechnungen liest Haben direkt aus, andere PDFs und Fotos auf Wunsch mit Claude. Du prüfst die Felder, wählst eine Kategorie und buchst den Beleg; danach ist er festgeschrieben. Das Suchfeld über der Liste filtert nach Lieferant, Rechnungsnummer, Dateiname und Bruttobetrag, ab drei Zeichen auch nach [Notiz, Beschreibung der Positionen und Text im PDF](suche.md#was-sie-findet); die [Schnellsuche](suche.md) sucht über alle Bereiche.

<img src="screenshot-belege.png" alt="Belegdetail mit PDF-Vorschau links und rechts den ausgelesenen Belegdaten und Positionen mit Kategorie, Betrag und Satz" width="900">

Der Beleg steht links neben dem Formular, wenn die Fläche neben der Seitenleiste breit genug ist, mit eingeklappter Seitenleiste (`Strg+B`, am Mac `⌘+B`) schon im 1024 px breiten Fenster. **Vergrößern** über dem Beleg zeigt ihn breit über dem Formular, **Neuer Tab** öffnet ein PDF mit allen Seiten im Browser, **Ausblenden** gibt dem Formular die ganze Breite. Ausgeblendet oder zu schmal öffnet **Vorschau** im Seitenkopf den Beleg, am Handy **Beleg** in der Leiste unten, bei einem PDF gleich im eigenen Tab; Haben merkt sich die Wahl in diesem Browser.

## So gehst du vor

1. Beleg hochladen (siehe unten).
2. Den Beleg in der Liste öffnen. Ist er aus einer E-Rechnung oder von der KI vorbefüllt, steht neben **Belegdaten**, woher und wann, etwa „mit KI ausgelesen am 05.11.“.
3. Unter **Belegdaten** **Lieferant**, **Rechnungsnummer**, **Belegdatum**, **Leistung** (von und bis, leer gilt das Belegdatum), **Fällig am**, [**Bezahlung**](belege-bezahlen.md#bezahlung) (Geschäftskonto, privat oder bar aus der Kasse) und **Umsatzsteuer** prüfen oder eintragen. Liegt die Leistung nach dem Belegdatum, parkt Haben die Vorsteuer eines über die Bank bezahlten Belegs auf dem Zwischenkonto ([Vorsteuer (Kz 66)](umsatzsteuer.md#vorsteuer-kz-66)). Seltenes liegt unter **Weitere Angaben**, zugeklappt: **USt-IdNr. des Lieferanten**, bei § 13b mit EU-Leistung über mehrere Monate **Teilleistungen je Monat**, **Währung** (bei Fremdwährung mit Kurs), der [abziehbare Anteil der Vorsteuer](#anteiliger-vorsteuerabzug) und **Notiz**. Was dort gesetzt ist, steht in der Überschrift („Weitere Angaben: EUR“). Der Bereich klappt von selbst auf, wenn die Währung nicht Euro ist, wenn du den innergemeinschaftlichen Erwerb ohne passende USt-IdNr. aus der EU wählst, wenn ein Fehler beim Speichern oder Buchen oder ein Hinweis „Vor dem Buchen“ ein Feld darin betrifft, und wenn ein Anteil unter 100 % gilt (ohne Vorsteuerabzug laut Firmendaten oder am Beleg eingetragen).
4. Unter **Positionen** je Zeile **Kategorie**, Betrag und **Satz** prüfen oder eintragen, dazu wahlweise eine **Beschreibung** (siehe [Beträge](#beträge)). Die **Kategorie** suchst du beim Tippen nach ihrer Nummer, ihrem Namen oder ihrer Gruppe, auch ohne Umlaute („burobedarf“ findet Bürobedarf); ein Klick ins Feld zeigt alle. Pfeiltasten bewegen sich durch die Treffer, Enter oder Tab übernehmen den markierten, Escape schließt die Liste. Ohne Treffer oder nach Escape bleibt beim Verlassen des Feldes die bisherige Kategorie; ein geleertes Feld nimmt sie beim Verlassen oder mit Enter weg, und Buchen verlangt dann wieder eine. Jeder Treffer nennt seine Gruppe, siehe [Kategorien](#kategorien). Gehören Teile der Rechnung in verschiedene Kategorien, bekommt jeder Teil seine Position (siehe [Mehrere Kategorien auf einem Beleg](#mehrere-kategorien-auf-einem-beleg)).
5. **Buchen**, dann im Dialog **Buchen und weiter** oder **Buchen** (siehe [Belege nacheinander prüfen](#belege-nacheinander-prüfen)). Ungespeicherte Änderungen werden dabei vorher gespeichert. Danach steht am Beleg „Gebucht …“ und dahinter „Im Journal:“ mit einem Link „Buchung vom …“ je Buchung ins [Journal](buchhaltung.md#die-seite-buchungen), auch für die [Vorsteuerfreigabe](umsatzsteuer.md#vorsteuer-kz-66) und die [Zahlung zum Beleg](buchhaltung-buchungssaetze.md#zahlung-zum-beleg).

**Speichern** und **Buchen** stehen im Seitenkopf, am Handy in der Leiste unten. Mit **Speichern** sicherst du Zwischenstände, ohne zu buchen. Bis der gespeicherte Beleg geladen ist, sind die Felder kurz gesperrt, damit keine Eingabe verloren geht. Fehlt vor dem Buchen etwas, springt Haben zum ersten Feld, das es braucht. Hinter **Buchen** öffnet das Menü **⋯** (am Handy links in der Leiste) **Zur Anlage**, **Original herunterladen**, **Beleg duplizieren**, **Mit KI neu auslesen** (nur mit eingerichteter KI-Auslesung) und **Löschen**.

Der **Lieferant** ist ein Feld für Name und Kontakt: Ist er schon in den Kontakten (Rolle **Lieferant**), wählst du ihn aus der Liste. Das leere Feld zeigt alle Lieferanten von A bis Z, ab neun Lieferanten darüber **Zuletzt verwendet**; beim Tippen sucht sie nach Name, Lieferantennummer, Ort und USt-IdNr., Pfeiltasten und Enter wählen einen Treffer, Escape schließt die Liste. Der Stift im Feld öffnet den gewählten Kontakt zum Bearbeiten. Haben übernimmt Name und USt-IdNr.; unter dem Feld steht dann „Aus den Kontakten gewählt.“ Änderst du den Namen danach von Hand, fällt die Verknüpfung weg. Ein neuer Lieferant lässt sich eintippen, auch ohne Kontakt, oder du legst ihn gleich als Kontakt an, unten in der Liste („… als neuen Lieferanten anlegen“, mit dem getippten Namen): Der Dialog übernimmt Name und USt-IdNr. vom Beleg und hakt die Rolle **Lieferant** an; nach dem Speichern ist er als Lieferant gewählt. Abbrechen oder ein Fehler im Dialog lassen alle Eingaben am Beleg stehen. Gibt es die USt-IdNr. schon bei einem Kontakt, gleich welcher Rolle, steht nach dem Tippen ein Hinweis im Dialog: Ist der vorhandene Kontakt ein Lieferant, kannst du ihn wählen, statt einen zweiten anzulegen; ist er nur ein Kunde, bleibt der Hinweis mit einem Link auf den Kontakt, damit du dort die Rolle ergänzt; ist er archiviert, verweist der Hinweis darauf, ihn unter **Kontakte** wiederherzustellen. Gibt es mehrere, nennt der Hinweis den Lieferanten, den du wählen kannst. Zusammengeführt wird nichts. Bei einer E-Rechnung füllt der Dialog außerdem Anschrift und E-Mail des Verkäufers vor. Eine IBAN vom Beleg, aus der E-Rechnung (BT-84) oder der KI-Auslesung, steht nur als **Vorschlag** unter dem Feld IBAN (bei einer Gutschrift nicht: dort ist BT-84 das Konto des Käufers): mit Herkunft, bei der KI mit dem Textausschnitt, in dem sie steht, und ob die Prüfziffer stimmt. Ins Feld kommt sie erst mit **IBAN übernehmen**; prüfe sie vorher beim Lieferanten. Einen bestehenden Kontakt ändert der Beleg nie. Gebuchte Belege mit Lieferant aus den Kontakten stehen auch auf dessen Kontaktseite unter **Ausgaben und Belege**, mit Summen je Jahr ([Rechnungen und Belege am Kontakt](kontakte.md#rechnungen-und-belege-am-kontakt)).

## Hochladen

| Weg | Wie |
| --- | --- |
| Ziehen und Ablegen | Dateien auf die Fläche „Belege hierher ziehen“ ziehen. |
| Dateiauswahl | **Dateien auswählen**, auch mehrere auf einmal (bis 50 je Vorgang). |
| Kamera | Auf dem Handy **Foto aufnehmen**; öffnet direkt die Rückkamera. |
| Teilen-Menü | In der als App installierten Version (PWA) taucht Haben im Teilen-Menü des Telefons auf. Geteilte Dateien gehen an `/api/belege/teilen` (bis 20 je Vorgang). Bei genau einer Datei öffnet Haben danach gleich den Beleg, sonst die Liste. |
| E-Mail | Anhänge aus einem eigenen Postfach, siehe [Belege per E-Mail](#belege-per-e-mail). |
| REST-API | Eigene Werkzeuge, Dokumentenarchive und Skripte schicken Belege mit einem API-Token, siehe [Belege aus der REST-API](#belege-aus-der-rest-api). |

Erlaubt sind PDF, JPEG, PNG, WebP, HEIC und E-Rechnungs-XML bis 20 MB je Datei. Nach dem Hochladen meldet Haben je Datei „abgelegt“, „liegt schon in Haben, nicht doppelt abgelegt“ oder den Grund der Ablehnung.

### Was im Hintergrund passiert

1. **Dateityp erkennen.** Haben erkennt den Typ am Inhalt der Datei (den ersten Bytes), nicht an Dateiendung oder Browserangabe. XML wird auch mit vorangestelltem UTF-8-BOM erkannt.
2. **Ablegen unter dem SHA-256.** Die Datei wird unter ihrem SHA-256-Hash im Verzeichnis `DOCUMENTS_DIR` gespeichert (`<dir>/ab/abcdef…`), atomar über eine temporäre Datei. Beim Lesen prüft Haben den Hash erneut und meldet eine beschädigte Datei. Einmal am Tag prüft Haben außerdem alle Dateien, siehe [Dateien im Speicher](buchhaltung.md#manipulationserkennung-hash-kette-und-siegel).
3. **Keine Dubletten.** Gibt es schon einen Beleg mit demselben Hash, entsteht kein zweiter; du landest beim vorhandenen.
4. **E-Rechnung lesen.** Bei PDF und XML versucht Haben zuerst, eine E-Rechnung zu lesen (siehe unten).
5. **KI-Auslesung.** Ist es keine E-Rechnung und ist die KI-Auslesung eingerichtet (Claude oder ein eigenes Modell), kommen PDF, JPEG, PNG und WebP in die [Warteschlange](#warteschlange-und-grenzen) und werden im Hintergrund ausgelesen. Der Beleg zeigt „Wartet auf Auslesung“, dann „Wird ausgelesen“; Liste und Detailseite aktualisieren sich selbst.
6. **Eigene Rechnung erkennen.** Bei jedem Weg prüft Haben, ob du gerade eine eigene Ausgangsrechnung hochgeladen hast, und schlägt dann keine Ausgabe vor (siehe [Eigene Ausgangsrechnung erkennen](#eigene-ausgangsrechnung-erkennen)).

Ohne E-Rechnung und ohne KI füllst du die Felder von Hand aus.

## Belege per E-Mail

Unter **Einstellungen › E-Mail › Belege per E-Mail** trägst du ein Postfach ein, aus dem Haben sie selbst abholt:

- **Zugang:** IMAP-Server, Port, Verschlüsselung, Benutzername, Passwort und Ordner für Eingangsrechnungen. Für Gmail, GMX, web.de, Posteo und mailbox.org sind Server und Port vorbelegt; Gmail, GMX und web.de brauchen ein App-Passwort bzw. freigeschaltetes IMAP. Das Passwort liegt verschlüsselt in der Datenbank. Die Verbindung ist immer verschlüsselt: „TLS“ (meist Port 993) von Anfang an, „STARTTLS“ (meist Port 143) mit Pflicht zur Verschlüsselung; bietet der Server kein STARTTLS an, bricht der Abruf mit einer Meldung ab, statt das Passwort unverschlüsselt zu senden.
- **Freigegebene Absender:** optional.
    - **Einträge:** je eine Adresse (`rechnung@lieferant.example`) oder eine Domain (`lieferant.example`), durch Komma oder Zeilenumbruch getrennt. Groß- und Kleinschreibung zählt nicht, Unterdomains sind nicht mitgemeint. Ist die Liste leer, holt Haben Mails aller Absender.
    - **Andere Absender:** ihre Mails bleiben **ungelesen im Postfach**. Haben legt nichts ab, liest nur die Absenderadresse (Kopfzeile „From“) und zählt die Mails: Die Zahl steht in den Einstellungen bei „Zuletzt abgerufen“ und in der Meldung von **Jetzt abrufen**. Absender und Betreff speichert Haben nicht, auch nicht im Abrufprotokoll. Die Mails zählen nicht zu den 50 je Lauf und Ordner. Damit lässt sich auch ein Hauptpostfach anbinden. Gibst du einen Absender nachträglich frei, holt der nächste Abruf seine ungelesenen Mails nach.
    - **Weiterleitungen:** Es zählt der Absender, der im Postfach ankommt; je nach Anbieter ist das die weiterleitende oder die ursprüngliche Adresse, im Zweifel trägst du beide ein.
    - **Grenze:** Haben vergleicht nur die Absenderadresse der Mail und prüft nicht, ob sie echt ist (SPF, DKIM). Die Freigabe hält Fremdes fern, schützt aber nicht vor gefälschten Absendern.
- **Ordner für Ausgangsrechnungen:** optional, für Rechnungen, die ein Fremdsystem (etwa ein Shop) im Bcc an das Postfach schickt oder die du dorthin weiterleitest. Leer: aus.
    - **Abruf:** Haben holt daraus die PDFs ungelesener Mails, mit derselben Absenderfreigabe und derselben Einstellung für „Nach dem Abruf“ wie beim Eingang. Diese Anhänge werden nie zu Eingangsbelegen; andere Dateien als PDF überspringt der Abruf.
    - **Übernehmen:** Die PDFs erscheinen auf der Seite Rechnungen unter **Zu übernehmen**. **Übernehmen** öffnet dasselbe Formular wie [Ausgangsrechnung hochladen](rechnungen.md#rechnungen-aus-einem-fremdsystem), bei einem Storno als E-Rechnung das zum Storno. Gebucht wird erst nach deiner Bestätigung.
    - **Verwerfen:** Die Datei wird nicht übernommen und nicht wieder angeboten.
    - **Ordner und Adressen:** Der Ordner muss ein anderer sein als der für Eingangsrechnungen. Zwei getrennte Adressen richtest du im Postfach mit Alias oder Filterregel ein, die in den jeweiligen Ordner sortiert.
- **Was abgeholt wird:** jede ungelesene Mail in den eingetragenen Ordnern (von freigegebenen Absendern). Anhänge aus dem Eingangsordner gehen wie beim Hochladen zu den Belegen. E-Rechnungen werden gelesen, sonst greift die KI-Auslesung, und Dubletten erkennt Haben am Inhalt.
- **Was übersprungen wird:** eingebettete Bilder wie Logos und Signaturen sowie Dateien, die kein Beleg sein können (Word, ZIP …), und Mails über 60 MB (deren Anhänge lädst du einzeln hoch). Der Grund steht im Abrufprotokoll.
- **Danach** geschieht mit der Mail im Postfach, was unter **Nach dem Abruf** eingestellt ist. Am Beleg aus dem Eingangsordner steht als Notiz, von wem und mit welchem Betreff er kam.
    - **Als gelesen markieren** (Standard): die Mail bleibt im Postfach.
    - **In einen Ordner verschieben:** in einen Zielordner im selben Postfach, den es schon geben muss und der ein anderer ist als Eingangs- und Ausgangsordner. So bleibt der Eingang leer, und die Mails liegen weiter im Postfach.
    - **Löschen:** Die Mail wird im Postfach gelöscht, wenn jeder ihrer Anhänge in Haben vorliegt, als Beleg oder als PDF aus dem Ausgangsordner. Haben behält die Anhänge sowie Absender und Betreff (beim Beleg in der Notiz); Mailtext und Original sind danach weg. Bei manchen Anbietern landet sie zuerst im Papierkorb. So läuft das Konto nicht voll. Beim Umstellen auf „Löschen“ fragt Haben vor dem Speichern nach. Verwirfst du ein PDF unter **Zu übernehmen**, nachdem seine Mail gelöscht ist, zeigt die Oberfläche die Datei nicht mehr an.
    - **Voraussetzung am Server:** „Löschen“ braucht gezieltes Löschen (UIDPLUS), „In einen Ordner verschieben“ MOVE oder UIDPLUS. Fehlt das, bricht der Abruf vor der ersten Mail mit einer Meldung ab, damit keine Mails anderer Programme mitgelöscht werden; dann bleibt nur „Als gelesen markieren“.
    - **Was bleibt:** Verschoben oder gelöscht wird erst, wenn die Anhänge abgelegt und die Mail protokolliert ist. Mails nicht freigegebener Absender bleiben ungelesen in ihrem Ordner. Mails, deren Verarbeitung scheitert, bleiben dort als gelesen markiert, ebenso, wenn du „Löschen“ gewählt hast, Mails über 60 MB, Mails mit einem übersprungenen Anhang und Mails ohne Anhang; so kannst du die Anhänge von Hand holen oder den Mailtext lesen. Eine Mail, die nur Transportmittel für die Rechnung ist, muss nicht aufbewahrt werden. Stehen im Mailtext ergänzende Angaben (etwa abweichende Zahlungskonditionen), gehört die Mail aufbewahrt ([BMF-Schreiben vom 28.11.2019](https://www.lfst.bayern.de/fileadmin/RESSOURCEN/INFORMATIONEN/Steuerinfos/Weitere_Themen/Aussenpruefung/2019-11-28-GoBD-1.pdf), Rz. 121). Deshalb löscht Haben Mails ohne Anhang nie; bei Mails mit Anhang ist der Text mit „Löschen“ auch dann weg, wähle für solche Mails besser „In einen Ordner verschieben“. Lässt sich eine Mail nicht verschieben oder löschen (etwa weil der Zielordner fehlt), bleibt sie als gelesen markiert in ihrem Ordner, der Abruf läuft weiter, und der Fehler steht in den Einstellungen unter „Letzter Abruf“.
- **Wann:** stündlich, solange „Stündlich abrufen“ an ist, oder sofort mit **Jetzt abrufen**. Je Lauf höchstens 50 Mails je Ordner.

Am besten richtest du eine eigene Adresse oder einen Ordner mit Filterregel ein, etwa `belege@…` oder „Rechnungen“, und leitest Rechnungen dorthin weiter. Im Hauptpostfach würde Haben ohne Absenderfreigabe jede ungelesene Mail anfassen.

Jede abgeholte Mail steht mit ihrer Message-ID im Abrufprotokoll (nur anhängen). Markierst du sie wieder als ungelesen, legt Haben sie kein zweites Mal ab; steht „Nach dem Abruf“ auf „Löschen“ oder „In einen Ordner verschieben“, räumt der nächste Abruf sie weg (gelöscht nur, wenn ihre Anhänge abgelegt sind und nichts übersprungen wurde). Ausnahme: Scheitert die Verarbeitung einer Mail, steht der Fehler im Abrufprotokoll und die Mail ist trotzdem als gelesen markiert, damit sie spätere Mails nicht aufhält; setzt du sie wieder auf ungelesen, holt Haben sie nach, mit einem zweiten Eintrag „(nachgeholt)“ neben dem des Fehlschlags. Scheitert auch dieser Versuch, folgen „(nachgeholt 2)“, „(nachgeholt 3)“ und so weiter. Schlägt der Abruf fehl, etwa wegen eines falschen Passworts, steht der Fehler in den Einstellungen und auf der Belegseite.

## Belege aus der REST-API

Liegen deine Belege schon in einem anderen System, etwa einem Dokumentenarchiv, oder holt ein Werkzeug sie aus Kundenportalen (etwa [Abgeholt](https://github.com/Speicherstadt/abgeholt), das eine Vorlage für Haben mitbringt), dann liefert es sie über die [REST-API](api.md#belege) an Haben: `POST /api/v1/belege` mit der Datei im Feld `datei` (oder `file`, so schickt sie etwa [Paperless-ngx](api.md#paperless-ngx)), auf Wunsch mit dem richtigen Anzeigenamen im Feld `dateiname`, angemeldet mit einem API-Token, das das Recht „Belege lesen und hochladen“ (`belege:anlegen`) hat. Ein Token mit `belege:lesen` sieht nur den Stand.

- **Derselbe Weg wie beim Hochladen:** gleiche Formate und 20 MB je Datei, Ablage unter dem SHA-256, E-Rechnungen werden sofort gelesen, sonst greift die KI-Auslesung, wenn sie eingerichtet ist.
- **Der Beleg landet als „Zu prüfen“** in der Liste, gebucht wird nichts. Du prüfst und buchst ihn wie jeden anderen. Im Änderungsprotokoll steht als Akteur das Token mit ID und Namen (`api:5b1d0c4e-…:Dokumentenarchiv`).
- **Keine Dubletten:** Das Werkzeug kann zu jedem Beleg eine Referenz mitschicken, Quelle und Kennung des Dokuments (`externalSource`, `externalId`). Dieselbe Referenz legt keinen zweiten Beleg an, auch nicht bei gleichzeitigen Anfragen. Dieselbe Datei erkennt Haben wie beim Hochladen am Inhalt; kommt sie mit einer anderen Referenz, lehnt die API sie ab und nennt den vorhandenen Beleg.
- **Stand abfragen:** `GET /api/v1/belege` mit Filter nach Status und Referenz, `GET /api/v1/belege/{id}` mit Status, ob gebucht, was noch fehlt, und dem Link zur Seite in Haben.
- **Nicht über die API:** ändern, buchen, löschen und die Datei herunterladen. Löschst du einen ungebuchten Beleg in Haben, ist seine Referenz wieder frei.

Einrichtung, Antworten und ein Beispiel mit `curl` stehen unter [REST-API › Belege](api.md#belege).

## Dauerbelege

Für Ausgaben, die in festen Abständen mit gleichem Betrag anfallen, etwa Büromiete, Versicherung, Leasing oder Abos, legst du unter **Dauerbelege** (Menü **Ausgaben**) einmal eine Vorlage mit dem Vertrag an. Haben legt daraus zu jedem Termin einen Beleg an und schlägt ihn im [Bankabgleich](bank.md#dauerbelege-noch-zu-prüfen) vor. Vorbild ist der Dauerbeleg in Lexware Office (Hilfeartikel „Regelmäßige Buchungen: So legst du Dauerbelege an“ auf help.lexware.de): Vertrag, Vertragspartner, Kategorie, Intervall und Start einmal erfassen, Änderungen gelten für künftige Belege, deaktivieren hält ihn an. Anders als dort bucht Haben nichts selbst.

1. **Neuer Dauerbeleg** öffnen.
2. **Bezeichnung**, **Lieferant** (aus den Kontakten, mit Suche und Anlegen wie am Beleg, oder frei), optional **USt-IdNr.** und **Vertrags- oder Kundennummer**, **Kategorie** (mit Suche wie am Beleg) und **Bezahlung** eintragen.
3. Unter **Termine** das **Intervall** (wöchentlich, alle 2 oder 4 Wochen, monatlich, alle 2 Monate, vierteljährlich, halbjährlich, jährlich), **Erster Beleg am**, optional **Endet nach dem** und **Fällig Tage nach dem Termin** wählen.
4. Unter **Dokument** den **Vertrag oder die Dauerrechnung** hochladen (PDF, Foto oder E-Rechnung wie beim Hochladen eines Belegs, bis 20 MB) und angeben, was es zur Umsatzsteuer sagt (siehe unten); unter **Beträge je Termin** die Beträge je Steuersatz eintragen.
5. **Dauerbeleg anlegen**.

| Feld | Bedeutung |
| --- | --- |
| Erster Beleg am, später Nächster Beleg am | Belegdatum des nächsten Belegs, etwa der Zahlungsbeginn laut Vertrag. Bei Monaten liegen die folgenden Termine am selben Tag im Monat; der 31. wird in kürzeren Monaten zum Monatsende (28. oder im Schaltjahr 29. Februar) und springt danach zurück. Bei Wochen liegen sie 7, 14 bzw. 28 Tage später, am selben Wochentag. Beides wie bei [wiederkehrenden Rechnungen](rechnungen.md#wiederkehrende-rechnungen). |
| Endet nach dem | optional. Der letzte Beleg entsteht am letzten Termin bis zu diesem Tag, danach ist der Dauerbeleg beendet. |
| Fällig Tage nach dem Termin | **Fällig am** des Belegs: 0 am Termin, 3 etwa für eine Miete bis zum dritten des Monats. |
| Vertrags- oder Kundennummer | steht als Rechnungsnummer an jedem Beleg, im Verwendungszweck einer [SEPA-Überweisung](belege-bezahlen.md#überweisen-sepa-datei) und des [GiroCodes](belege-bezahlen.md#überweisen-per-girocode) und hilft dem Bankabgleich. |
| Bezahlung | wie am Beleg: Geschäftskonto, privat (bei GmbH und UG „Vom Gesellschafter ausgelegt“) oder Kasse (siehe [Bezahlung](belege-bezahlen.md#bezahlung)). |

### Was zu jedem Termin entsteht

Der Server prüft kurz nach dem Start und danach stündlich, ob ein Termin fällig ist; mit **… fällige jetzt anlegen** in der Liste startest du den Lauf sofort. Liegt der erste Termin in der Vergangenheit oder war Haben aus, holt der Lauf die verpassten Termine mit ihrem Datum nach.

- **Ein Beleg „Zu prüfen“**, nicht gebucht: mit Lieferant, Vertragsnummer, Belegdatum (Termin), Fälligkeit, Kategorie, Bezahlung und den Beträgen der Vorlage. In der Liste steht er mit „Dauerbeleg“, auf seiner Seite mit einem Link zur Vorlage. Du prüfst ihn und buchst ihn wie jeden anderen Beleg mit **Buchen** oder im Bankabgleich mit **Buchen und zuordnen**. Ab dem Buchen ist er gesperrt und versiegelt.
- **Der Vertrag als Datei des Belegs.** Bei Miete ersetzt der Mietvertrag die monatliche Rechnung; die GoBD verlangen zu jeder Buchung einen Beleg. Jeder Beleg nutzt die Datei, die bei seinem Anlegen an der Vorlage hing, unter ihrem SHA-256; die Notiz am Beleg nennt Dateiname und Prüfsumme. Im [Jahresarchiv](auswertungen.md) liegt sie bei jedem Beleg.
- **Die Positionen der Vorlage.** Jede Zeile der Vorlage wird eine Position des Belegs mit ihrer Kategorie; änderst du die Kategorie der Vorlage, ziehen die Zeilen mit, die sie trugen. Eine Zeile ohne Betrag fällt weg. Vorlagen aus der Zeit vor den Positionen mit Privatanteil in Prozent stellt das Update um: Je Satz steht die Entnahme danach als eigene Zeile „Privatentnahme“ neben der Zeile, aus der sie abgeteilt ist, vom Brutto gerechnet wie beim [Privatanteil](#privatanteil); diese bleibt auch ohne Betrag (100 % privat).
- **Je Periode höchstens ein Beleg je Vorlage** (eindeutiger Index auf Vorlage und Periode), auch nach einem Neustart oder bei zwei gleichzeitigen Läufen. Bei Monaten ist die Periode der Monat, auch wenn du den nächsten Termin auf einen anderen Tag im selben Monat zurücksetzt; bei Wochen der Termin.

Einen ungebuchten Beleg aus einem Dauerbeleg kannst du [löschen](#löschen), etwa für einen mietfreien Monat; Haben legt ihn nicht neu an. Die Datei bleibt, solange die Vorlage sie nutzt.

### Vorsteuer nur mit Steuerausweis oder als Kleinbetragsrechnung

Vorsteuer ziehst du nur aus einer Rechnung ab, die die Umsatzsteuer gesondert ausweist (§ 15 Abs. 1 Satz 1 Nr. 1 und § 14 Abs. 4 Satz 1 Nr. 8 UStG); bei einer Kleinbetragsrechnung bis 250 € wirkt der angegebene Steuersatz wie der gesonderte Ausweis (§ 33 UStDV, UStAE 14c.2 Abs. 1 Satz 10). Ein Vertrag gilt als Rechnung, wenn er die Pflichtangaben enthält, bei Miete etwa ein Mietvertrag mit Steuerbetrag nach einer Option zur Umsatzsteuer (§ 9 UStG), oder eine Dauerrechnung des Leasinggebers.

Unter **Umsatzsteuer im Dokument** wählst du, was das Dokument zur Steuer sagt:

- **Weist die Umsatzsteuer gesondert aus:** Du trägst Netto und Umsatzsteuer je Satz ein; die Steuer rechnet Haben aus dem Netto vor. Statt des Netto kannst du das **Brutto** eintragen; Haben teilt es wie am Beleg auf (siehe [Beträge](#beträge)).
- **Nennt nur Endbetrag und Steuersatz, höchstens 250 € je Termin (Kleinbetragsrechnung):** etwa ein Abo „11,90 € monatlich inkl. 19 % USt“. Der Vertrag ist zusammen mit dem Zahlungsbeleg die Rechnung über den einzelnen Termin (§ 31 Abs. 1 UStDV, entsprechend nach UStAE 14.6 Abs. 2); die Grenze gilt deshalb je Termin, über alle Sätze. Du trägst je Zeile nur das **Brutto** ein, Haben teilt es auf wie am Beleg (siehe [Beträge](#beträge)); ein anderer Satz teilt denselben Endbetrag neu auf. Eine umgestellte Vorlage mit Entnahme behält die Aufteilung je Satz, bis du einen Endbetrag dieses Satzes änderst; dann teilt Haben jede seiner Zeilen für sich auf. Über 250 € lehnt Haben ab, dann braucht es ein Dokument mit Steuerausweis. Die Notiz am Beleg nennt die Kleinbetragsrechnung.
- **Weist keine Umsatzsteuer aus:** Es gibt kein Feld für die Steuer, und Haben lehnt eine Vorlage mit Steuer ab: „Vorsteuer nur mit einem Dokument, das die Umsatzsteuer gesondert ausweist …“. Den Betrag erfasst du mit 0 %, etwa für steuerfreie Miete (§ 4 Nr. 12 UStG) oder Versicherungsbeiträge. Die Notiz am Beleg sagt, dass das Dokument keine Steuer ausweist.

Wählst du Steuerausweis oder Kleinbetragsrechnung und gibt es noch keine Zeile mit 19 %, springt die Zeile mit 0 % auf 19 %; einen steuerfreien Teil stellst du danach wieder auf 0 %. Von „Weist keine Umsatzsteuer aus“ zur Kleinbetragsrechnung bleibt der eingetragene Betrag der Endbetrag. Zurück zu „Weist keine Umsatzsteuer aus“ ändert keinen Satz.

- Ohne Vorsteuerabzug bucht Haben wie bei jedem Beleg den Bruttobetrag als Aufwand, ohne Vorsteuer.

Gebucht wird wie jeder Beleg, im Beispiel 1.000 € Miete zuzüglich 19 % mit der Kategorie Miete für Geschäftsräume (SKR04 in Klammern):

| Konto | Soll | Haben |
| --- | ---: | ---: |
| 4210 (6310) Miete (unbewegliche Wirtschaftsgüter) | 1.000,00 | |
| 1576 (1406) Vorsteuer 19 % | 190,00 | |
| 1600 (3300) Verbindlichkeiten | | 1.190,00 |

Die Vorsteuer zählt in der Voranmeldung für den Monat des Belegdatums, bei Ist- und Soll-Versteuerung gleich (siehe [Vorsteuer (Kz 66)](umsatzsteuer.md#vorsteuer-kz-66)).

### Ändern, pausieren, beenden

- **Ändern** gilt nur für künftige Belege. Angelegte Belege behalten ihre Felder, Beträge und ihre Datei; gebuchte sind ohnehin gesperrt. Eine neue Datei (Nachtrag, neue Dauerrechnung nach einer Mieterhöhung) lädst du unter **Neuer Vertrag oder Nachtrag** hoch; die alte bleibt an den bisherigen Belegen. Lässt du **Nächster Beleg am** unverändert, bleibt auch der Tag im Monat: Ein Dauerbeleg zum 31. bleibt beim Monatsende, auch wenn du ihn änderst, während der nächste Termin auf den 28. Februar fällt. Zwischen Wochen und Monaten wechselst du nur, solange noch kein Beleg entstanden ist; danach beendest du den Dauerbeleg und legst einen neuen an. Bis der gespeicherte Dauerbeleg geladen ist, sind die Felder kurz gesperrt, damit keine Eingabe verloren geht.
- Aus sevDesk übernommene Dauerbelege kommen angehalten an ([Umzug aus sevDesk](sevdesk.md#vorlagen-für-wiederkehrende-belege)); einer ohne Datei lässt sich erst fortsetzen, wenn du den Vertrag hochgeladen hast.
- **Pausieren** hält den Dauerbeleg an. **Fortsetzen** macht beim ersten Termin ab heute weiter: Termine, die in die Pause fielen, legt Haben nicht an. Willst du sie doch, setzt du danach **Nächster Beleg am** zurück und speicherst.
- **Beenden** ist endgültig: Es entstehen keine Belege mehr, und die Vorlage lässt sich nicht mehr ändern. Die angelegten Belege bleiben.
- Ungespeicherte Änderungen im Formular gehen beim Pausieren, Fortsetzen und Beenden verloren. Gibt es welche, fragen **Pausieren** und **Fortsetzen** erst nach; die Rückfrage von **Beenden** nennt sie.
- **Löschen** geht nur, solange kein Beleg aus der Vorlage entstanden ist; sonst beendest du sie. Jede Änderung an der Vorlage steht im Änderungsprotokoll, die Belege eines Laufs mit dem Akteur `system:dauerbelege`.

## Beleg duplizieren

Kaufst du beim selben Lieferanten immer wieder Ähnliches, aber nicht in festen Abständen wie bei den [Dauerbelegen](#dauerbelege), nimmst du einen früheren Beleg als Vorlage: auf seiner Seite im Menü **⋯** **Beleg duplizieren** und die Datei des neuen Belegs wählen (Formate wie beim [Hochladen](#hochladen)). Haben legt damit einen Beleg „Zu prüfen“ an und öffnet ihn.

- **Übernommen:** Lieferant mit USt-IdNr. und Kontakt, die Positionen mit Kategorie und eigenem Konto, die Angaben zur Anlage, Bezahlung, Privatanteil, § 13b oder innergemeinschaftlicher Erwerb, Währung und die Beträge je Steuersatz. Ist der Kontakt archiviert oder kein Lieferant mehr, das eigene Konto archiviert oder passt es nicht mehr zur Kategorie, fehlt die Verknüpfung.
- **Vorsteueranteil:** Ein gebuchter Beleg speichert den angewandten [Anteil](#anteiliger-vorsteuerabzug), auch wenn er aus den Firmendaten kam. Übernommen wird er deshalb nur, wenn er von der heutigen Vorgabe abweicht; der Hinweis auf dem neuen Beleg sagt das. Hast du die Firmendaten seitdem geändert, etwa nach dem Ende der Kleinunternehmerregelung, prüfe ihn.
- **Neu:** Das Belegdatum ist heute; Rechnungsnummer, Fälligkeit, Leistungszeitraum mit **Teilleistungen je Monat** und Notiz sind leer. Den Kurs einer Fremdwährung nimmt Haben für den Monat des neuen Datums.
- **Beim Original** bleiben Datei, Zahlungen, Buchung und Festschreibung; es ändert sich nicht.
- **Nicht ausgelesen** wird die neue Datei, auch keine E-Rechnung. Die lädst du besser normal hoch; Kategorie und Bezahlung kommen dann aus den [Vorschlägen](#vorschläge-aus-früheren-belegen).
- Liegt die Datei schon in Haben, entsteht kein zweiter Beleg; du landest beim vorhandenen. Hat der Beleg ungespeicherte Änderungen, speicherst du ihn vorher.

## E-Rechnungen

Haben liest diese Formate:

| Format | Erkennung | Quelle in der Liste |
| --- | --- | --- |
| ZUGFeRD 2.x / Factur-X | PDF mit eingebetteter XML-Datei | ZUGFeRD |
| ZUGFeRD 1.0 | PDF mit eingebetteter XML (`CrossIndustryDocument`) | ZUGFeRD |
| XRechnung als PDF-Anhang | PDF mit eingebetteter `xrechnung.xml` | ZUGFeRD |
| XRechnung CII | XML-Datei mit Wurzel `CrossIndustryInvoice` | XRechnung |
| XRechnung UBL | XML-Datei mit Wurzel `Invoice` oder `CreditNote` | XRechnung |

Im PDF sucht Haben zuerst nach den Anhängen `factur-x.xml`, `zugferd-invoice.xml` und `xrechnung.xml`, danach nach jedem anderen XML-Anhang.

Übernommen werden Lieferant, USt-IdNr. des Lieferanten, Rechnungsnummer, Rechnungsdatum, Leistungszeitraum (BT-73 und BT-74, sonst das Lieferdatum BT-72), Fälligkeit, Währung und die Beträge je Steuersatz. Dazu die Rechnungszeilen (BG-25) als Positionen mit ihrer Beschreibung, solange sie je Steuersatz zum Netto der Rechnung passen. Passen sie nicht, etwa weil ein Gesamtrabatt (BG-20) auf keiner Zeile steht oder eine Zeile einen anderen Steuersatz hat, bleibt es bei einer Position je Steuersatz und ein Hinweis am Beleg sagt warum. Der Gesamtbetrag (BT-112) bleibt als Gesamt laut Beleg stehen, in der Währung der Rechnung: Gegen ihn gleicht Haben die Positionen ab, gebucht wird ihre Summe. Gutschriften (z. B. Typcode 381 oder UBL `CreditNote`) werden mit negativen Beträgen übernommen. Einen [eigenen Satz](#eigener-steuersatz) bis 25 %, etwa 7,8 % eines Land- oder Forstwirts, übernimmt Haben mit seinem Betrag; ein Hinweis am Beleg bittet, den Durchschnittssatz zu prüfen und zu bestätigen, bestätigt wird nie von selbst. Sätze über 25 % werden nicht übernommen, sondern als Hinweis am Beleg angezeigt. Bei einer Fremdwährung übernimmt Haben die Beträge als Originalbeträge und rechnet sie mit dem Umsatzsteuer-Umrechnungskurs des Monats um (siehe [Fremdwährung](belege-ausland.md#fremdwährung)).

Lässt sich eine hochgeladene XML-Datei nicht als E-Rechnung lesen, steht der Fehler am Beleg. Bei einem PDF, dessen eingebettetes XML nicht lesbar ist, geht Haben weiter zur KI-Auslesung.

Eine E-Rechnung bringt keine Kategorie mit. Haben schlägt die Kategorie vor, unter der du Belege desselben Lieferanten bisher am häufigsten gebucht hast, bei mehreren Zeilen für jede Zeile (siehe [KI-Auslesung](#ki-auslesung)); gibt es keinen, bleibt das Feld leer. Ebenso die Bezahlung (siehe [Vorschläge aus früheren Belegen](#vorschläge-aus-früheren-belegen)).

## KI-Auslesung

Die KI-Auslesung ist optional. Sie liest entweder Claude über die Anthropic-API (Schlüssel in den Einstellungen oder `ANTHROPIC_API_KEY`) oder ein Vision-Modell über eine OpenAI-kompatible Schnittstelle (`EXTRACTION_BASE_URL`, `EXTRACTION_MODEL`, bei Bedarf `EXTRACTION_API_KEY`). Das kann ein selbst betriebenes Modell sein, etwa Ollama mit Qwen-VL, oder ein Cloud-Dienst wie OpenRouter oder OpenAI; Einrichtung in [Erste Schritte](einrichtung.md#ki-auslesung-von-belegen). Es gilt immer genau ein Anbieter: Ist ein OpenAI-kompatibler Dienst eingerichtet, gehen Belege nur dorthin, auch wenn zusätzlich ein Anthropic-Schlüssel gesetzt ist, und bei einem Fehler weicht Haben auf keinen anderen Anbieter aus. Ohne Anbieter funktioniert alles andere weiter, auch das Lesen von E-Rechnungen.

**Was gesendet wird:** die Belegdatei selbst zusammen mit einer festen Anweisung und der Liste der Ausgabenkategorien. Sonst nichts aus deiner Buchhaltung. An Claude geht ein PDF als Dokument, JPEG, PNG oder WebP als Bild. An einen OpenAI-kompatiblen Dienst gehen Fotos als Bild und PDFs als Seitenbilder, die Haben vorher auf dem Server erzeugt (höchstens `EXTRACTION_MAX_PAGES` Seiten, Standard 4). HEIC-Fotos und XML-Dateien gehen nicht an die KI.

**PDF-Text zuerst (eigener Dienst):** Hat ein PDF eine Textschicht, etwa eine Rechnung aus einem Programm statt eines Scans, liest Haben den Text der Seiten lokal mit `pdftotext` aus (poppler-utils, im Image enthalten) und gibt ihn dem Modell mit; Seitenreihenfolge und Spalten bleiben erhalten. Was genau an den Dienst geht, bestimmt `EXTRACTION_INPUT` ([Konfiguration](installation-konfiguration.md#umgebungsvariablen)):

| `EXTRACTION_INPUT` | Was bei PDFs an den Dienst geht |
| --- | --- |
| `text-und-bild` (Standard) | Text der Seiten und die Seitenbilder; ohne Textschicht nur die Bilder |
| `text` | Nur der Text, keine Bilder: für ein reines Textmodell ohne Bildverarbeitung |
| `bild` | Nur die Seitenbilder, wie vor Haben 0.7 |

Eine Seite gilt nur dann als lesbar, wenn ihr Text mehr ist als ein Stempel, ein Wasserzeichen oder eine Seitenzahl (mindestens 40 Buchstaben und Ziffern). Mit `text` gilt: Fehlt einer Seite der Text, steht „Seite 2 hat keinen auslesbaren Text und fehlt in der Auslesung“ am Beleg; hat das PDF gar keinen (Scan) oder ist der Beleg ein Foto, schickt Haben nichts an den Dienst und sagt das am Beleg, statt ein Bild an ein Textmodell oder still anderswohin zu senden. Eine Texterkennung (OCR) für Scans gibt es nicht; solche Belege füllst du von Hand aus oder nimmst `text-und-bild` mit einem Vision-Modell. Sehr langer Text wird gekürzt, auch das steht am Beleg. Claude über die Anthropic-API bekommt das PDF als Dokument und liest den Text selbst.

**Denkende Modelle still stellen (`EXTRACTION_EXTRA_BODY`):** Manche Modelle antworten erst nach einem Denkschritt und verbrauchen dabei ihr Antwortbudget, sodass für die Belegfelder nichts mehr übrig bleibt (`reasoning_tokens` in der Antwort des Dienstes, leerer Text). Dagegen nimmt `EXTRACTION_EXTRA_BODY` zusätzliche Felder für den Request-Body als JSON-Objekt auf, etwa `{"reasoning_effort":"none"}` ([Konfiguration](installation-konfiguration.md#umgebungsvariablen)).

**Was zurückkommt:** bei beiden Anbietern dasselbe feste Schema mit Lieferant, USt-IdNr., Rechnungsempfänger und dessen USt-IdNr., Rechnungsnummer, Belegdatum, Leistungszeitraum, Fälligkeit, Währung, den Belegzeilen (Beschreibung, Steuersatz, Netto je Zeile), Netto und Steuer je Steuersatz mit dem Vorzeichen, das gebucht wird, Bruttobetrag, Kategorie, ob es eine Gutschrift ist, ob es überhaupt ein Beleg ist, und einem Hinweis bei Unklarheiten; dazu die IBAN des Lieferanten mit dem Textausschnitt, in dem sie steht. Diese IBAN ist nur ein Vorschlag für einen neuen Kontakt (siehe [So gehst du vor](#so-gehst-du-vor)): Sie steht nicht am Beleg und geht nie in eine Überweisung. Die Anweisung verlangt, nur zu übernehmen, was auf dem Beleg steht, nichts zu raten und Beträge mit zwei Nachkommastellen so wiederzugeben, wie sie gedruckt sind; nennt der Beleg nur Brutto und Steuersatz, rechnet das Modell Netto und Steuer daraus. Beim Vorzeichen gilt nicht der Druck, sondern die Buchung: Eine Gutschrift, eine Erstattung und ein Abzug mindern den Betrag und kommen mit `minus`, und sind alle Zeilen des Belegs Gutschriften, sind alle Zeilen `minus`, auch wenn er sie positiv druckt. Steht eine Gutschrift neben einer Leistung, trägt die Leistung `plus`; bei demselben Steuersatz gilt eine Zeile, in der die Gutschrift vom Netto abgezogen ist; eine Gutschrift ohne Umsatzsteuer mindert dann den Aufwand, berührt die Vorsteuer aber nicht. Beim eigenen Modell verlangt Haben das Schema als strukturierte Ausgabe (JSON-Schema); kann der Dienst das nicht, prüft Haben die Antwort selbst. Fehlen in der Antwort nur Rechnungsempfänger und dessen USt-IdNr., der Leistungszeitraum oder die IBAN, gelten sie als unbekannt; fehlt die Angabe, ob es ein Beleg ist, gilt er als Beleg. Passt sie sonst nicht zum Schema, steht „Die Antwort des KI-Dienstes passt nicht zum Belegschema“ am Beleg, und es werden keine Felder übernommen.

Haben prüft die Antwort und zeigt Auffälligkeiten als Hinweis am Beleg:

- Netto plus Steuer weicht vom Gesamtbetrag ab. Gebucht wird die Summe der Positionen; das Gesamt laut Beleg trägt das Vorzeichen, das die Beträge ergeben.
- Die Beträge laufen gegen die Richtung des Belegs, etwa eine Gutschrift, deren Beträge mit Plus ankommen: Dann stimmt die Auslesung nicht, und du siehst am Beleg nach.
- Eine Gutschrift mit mehreren Steuersätzen kommt ohne `vorzeichen` je Zeile, ganz oder nur bei einem Teil der Zeilen: Dann gilt für die betroffenen Zeilen das Vorzeichen des Belegs. Auf einer gemischten Gutschrift wird damit auch eine Leistung minus, und die Vorsteuer stünde mit falschem Vorzeichen; deshalb der Hinweis.
- Ein Betrag steht mit Minus auf dem Beleg, aber ohne `vorzeichen`: Gebucht wird nach der Richtung des Belegs, das gedruckte Minus fällt dabei weg. Sieh am Beleg nach, ob die Zeile eine Gutschrift ist.
- Netto, Steuer oder Gesamtbetrag ist nicht lesbar, auch bei genau drei Nachkommastellen (siehe unten).
- Ein Betrag oder der Gesamtbetrag wurde auf Cent gerundet (siehe unten).
- Die Währung ist nicht Euro und der Kurs des Monats ist noch nicht veröffentlicht: Die Beträge stehen dann als Originalbeträge am Beleg, der Kurs fehlt noch.
- Der Hinweis der KI zu unklaren Stellen.
- Beim eigenen Modell: Das PDF hatte mehr Seiten als ausgelesen wurden; mit `EXTRACTION_INPUT=text` auch Seiten ohne Text und ein gekürzter Text.
- Die erkannten Zeilen ergeben je Steuersatz nicht die Summe des Belegs, oder eine Zeile nennt einen Steuersatz, den der Beleg gar nicht ausweist: Dann bleiben die Zeilen weg, es gilt die Summe je Steuersatz, und der Hinweis nennt den Grund.

Die erkannten Zeilen werden zu den **Positionen** des Belegs: eine Position je Zeile mit ihrer Beschreibung, statt einer Position je Steuersatz. Der Privatanteil aus den Firmendaten (etwa Telefon 40 %) wird je Zeile vom Brutto abgespalten und steht im Formular als **davon privat** unter ihr, sodass die Positionen zusammen genau die Beträge des Belegs ergeben. Lässt der Beleg keine Zeilen erkennen, bleibt es bei einer Position je Steuersatz mit leerer Beschreibung. Bei 100 % wird jede Position eine **Privatentnahme**. Im Formular steht jede Zeile unter **Positionen** mit ihrer Beschreibung.

Die KI bucht nie selbst. Jeder ausgelesene Beleg bleibt im Status „Zu prüfen“, bis du ihn mit **Buchen** bestätigst. Mit **Mit KI neu auslesen** im Menü **⋯** kannst du die Auslesung wiederholen, solange der Beleg nicht gebucht ist; dabei werden die Felder und die Positionen überschrieben. Fehler (ungültiger Schlüssel, Auslastung, keine Verbindung, Zeitüberschreitung, unbekanntes Modell, Antwort im falschen Format, abgelehnte Auslesung, Anfrage über der Grenze) stehen am Beleg, der dann den Status „Prüfen“ trägt.

**Beträge mit mehr als zwei Nachkommastellen:** Rechnet das Modell einen Zwischenwert aus, statt den gedruckten Betrag abzuschreiben, kommen etwa 42,1336 € zurück. Ab vier Nachkommastellen rundet Haben kaufmännisch auf Cent, statt den Betrag zu verwerfen, und schreibt an den Beleg, worauf es gerundet hat („Betrag zu 19 % mit mehr als zwei Nachkommastellen: netto 42,13 €, Steuer 8,01 €, gerundet“). Genau drei Nachkommastellen bei Netto oder Steuer gelten weiter als nicht lesbar, denn `1,234` kann auch ein Tausendertrennzeichen sein: Der Beleg zeigt dann „Betrag zu 19 % nicht lesbar“, und du trägst die Beträge von Hand ein. Ist der Gesamtbetrag angegeben, aber nicht lesbar, steht am Beleg „Gesamtbetrag nicht lesbar“; die Summenprüfung entfällt dann, weil ihr der Vergleichswert fehlt. Sonst rechnet sie mit den gerundeten Werten und meldet eine Abweichung weiter, damit du hinsiehst. Prüfe den Beleg trotzdem, denn die gerundeten Beträge sind gerechnet und nicht abgelesen.

Bei der Kategorie haben die gebuchten Belege desselben Lieferanten Vorrang vor dem Vorschlag der KI: Haben nimmt die Kategorie, unter der sie am häufigsten gebucht sind, bei Gleichstand die zuletzt gebuchte. So wechselt der Vorschlag nicht, nur weil ein Lieferant wie Amazon einmal etwas anderes geliefert hat. Wie das gezählt wird, steht unter [Vorschläge aus früheren Belegen](#vorschläge-aus-früheren-belegen).

### Warteschlange und Grenzen

Haben liest höchstens so viele Belege gleichzeitig aus, wie unter **Parallele Anfragen** eingestellt ist (Vorgabe 4), und die Liste von oben nach unten: Hochgeladene (auch per E-Mail und REST-API) kommen vor allen Wartenden dran, der zuletzt hochgeladene zuerst, ebenso **Mit KI neu auslesen** an einem Beleg. Ein wartender Beleg behält seinen Platz und wird nicht doppelt ausgelesen.

Über der Liste steht, wie viele Belege warten, ausgelesen werden (ihr Punkt pulsiert) und fehlgeschlagen sind:

- **Anhalten** und **Fortsetzen:** Laufende Belege werden noch fertig, die übrigen warten, auch über einen Neustart hinweg. Wartet eine Anfrage noch auf ihren Platz in den Grenzen, geht ihr Beleg zurück in die Warteschlange.
- **Neu auslesen** für die markierten ungebuchten Belege und **Fehlgeschlagene neu auslesen** für die angezeigten, beide in der Reihenfolge, die die Liste beim Klick zeigt (bei `?sort=datum&dir=ab` das neueste Belegdatum zuerst). Ein zweiter Lauf hilft auch ohne Fehler, denn ein Modell liefert nicht immer dasselbe.

Unter **Einstellungen › KI-Assistenten und API › Grenzen der Belegauslesung** stellst du die parallelen Anfragen und das Kontingent deines Anbieters ein: Tokens je Anfrage, Anfragen pro Minute und Tokens pro Minute, je optional, gezählt über die letzten 60 Sekunden. Haben schickt die nächste Anfrage erst, wenn sie alle gesetzten Grenzen einhält. Eine Anfrage, die allein schon über den Tokens je Anfrage oder den Tokens pro Minute liegt, schickt es nicht; der Grund steht am Beleg. Die Tokens schätzt Haben vor dem Senden, eher zu hoch: drei Zeichen Text je Token, 1.600 je Bild oder PDF-Seite, 1.000 für die Antwort. Meldet der Dienst trotzdem „ausgelastet“ (HTTP 429), steht der Fehler am Beleg, und Haben fragt für ihn nicht von selbst erneut, auch bei Claude nicht.

## Vorschläge aus früheren Belegen

Kategorie und Bezahlung schlägt Haben aus allen gebuchten Belegen desselben Lieferanten vor, ohne KI-Modell: Gezählt werden nur deine eigenen Buchungen (siehe [Roadmap](roadmap.md#bewusst-nicht)). Erkannt wird der Lieferant am gewählten Kontakt, an der USt-IdNr. oder am Namen (ohne Groß- und Kleinschreibung). Stornierte Belege zählen nicht.

- **Kategorie:** die häufigste, bei Gleichstand die zuletzt gebuchte. Ein Beleg mit [mehreren Kategorien](#mehrere-kategorien-auf-einem-beleg) zählt bei jeder seiner Kategorien, insgesamt aber einmal.
- **Bezahlung:** über das Geschäftskonto, privat (in GmbH und UG vom Gesellschafter ausgelegt) oder bar aus der Kasse, nur wenn sie mindestens zweimal und bei mehr als der Hälfte der Belege so gebucht wurde. Die Vorgabe „Über das Geschäftskonto“ stellt also kein einzelner privat bezahlter Beleg um.

Über den Positionen bzw. unter **Bezahlung** steht, wie oft und wann zuletzt, etwa „Bisher 7 von 9 Belegen als Software und Lizenzen (6837) gebucht, zuletzt am 03.11.2026“ oder „Bisher 2× privat bezahlt, zuletzt am 05.11.2026“. Mit **für Positionen ohne Kategorie übernehmen** setzt du die Kategorie dort, wo noch keine steht; die Bezahlung übernimmst du mit **übernehmen**. Liest Haben einen Beleg aus einer E-Rechnung oder mit der KI aus, trägt es Kategorie und Bezahlung gleich so ein. Gebucht wird der Beleg trotzdem erst mit **Buchen**; bis dahin bleibt er „Zu prüfen“.

Für Bankumsätze ohne Beleg lernt der Bankabgleich auf dieselbe Weise aus früheren Zuordnungen (siehe [Bank](bank.md#vorschläge-ohne-rechnung-und-geldtransit)).

## Eigene Ausgangsrechnung erkennen

Lädst du eine Rechnung hoch, die du selbst ausgestellt hast, etwa das PDF aus einem Shop oder einem anderen Rechnungsprogramm, ist das keine Ausgabe. Haben erkennt solche Belege und schreibt dann an den Beleg „Das ist eine eigene Ausgangsrechnung, keine Ausgabe“ mit den Gründen dafür. Eine Kategorie wird nicht vorgeschlagen, auch nicht die der bisherigen Belege desselben „Lieferanten“. Gebucht oder gelöscht wird nichts: Der Beleg bleibt „Zu prüfen“. Ist es doch ein Eingangsbeleg, trägst du Kategorie und Beträge von Hand ein. Offene Ausgangsrechnungen aus einem anderen Programm übernimmst du beim Umzug als offene Posten ([Lexoffice](lexoffice.md#schritt-3-offene-posten-übernehmen), [sevDesk](sevdesk.md)) oder über den [JSON-Eingang](belegimport.md). Laufende Rechnungen aus einem anderen Programm übernimmst du unter [Rechnungen aus einem Fremdsystem](rechnungen.md#rechnungen-aus-einem-fremdsystem).

Verglichen wird mit den [Firmendaten](einrichtung.md): USt-IdNr., Steuernummer (wie eingetragen und im ELSTER-Format), IBAN, Firmenname und PLZ, dazu die PLZ der [abweichenden Postanschrift](einrichtung.md#abweichende-postanschrift). Fehlt dort eine Angabe, trägt sie nichts bei.

Haben sammelt dafür Hinweise und gewichtet sie. Je nach Stärke steht am Beleg „eine eigene Ausgangsrechnung“ (sicher) oder „vermutlich eine eigene Ausgangsrechnung“; schwache oder widersprüchliche Hinweise ergeben keinen Hinweis am Beleg.

| Quelle | Spricht für eine eigene Rechnung | Spricht dagegen |
| --- | --- | --- |
| E-Rechnung (XML) | Deine USt-IdNr. (BT-31), Steuernummer (BT-32) oder IBAN beim Verkäufer; dein Name als Verkäufer | Deine USt-IdNr. oder dein Name beim Käufer (BT-44, BT-48); eine andere USt-IdNr. beim Verkäufer |
| KI-Auslesung | Deine Firma oder USt-IdNr. als Rechnungssteller | Deine Firma oder USt-IdNr. als Rechnungsempfänger |
| Text im PDF | Deine Steuernummer; deine USt-IdNr. oder IBAN in der Fußzeile, im Briefkopf, im Informationsblock neben dem Anschriftfeld oder mit „Unsere USt-IdNr.“, „Bankverbindung“, „Amtsgericht“, „HRB“ davor; dein Name in Fußzeile oder Absenderzeile | Deine USt-IdNr. mit „Ihre USt-IdNr.“, „Kunden-USt-IdNr.“, „Leistungsempfänger“, „Customer VAT“ davor oder im Rumpf; deine IBAN bei „Lastschrift“, „Mandat“ oder „abgebucht“, außerhalb der Fußzeile auch, wenn der Einzugstext einige Zeilen darüber steht; dein Name im Anschriftfeld; eine andere USt-IdNr. oder Steuernummer in der Fußzeile, etwa bei einer Rechnung der Steuerberatung mit deiner Steuernummer im Betreff |
| Rechnungen in Haben | Eine festgeschriebene Rechnung mit derselben Nummer und demselben Bruttobetrag | – |

Den Text eines PDFs liest Haben mit `pdftotext` aus poppler-utils (im Image enthalten) samt der Lage jeder Zeile auf der Seite. Deutsche Geschäftsbriefe tragen die Angaben des Absenders in der Fußzeile und in der Absenderzeile über dem Anschriftfeld (DIN 5008); deine eigene USt-IdNr. kann aber auch auf Rechnungen an dich stehen, etwa mit Reverse Charge. Darum zählt nicht, *dass* sie auf dem Beleg steht, sondern *wo* und mit welcher Beschriftung. Als Beschriftung gilt der Text davor auf derselben Zeile oder eine Zeile darüber ohne Ziffern; „Kundennummer: 10042“ über deiner USt-IdNr. ist eine eigene Angabe, keine Beschriftung. Gescannte PDFs ohne Textebene und Fotos prüft Haben nur über die KI-Auslesung. Diese Prüfung des Textes läuft auf dem Server; ob der Text außerdem mit der KI-Auslesung an einen eigenen Dienst geht, bestimmt `EXTRACTION_INPUT` (siehe [KI-Auslesung](#ki-auslesung)).

Die Erkennung läuft auch ohne KI-Auslesung: Ein PDF mit Textebene wird dann allein am Text geprüft. Welche Hinweise gezählt haben, steht mit ihrer Gewichtung in den ausgelesenen Daten des Belegs (`eigeneRechnung`).

## Anhänge, die kein Beleg sind

Nicht jeder Anhang ist ein Beleg: Mit der Rechnung kommen oft AGB, eine Widerrufsbelehrung, ein Katalog, ein Lieferschein ohne Beträge oder das Prüfprotokoll zu einer E-Rechnung. Erkennt die [KI-Auslesung](#ki-auslesung) so ein Dokument, steht am Beleg „Laut KI kein Beleg:“ mit dem Grund. Übernommen wird nur der Absender, keine Beträge, Nummer oder Datum, und Kategorie und Bezahlung werden nicht vorgeschlagen. In der Liste, am Beleg und in der Schnellsuche steht „Kein Beleg?“ statt „Zu prüfen“; der Filter **Kein Beleg** zeigt sie zusammen. Erkennt Haben eine [eigene Ausgangsrechnung](#eigene-ausgangsrechnung-erkennen), gilt deren Hinweis. Gelöscht oder gebucht wird nichts von selbst: Du [löschst](#löschen) den Beleg, oder, wenn die KI sich irrt, trägst du die Beträge ein und speicherst oder buchst ihn; danach gilt er als Beleg. Eine Notiz allein ändert daran nichts. **Mit KI neu auslesen** prüft es erneut.

## Kategorien

Die Kategorie bestimmt das Aufwandskonto. Die Zuordnung steht in `packages/core/src/kontenplan.ts`. Hinter der Bezeichnung steht in Klammern die Nummer des Kontos der Kategorie im Kontenrahmen der Firma, etwa „Telefon (6805)“ in SKR04 und „Telefon (4920)“ in SKR03; „6805“ oder „Telefon“ finden die Kategorie. Bei „Anlagegut“ steht keine Nummer, denn gebucht wird auf das Anlagekonto der Art. Ein [eigenes Konto](buchhaltung.md#eigene-konten) steht in derselben Auswahl direkt unter seiner Kategorie, etwa „Telefon: Mobilfunk (4926)“ unter „Telefon (4920)“, darunter „Eigenes Konto zu Telefon (4920)“. Wählst du es, gilt seine Kategorie mit, und Haben bucht auf seine Nummer. Jede Kategorie gehört zu einer Gruppe: Büro und IT, Räume und Ausstattung, Reisen, Fahrzeug, Werbung und Bewirtung, Beratung und Weiterbildung, Versicherungen und Beiträge, Personal, Waren und Fremdleistungen, Sonstiges, Anlagegut und Zoll. Die Gruppe steht im Beleg unter jedem Treffer und lässt sich mitsuchen; sie ordnet nur die Liste, Konto und Buchung hängen allein an der Kategorie.

| Kategorie | SKR03 | SKR04 |
| --- | --- | --- |
| Software und Lizenzen | 4964 | 6837 |
| Hosting und IT-Dienste | 4806 | 6495 |
| Hardware (GWG bis 800 € netto) | 0480 | 0670 |
| Telefon | 4920 | 6805 |
| Internet | 4925 | 6810 |
| Bürobedarf | 4930 | 6815 |
| Fachliteratur | 4940 | 6820 |
| Fortbildung | 4945 | 6821 |
| Reisekosten: Fahrten | 4673 | 6673 |
| Reisekosten: Übernachtung | 4676 | 6680 |
| Porto | 4910 | 6800 |
| Werbung | 4600 | 6600 |
| Bewirtung von Geschäftspartnern (70 % abziehbar) | 4650 | 6640 |
| Geschenke an Geschäftspartner (bis 50 € je Empfänger und Jahr) | 4630 | 6610 |
| Rechts- und Beratungskosten | 4950 | 6825 |
| Buchführung und Steuerberatung | 4955 | 6830 |
| Wareneinkauf (Handelsware) | 3200 | 5200 |
| Fremdleistungen | 3100 | 5900 |
| Kontoführung und Gebühren | 4970 | 6855 |
| Versicherungen | 4360 | 6400 |
| Beiträge | 4380 | 6420 |
| Sonstiger Aufwand | 4900 | 6300 |
| Miete für Geschäftsräume | 4210 | 6310 |
| Miete für Geräte und Ausstattung (ohne Kfz) | 4960 | 6835 |
| Leasing für Geräte und Ausstattung (ohne Kfz) | 4965 | 6840 |
| Sonstiger Betriebsbedarf | 4980 | 6850 |
| Reparatur und Instandhaltung (Ausstattung, ohne EDV und Kfz) | 4805 | 6470 |
| Beiträge zur Berufsgenossenschaft | 4138 | 6120 |
| Versorgungskassen (Altersversorgung der Arbeitnehmer) | 4160 | 6150 |
| Kfz: Laden, Tanken, Wartung | 4530 | 6530 |
| Kfz: Versicherung | 4520 | 6520 |
| Kfz: Steuer | 4510 | 7685 |
| Kfz: Reparaturen | 4540 | 6540 |
| Kfz: Leasing | 4570 | 6560 |
| Kfz: sonstige Kosten (was nicht Laden, Tanken, Versicherung, Steuer, Reparatur oder Leasing ist) | 4580 | 6570 |
| Anlagegut (wird abgeschrieben) | Anlagekonto je Art | Anlagekonto je Art |
| Einfuhrumsatzsteuer (Bescheid des Zolls), kein Aufwand, siehe [Einfuhrumsatzsteuer](belege-ausland.md#einfuhrumsatzsteuer) | 1588 | 1433 |

**Berufsgenossenschaft** und **Versorgungskassen** sind Personalaufwand: Beiträge und betriebliche Altersversorgung für deine Arbeitnehmer (§ 4c EStG). Deine eigene Altersvorsorge als Inhaber ist keine Betriebsausgabe (§ 12 Nr. 1 EStG), sondern privat; buche sie als Position mit der Kategorie **Privatentnahme** oder gar nicht. Die Beiträge zu einer freiwilligen Unternehmerversicherung bei der Berufsgenossenschaft für dich selbst gehören zu **Beiträge**.

**Bewirtung** von Geschäftspartnern zählt zu 70 % als Betriebsausgabe, die Vorsteuer voll; die Aufteilung macht die EÜR. **Geschenke** an Geschäftspartner sind nur bis 50 € netto je Empfänger und Jahr abziehbar (bis 2023: 35 €). Teurere Geschenke sind keine Betriebsausgabe, auch die Vorsteuer nicht: Buche sie im Einzelunternehmen als Position mit der Kategorie **Privatentnahme**.

Mit **Anlagegut** wird der Beleg nicht zum Aufwand, sondern legt beim Buchen eine Anlage im Verzeichnis an, die über die Nutzungsdauer abgeschrieben wird. Das Formular fragt dann nach Bezeichnung, Art, Abschreibung und Nutzungsdauer. Mehr unter [Anlagen und AfA](anlagen.md).

> [!IMPORTANT]
> Kategorien und Konten sind ein Vorschlag für typische Freiberufler-Ausgaben. Gleiche sie vor dem Echtbetrieb mit deiner Steuerberatung ab, besonders Hardware (GWG-Grenze) und Reisekosten.

## Beträge

Unter **Positionen** steht je Zeile, was auf dem Beleg steht: **Kategorie**, **Beschreibung**, Betrag und **Satz**; hat die Firma [Kostenstellen](buchhaltung.md#kostenstellen), dazu die Spalte **Kostenstelle**. Ist eine Position ganz privat, wählst du im Einzelunternehmen die Kategorie **Privatentnahme**; sie bleibt eine eigene Position, ein Privatanteil darunter geht in ihr auf. Sind alle Positionen privat, bucht Haben den ganzen Beleg brutto als Entnahme ohne Vorsteuer; bei § 13b schuldest du die Umsatzsteuer trotzdem, auch für den privaten Bezug ([§ 13b Abs. 5 UStG](https://www.gesetze-im-internet.de/ustg_1980/__13b.html)). Ware aus einem anderen EU-Land, die du von Anfang an nur privat kaufst, ist dagegen kein innergemeinschaftlicher Erwerb ([§ 1a Abs. 1 Nr. 2 Buchst. a UStG](https://www.gesetze-im-internet.de/ustg_1980/__1a.html)), außer einem neuen Fahrzeug ([§ 1b UStG](https://www.gesetze-im-internet.de/ustg_1980/__1b.html), dazu die [Grenzen](#grenzen)): Sonst wählst du nicht **Erwerb aus der EU (§ 1a)**. Die Beträge trägst du brutto ein, wie sie meist auf dem Beleg stehen, oder schaltest oben rechts auf **Netto**. Gespeichert wird das Netto; das Umschalten ändert keinen Betrag. Bei § 13b und beim innergemeinschaftlichen Erwerb stehen die Beträge netto, gezahlt wird das Netto. **Position hinzufügen** legt eine Zeile mit Kategorie, eigenem Konto, Kostenstelle, Satz und [Privatanteil](#privatanteil) der vorigen an. Der Mülleimer neben einer Zeile entfernt sie, solange es zwei gibt; **⋯** daneben fügt eine Position ebenso darunter ein oder spaltet ihren Privatanteil ab. Am Griff vorn ziehst du eine Position an eine andere Stelle; ein Klick, Enter oder Leertaste darauf öffnet **Nach oben** und **Nach unten**.

Darunter stehen die Summen wie auf einer Rechnung: je Satz Netto und Umsatzsteuer, darunter **Gesamt**. In der Spalte **laut Beleg** trägst du ein, was auf dem Beleg steht:

- **Umsatzsteuer je Satz:** Leer folgt sie den Positionen, brutto eingegeben als Brutto minus Netto (119,00 € zu 7 % sind 111,21 € und 7,79 €), netto eingegeben aus dem Netto gerechnet. Weicht die Rechnung ab, etwa um einen Cent, trägst du ihren Betrag ein. Gebucht wird die Steuer je Satz genau so, wie sie dort steht: maßgeblich ist der ausgewiesene Betrag (UStAE 14c.1 Abs. 9), höchstens aber die für die Leistung gesetzlich geschuldete Steuer. Was der Lieferant nur wegen des Ausweises schuldet (§ 14c UStG), weil er zu viel ausweist oder als Kleinunternehmer gar keine Steuer ausweisen darf, ist keine Vorsteuer (§ 15 Abs. 1 Satz 1 Nr. 1 UStG, UStAE 15.2 Abs. 1 Satz 1 und 2).
- **Gesamt:** Haben gleicht die Positionen dagegen ab. Darunter steht „Stimmt mit dem Beleg“ oder, was fehlt („10,91 € nicht verteilt“, mit **Rest als Position**, bei einer Gutschrift als Position mit Minus) oder zu viel ist. Speichern geht trotzdem; **Buchen** springt zum Gesamt, bis es stimmt. Leer prüft Haben nichts nach. Gebucht wird immer die Summe der Positionen. E-Rechnung und KI-Auslesung füllen Steuer und Gesamt vor; solange darin der ausgelesene Wert steht, ist ein Feld getönt und gestrichelt umrandet, zum Vergleich mit dem Beleg. Ältere Auslesungen zeigen keine Markierung.

Auf einer Kleinbetragsrechnung bis 250 € stehen oft nur Endbetrag und Steuersatz (§ 33 UStDV). Den Endbetrag trägst du als Brutto der Position ein: Haben teilt ihn in Netto und Steuer auf (§ 35 Abs. 1 UStDV), kaufmännisch gerundet (11,90 € zu 19 % ergeben 10,00 € und 1,90 €). Für Fahrausweise gilt das unabhängig vom Betrag (§ 34 und § 35 Abs. 2 UStDV): Steht auf dem Fahrschein kein Steuersatz, wählst du 7 %, bei Flugscheinen gibt es Vorsteuer nur mit angegebenem Satz von 19 %, bei grenzüberschreitenden Fahrten nur für den Inlandsanteil laut Bescheinigung des Beförderers. Auch bei größeren Rechnungen hilft das Brutto beim Erfassen; maßgeblich bleibt dort die ausgewiesene Steuer. Wechselst du den Satz einer Position, bleibt der Betrag, den du eingegeben hast: brutto das Brutto, netto das Netto; der andere Betrag und die Steuer ändern sich.

Gutschriften gibst du mit Minus ein.

### Eigener Steuersatz

Wer bei einem Land- oder Forstwirt einkauft, der nach Durchschnittssätzen versteuert, bekommt eine Rechnung mit dessen Durchschnittssatz, seit 2025 7,8 %, in der Forstwirtschaft 5,5 % ([§ 24 Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__24.html)). Er schuldet diese Steuer und weist sie aus; für dich ist sie abziehbare Vorsteuer ([§ 15 Abs. 1 Satz 1 Nr. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)). Der Satz ändert sich per Verordnung zum 1. Januar ([§ 24 Abs. 5 UStG](https://www.gesetze-im-internet.de/ustg_1980/__24.html), [Anlage 5](https://www.gesetze-im-internet.de/ustg_1980/anlage_5.html)), deshalb gibt es dafür keine feste Liste.

Das Feld **Satz** einer Position bietet die Sätze an, die am Tag der Leistung galten (§ 27 Abs. 1 UStG): das Ende oder den Anfang des Leistungszeitraums, sonst das Belegdatum. Heute sind das 19 %, 7 % und 0 %, vom 1. Juli bis 31. Dezember 2020 16 %, 5 % und 0 % ([§ 28 UStG](https://www.gesetze-im-internet.de/ustg_1980/__28.html)). 16 % und 5 % bucht Haben dann wie 19 % und 7 %, ohne Bestätigung. Mit einem Buchungsdatum bis 2023 stehen sie auf eigenen Vorsteuerkonten (SKR03 1575 und 1568, SKR04 1405 und 1403), ab 2024 auf **Abziehbare Vorsteuer** (SKR03 1570, SKR04 1400): DATEV hat die eigenen Konten zum Jahreswechsel 2023/2024 gelöscht ([DATEV Dok.-Nr. 1029365](https://apps.datev.de/knowledge/help/documents/1029365), Kap. 4.1). Ändert sich das Datum so, dass ein gewählter Satz nicht mehr gilt, bleibt er stehen und ist als eigener Satz markiert („Gilt nicht am Tag der Leistung.“).

Das Feld nimmt auch einen eigenen Satz von 0,01 bis 25 % mit höchstens zwei Nachkommastellen an, mit Komma oder Punkt. Beim Tippen stehen die passenden Vorgaben vorn, der getippte Satz als letzte Zeile: „1“ zeigt zuerst 19 %, dann 1 % als eigenen Satz. Verlässt du das Feld, übernimmt Haben nur Eindeutiges: „7“ ist 7 %, „7,8“ der eigene Satz 7,8 %; bei „1“ oder keiner Zahl springt es auf den vorigen Satz zurück. Die Tasten im Feld stehen unter [Mit der Tastatur bedienen](barrierefreiheit.md#mit-der-tastatur-bedienen). Ein Satz über 25 % bleibt stehen und ist rot markiert („Höchstens 25 %.“); das Kästchen für die Bestätigung § 24 ist dann gesperrt, und Haben speichert und bucht den Beleg so nicht. Ein gewählter eigener Satz bleibt unter dem Feld als **Eigener Satz, § 24 UStG** gekennzeichnet. Ein Beleg hat höchstens einen eigenen Satz: Eine weitere Position bietet ihn in der Liste an, einen zweiten nicht.

Gebucht wird er erst mit dem Haken **7,8 % ist der Durchschnittssatz eines Land- oder Forstwirts (§ 24 UStG)**. Bis dahin zählt seine Vorsteuer in der Vorschau nicht als abziehbar, sondern steht in einer eigenen Zeile: „Noch nicht abziehbar: 19,50 € zu 7,8 %, erst mit Bestätigung nach § 24 UStG.“ Bestätige nur den Satz, der für den Umsatz gilt: Weist der Land- oder Forstwirt mehr aus, schuldet er den Mehrbetrag nach § 14c UStG, und abziehbar ist der nicht ([UStAE 24.9](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/VI-Sonderregelungen/Paragraf-24/inhalt.html) Satz 3, [UStAE 15.2](https://usth.bundesfinanzministerium.de/usth/2024/A-Umsatzsteuergesetz/IV-Steuer-und-Vorsteuer/Paragraf-15/inhalt.html) Abs. 1 Satz 2). Ohne ihn steht der Grund unter „Vor dem Buchen“. Ausländische Umsatzsteuer, etwa 20 % aus Österreich, ist keine Vorsteuer (UStAE 15.2 Abs. 1 Satz 3): Dort wählst du 0 % und lässt die Steuer im Aufwand; erstatten lässt sie sich höchstens im Vergütungsverfahren ([§ 18 Abs. 9 UStG](https://www.gesetze-im-internet.de/ustg_1980/__18.html)). Ohne Vorsteuerabzug, etwa als Kleinunternehmer, braucht es den Haken nicht: Haben bucht brutto als Aufwand wie bei jedem Satz.

Die Vorsteuer zum eigenen Satz geht auf **Abziehbare Vorsteuer** (SKR03 1570, SKR04 1400) mit dem Steuerschlüssel `VStAndere` und zählt in Kz 66 wie 19 % und 7 %, bei Ist- und Soll-Versteuerung, auch mit Gutschriften, Skonto, Teilzahlungen und einem Leistungsdatum nach dem Belegdatum. In der Anlage EÜR steht sie als Vorsteuer. Im DATEV-Export steht sie ohne BU-Schlüssel auf diesem Konto, denn es hat keine Steuerautomatik. Ein Satz, den Haben zu einer anderen Zeit als Vorgabe kennt, etwa 16 % nach 2020 oder 19 % im zweiten Halbjahr 2020, braucht außerhalb seiner Zeit ebenso die Bestätigung, bucht aber mit dem Schlüssel dieses Satzes; auch das zählt in Kz 66.

Grenzen:

- Je Beleg höchstens ein eigener Satz.
- Nicht bei § 13b, innergemeinschaftlichem Erwerb, Fremdwährung oder Einfuhrumsatzsteuer. Bei § 13b und beim Erwerb bleiben die Vorgaben 19 % und 7 %, auch für eine Leistung im zweiten Halbjahr 2020.
- Der Haken gilt dem Satz, für den du ihn setzt. Änderst du danach den eigenen Satz, auch durch ein neues Auslesen oder ein anderes Datum, setzt du ihn neu.
- Ausgangsrechnungen, Kassenbuch, Direktbuchung und Dauerbelege bleiben bei 19, 7 und 0 %.
- Vor dem 1. Juli 2020 bietet Haben 19 %, 7 % und 0 % an, auch für Jahre mit anderen Sätzen. Ausgangsrechnungen, Dauerbelege und Importe richten sich noch nicht nach dem Tag der Leistung ([#2171](https://github.com/Speicherstadt/haben/issues/2171)).

<a id="auf-mehrere-kategorien-aufteilen"></a>
## Mehrere Kategorien auf einem Beleg

Stehen auf einer Rechnung Dinge, die auf verschiedene Konten gehören, etwa Handelsware, Softwarelizenzen und Bürobedarf, bekommt jeder Teil eine Position mit seiner Kategorie. Der Beleg bleibt einer, mit einer Datei, einem offenen Posten und einer Zahlung. Bis zu 50 Positionen; mehrere mit derselben Kategorie und demselben Satz sind erlaubt. Ein [eigenes Konto](buchhaltung.md#eigene-konten) wählst du in der Auswahl der Kategorie.

Ein gebuchter Beleg lässt sich nicht mehr ändern: [Storniere](#stornieren-und-neu-erfassen) ihn und ändere die Positionen der Neuerfassung.

Beispiel, alles zu 19 %: 100,00 € Handelsware, 50,00 € Software und 20,00 € Bürobedarf ergeben 170,00 € netto, 32,30 € Vorsteuer und 202,30 € Zahlbetrag. Gebucht wird eine Buchung (SKR04 in Klammern):

| Konto | Soll | Haben |
| --- | ---: | ---: |
| 3200 (5200) Wareneinkauf | 100,00 | |
| 4964 (6837) Software und Lizenzen | 50,00 | |
| 4930 (6815) Bürobedarf | 20,00 | |
| 1576 (1406) Vorsteuer 19 % | 32,30 | |
| 1600 (3300) Verbindlichkeiten | | 202,30 |

**Was maßgeblich ist.** Die Beträge je Steuersatz folgen aus den Positionen: das Netto summiert, die Steuer wie unter [Beträge](#beträge). Die Voranmeldung zählt sie wie bei einer Kategorie. Stehen in einem Satz eine Leistung und eine Gutschrift, trägt die Position den Saldo: Die Gutschrift mindert das Netto ihres Satzes, und die Betragszeile dieses Satzes führt dasselbe Vorzeichen.

**Rundung.** Haben rechnet die Vorsteuer nicht je Zeile neu aus, sondern verteilt die Vorsteuer des Satzes anteilig nach Netto auf seine Zeilen und rundet kaufmännisch. Den Rundungsrest bekommt die betragsmäßig größte Zeile des Satzes (bei gleich großen die erste), wie beim Netto einer Bruttorechnung und beim Steueranteil einer Teilzahlung. So ergeben die Zeilen je Satz auf den Cent Netto und Vorsteuer des Belegs. Beispiel: 3 × 33,33 € zu 19 % mit 19,00 € Vorsteuer auf der Rechnung ergeben 6,34 €, 6,33 € und 6,33 €. Die Anteile werden beim Speichern berechnet, mit den Zeilen gespeichert und beim Buchen mit dem Beleg festgeschrieben.

**Buchung.** Je Kategorie und Steuersatz eine Aufwandszeile; zwei Zeilen mit gleicher Kategorie und gleichem Satz fasst Haben zusammen. Die Vorsteuer steht je Satz in einer Zeile, die Gegenbuchung (Verbindlichkeiten, Privateinlage, Gesellschafter oder Kasse) über den ganzen Betrag. Ohne Vorsteuerabzug gehört der Vorsteueranteil jeder Zeile zu ihrem Aufwand. Bei [anteiligem Vorsteuerabzug](#anteiliger-vorsteuerabzug) steht der nicht abziehbare Teil je Kategorie als eigene Aufwandszeile mit `keineVSt` daneben, getrennt von Zeilen zu 0 % oder ohne Abzug derselben Kategorie. Gutschriften gibst du mit negativen Zeilen ein; Plus und Minus in einem Satz gemischt nimmt Haben nicht an.

**Zahlung, EÜR, DATEV.** Der Beleg steht einmal in den offenen Posten und im Bankabgleich, mit dem ganzen Betrag; Teilzahlungen und Skonto ordnest du ihm wie jedem Beleg zu. In der [EÜR](auswertungen.md) zählt jede Zahlung anteilig je Zeile in deren Kategorie; die Vorsteuer einer Teilzahlung ist dieselbe wie ohne Aufteilung, alle Zahlungen zusammen ergeben genau die Zeilen. Der DATEV-Export zerlegt die eine Buchung wie jede andere in Buchungssätze, je Aufwandskonto einer gegen die Verbindlichkeiten.

**Storno und Neuerfassung.** Ein [Storno](#stornieren-und-neu-erfassen) bucht die ganze Buchung mit allen Zeilen zurück; **Neu erfassen** übernimmt die Positionen in den neuen Entwurf.

**Mit § 13b.** Ein Beleg mit [§ 13b](belege-ausland.md#reverse-charge-als-leistungsempfänger--13b) aus dem EU-Ausland, dem Drittland oder als Bauleistung im Inland kann ebenso mehrere Kategorien haben, etwa die monatliche Sammelrechnung eines Zahlungsdienstleisters mit Transaktionsgebühren, Zahlungsabwicklung, Einstellgebühren und Werbung. § 13b gilt dann für den ganzen Beleg. Gebucht wird der Aufwand je Zeile mit dem Steuerschlüssel RC13bEU, RC13bDrittland bzw. RC13bInland auf das Konto ihrer Kategorie; Umsatzsteuer und Vorsteuer nach § 13b stehen wie ohne Aufteilung je Steuersatz einmal in der Buchung, mit der Steuer des Belegs. Beispiel, alles zu 19 % aus dem EU-Ausland: 120,00 € Transaktionsgebühren, 60,00 € Zahlungsabwicklung, 20,00 € Einstellgebühren und 50,00 € Werbung ergeben 250,00 € netto, 47,50 € Steuer nach § 13b und 250,00 € Zahlbetrag (SKR04 in Klammern):

| Konto | Soll | Haben |
| --- | ---: | ---: |
| 4970 (6855) Kontoführung und Gebühren | 120,00 | |
| 3100 (5900) Fremdleistungen | 60,00 | |
| 4900 (6300) Sonstiger Aufwand | 20,00 | |
| 4600 (6600) Werbung | 50,00 | |
| 1577 (1407) Vorsteuer nach § 13b | 47,50 | |
| 1787 (3837) Umsatzsteuer nach § 13b | | 47,50 |
| 1600 (3300) Verbindlichkeiten | | 250,00 |

Ohne Vorsteuerabzug (etwa als Kleinunternehmer oder mit steuerfreien Umsätzen: die Steuer nach § 13b schuldest du trotzdem) fehlt die Vorsteuerzeile, und neben jedem Netto steht auf demselben Konto sein Anteil an der Steuer als Aufwand (Steuerschlüssel `keineVSt`), im Beispiel 22,80 €, 11,40 €, 3,80 € und 9,50 €; zusammen genau Netto und Steuer des Belegs. So trägt das Journal die Bemessungsgrundlage (Kz 46 bzw. 84) netto, wie die Voranmeldung. Die Voranmeldung (Kz 46/47 bzw. 84/85 und 67) kommt wie ohne Aufteilung aus den Beträgen je Satz. In der [EÜR](auswertungen.md) zählt die Zahlung je Zeile mit ihrem Netto; die Summe ist dieselbe wie ohne Aufteilung, denn gezahlt ist nur netto, und die Steuer nach § 13b geht mit der Voranmeldung ans Finanzamt. Wie ohne Aufteilung gilt § 13b nicht für Wareneinkäufe und nur zu 19 % oder 7 %. Die Gebühren im Konto des Dienstleisters ordnest du dem aufgeteilten Beleg wie jedem anderen mit [Alle offenen Gebühren … diesem Beleg zuordnen](bank-zahlungsdienstleister.md) zu.

**Noch nicht mit mehreren Kategorien:** innergemeinschaftlicher Erwerb, Fremdwährung und Anlagegüter. Haben lehnt das Buchen dann mit Grund ab („Innergemeinschaftlicher Erwerb mit Aufteilung wird nicht unterstützt“ usw.); solche Teile erfasst du als eigenen Beleg; einer nur mit **Privatentnahme** lässt sich auch dann buchen. Bei innergemeinschaftlichem Erwerb und Fremdwährung steht das neben **Position hinzufügen**. Positionen, die alle dieselbe Kategorie und dasselbe eigene Konto tragen, bucht Haben wie einen Beleg mit dieser Kategorie, und Liste und `belege.csv` zeigen diese Kategorie ([Entscheidung](adr/belege-positionen.md)).

## Privatanteil

Den Privatanteil gibt es nur im Einzelunternehmen; bei einer GmbH oder UG fehlt er (siehe [Rechtsform](einrichtung.md#rechtsform-einzelunternehmen-gmbh-oder-ug)). Wird etwas auch privat genutzt, etwa der Handy- oder Internetvertrag, wählst du im Menü **⋯** der Position **Privatanteil abspalten** (nicht bei Anlagen und Einfuhrumsatzsteuer). Darunter steht dann die Zeile **davon privat** mit dem Prozentsatz (eingegeben als ganze Zahl von 1 bis 99; ganz privat wählst du stattdessen die Kategorie **Privatentnahme**), dem privaten Betrag und dem, was betrieblich bleibt; das Kreuz entfernt sie wieder. Eingeben kannst du den Prozentsatz oder den Betrag, brutto oder netto wie die Positionen; es gilt das Feld, das du zuletzt geändert hast. Jede Position hat höchstens einen Privatanteil, sein Satz ist der der Position. Nur der betriebliche Teil wird Ausgabe und Vorsteuer, der private Teil ist eine Entnahme:

```
4920 Telefon             32,00
1576 Vorsteuer 19 %       6,08
1800 Privatentnahmen      9,52   an  1600 Verbindlichkeiten   47,60
```

[Ohne Vorsteuerabzug](#ohne-vorsteuerabzug) wird der betriebliche Teil samt Steuer Ausgabe, im Beispiel 38,08 €.

Vorgaben je Kategorie stellst du in den [Einstellungen](einrichtung.md#privatanteile) ein (Telefon, Internet). Wählst du eine solche Kategorie, schlägt Haben den Anteil unter der Position vor („Telefon nutzt man oft auch privat, laut Firmendaten zu 40 %.“): **Privatanteil 40 %** legt die Zeile an, **Nur betrieblich** blendet den Vorschlag für diese Position aus. Beim Auslesen gilt die Vorgabe gleich, für jede erkannte Zeile einzeln.

Gespeichert wird der Privatanteil als Position **Privatentnahme** mit dem privaten Teil von Netto und Steuer und einem Verweis auf ihre Position, ohne Prozentsatz ([Entscheidung](adr/belege-positionen.md)); beim Öffnen rechnet Haben den Prozentsatz daraus zurück. Ein eingegebener Betrag wird so gespeichert; seine Steuer ist sein kaufmännisch gerundeter Anteil an der Steuer der Position, und das Prozentfeld zeigt, was er ergibt, mit zwei Stellen, wenn es kein ganzer Prozentsatz ist (15,00 € von 34,99 € sind 42,87 %). Er bleibt, auch wenn du Betrag oder Satz der Position änderst (seine Steuer folgt der Position), bis du einen Prozentsatz einträgst. Der Betrag liegt zwischen 0 und dem der Position, bei einer Gutschrift beide mit Minus. Eine gespeicherte Entnahme ohne ganzen Prozentsatz öffnet ebenso als Betrag. Eine Entnahme ohne Verweis bleibt eine eigene Position **Privatentnahme**, auch eine aus der Auslesung vor dem Verweis. Ein offener Beleg mit 100 % aus früherer Zeit (Position zu 0,00 € und alles als Entnahme) öffnet als eine Position **Privatentnahme**, ohne eigenes Konto und Kostenstelle. Gerundet werden der Anteil am Brutto und der Anteil an der Steuer je kaufmännisch, das Netto der Entnahme ist der Rest ([Entscheidung](adr/privatanteil-rundung.md)). 40 % von 34,99 € mit 5,59 € Steuer sind 14,00 € Entnahme mit 2,24 € Steuer; abziehbar bleiben 3,35 €. Festgeschriebene Belege mit Privatanteil am Beleg rechnen weiter wie gebucht. Bei Anlagegütern gibt es keinen Privatanteil; für Firmenwagen gilt die [Listenpreismethode](anlagen.md#private-nutzung-von-firmenwagen).

## Belege aus dem Ausland

<a id="reverse-charge-als-leistungsempfänger--13b"></a><a id="innergemeinschaftlicher-erwerb--1a-ustg"></a><a id="einfuhrumsatzsteuer"></a><a id="fremdwährung"></a>Reverse Charge nach § 13b (auch für Bauleistungen im Inland), innergemeinschaftlicher Erwerb, Einfuhrumsatzsteuer und Fremdwährung stehen unter [Belege aus dem Ausland](belege-ausland.md).

## Bezahlen

<a id="bezahlung"></a><a id="überweisen-sepa-datei"></a><a id="abweichende-iban-in-der-e-rechnung"></a><a id="skonto"></a><a id="vermerk-am-beleg"></a><a id="die-datei"></a><a id="verrechnen-ohne-zahlung"></a>Bezahlung über Geschäftskonto, privat oder Kasse, Überweisen per SEPA-Datei oder GiroCode und Verrechnen ohne Zahlung stehen unter [Belege bezahlen](belege-bezahlen.md).

## Buchen

Vor dem Buchen müssen Lieferant, Belegdatum und in jeder Position eine Kategorie gesetzt sein und mindestens ein Betrag eingetragen sein; steht ein Gesamt laut Beleg da, müssen die Positionen es ergeben (siehe [Beträge](#beträge)); bei einer Fremdwährung auch der Umrechnungskurs. Fehlt etwas, steht oberhalb der Knöpfe „Vor dem Buchen: …“. Der Hinweis bleibt auch stehen, während du Änderungen eingibst; dann nennt er den Stand der letzten Speicherung.

**Mögliche Dublette:** Gibt es schon einen anderen, nicht stornierten Beleg desselben Lieferanten mit derselben Rechnungsnummer, steht über den Knöpfen unter dem Formular ein Hinweis mit Datum, Betrag, Stand („gebucht“ oder „noch nicht gebucht“) und Link zu jedem solchen Beleg, auch im Dialog **Beleg buchen?**. Speichern und Buchen bleiben möglich: Eine Rechnungsnummer darf ein Lieferant nur einmal vergeben ([§ 14 Abs. 4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html)), aber nicht jeder hält sich daran. Ist es dieselbe Rechnung, buchst du sie nur einmal; sonst stünde die Ausgabe doppelt in den Büchern, mit Vorsteuerabzug auch die Vorsteuer.

- **Derselbe Lieferant:** derselbe Kontakt, dieselbe USt-IdNr. (ohne Leerzeichen und Groß- und Kleinschreibung) oder derselbe Name, wie bei den [Vorschlägen aus früheren Belegen](#vorschläge-aus-früheren-belegen).
- **Dieselbe Nummer:** ohne Groß- und Kleinschreibung und ohne Leerzeichen („RE 4711“ = „re4711“).
- **Wann:** beim Öffnen, also auch nach dem Auslesen einer E-Rechnung oder mit der KI, und kurz nach jeder Eingabe in Lieferant oder Rechnungsnummer, schon vor dem Speichern.
- **Keine Dublette:** ein Beleg ohne Rechnungsnummer, die Belege desselben [Dauerbelegs](#dauerbelege) (sie tragen jeden Monat die Vertrags- oder Kundennummer), eine Gutschrift zu einer Rechnung mit derselben Nummer und ein stornierter Beleg, auch am stornierten Beleg selbst.

Beim Buchen legt Haben einen Buchungssatz mit dem Belegdatum an, bei § 13b und innergemeinschaftlichem Erwerb mit dem Tag, an dem die Steuer entsteht (bar oder privat bezahlt dazu die Zahlung zum Belegdatum) ([§ 13b als Leistungsempfänger](umsatzsteuer.md#-13b-als-leistungsempfänger), [Innergemeinschaftlicher Erwerb](umsatzsteuer.md#innergemeinschaftlicher-erwerb)), schreibt ihn fest und sperrt den Beleg. Ab dann lehnen Datenbank-Trigger jede Änderung am Beleg, an seinen Beträgen und an seiner Aufteilung ab. Liegt eine über die Bank bezahlte EU-Leistung nach § 13b in einem Monat nach dem Belegmonat, bucht Haben zum Belegdatum mit geparkter Steuer und gleich eine zweite Buchung zum letzten Tag des Monats der Leistung, die sie in die Voranmeldung umbucht; liegt dieser Tag in einem späteren Jahr als der Tag des Buchens, bucht Haben sie erst an ihrem Tag ([Vorsteuer (Kz 66)](umsatzsteuer.md#vorsteuer-kz-66)). Mit **Teilleistungen je Monat** bucht Haben zum Belegdatum, spätestens zum Ende des Monats, in dem die erste Teilleistung endet, und je Monat eine Umbuchung zum Monatsende, in einem späteren Jahr ebenso erst an ihrem Tag; bar oder privat bezahlt bringt die Zahlung zum Belegdatum den Rest ([§ 13b als Leistungsempfänger](umsatzsteuer.md#-13b-als-leistungsempfänger)).

Beispiel: Softwarelizenz über 100,00 € netto zu 19 %, über das Geschäftskonto bezahlt:

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 4964 Software und Lizenzen | 6837 Software und Lizenzen | 100,00 | |
| 1576 Vorsteuer 19 % | 1406 Vorsteuer 19 % | 19,00 | |
| 1600 Verbindlichkeiten | 3300 Verbindlichkeiten | | 119,00 |

Bei privater Zahlung steht statt Verbindlichkeiten das Konto Privateinlagen (SKR03 1890, SKR04 2180) im Haben. Vorsteuer zu 7 % geht auf 1571 bzw. 1401. Bei Gutschriften tauschen Soll und Haben die Seiten.

Die Zahlung selbst buchst du im Bankabgleich: Verbindlichkeiten an Bank (siehe [bank.md](bank.md)).

<a id="als-kleinunternehmer"></a>
### Ohne Vorsteuerabzug

Ohne Vorsteuerabzug bucht Haben den Bruttobetrag auf das Aufwandskonto, ohne Vorsteuerzeile und mit dem Steuerschlüssel `keineVSt`; die Vorsteuer kommt nicht in Kz 66. Im Beispiel oben stünden 119,00 € auf 4964 bzw. 6837. Bei § 13b bleiben die Kennzahlen der geschuldeten Steuer (Kz 46/47 bzw. 84/85), nur wird sie Teil der Ausgabe statt Vorsteuer (Kz 67).

Drei Wege führen dorthin: Als Kleinunternehmer nach § 19 UStG buchst du immer so. Mit dem Haken **Ohne Vorsteuerabzug (steuerfreie Umsätze nach § 4 UStG)** in den Firmendaten gilt es als Vorgabe, etwa bei Heilbehandlung oder Unterricht. Am einzelnen Beleg gibst du dafür unter **Abziehbare Vorsteuer in %** den Wert 0 ein; die eigene Angabe geht der Firmenvorgabe vor.

Die Summen unter **Positionen** nennen die Steuer **USt**, wie der Lieferant sie ausweist, gleich ob und wie viel davon abziehbar ist; was abziehbar ist, zeigt die Vorschau unter **Weitere Angaben**.

### Anteiliger Vorsteuerabzug

Verwendest du einen Einkauf auch für Umsätze ohne Vorsteuerberechtigung, erfasst du unter **Weitere Angaben** im Feld **Abziehbare Vorsteuer in %** den **abziehbaren Anteil** zwischen 0 und 100 %, mit bis zu zwei Nachkommastellen. Der Anteil gilt für den Beleg; je Steuersatz kannst du ihn gesondert festlegen. Ohne eigene Angabe gilt die Firmenvorgabe, beim Steuersatz der Anteil des Belegs. Den wirtschaftlich passenden Schlüssel bestimmst du nach [§ 15 Abs. 2–4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html); Haben leitet ihn nicht aus deinem Umsatzverhältnis ab.

Die ausgewiesene Steuer des Originals bleibt unverändert. Beispiel ohne Privatanteil: 100,00 € netto und 19,00 € Steuer bei 50 % Abzug ergeben 9,50 € Vorsteuer, 109,50 € Aufwand und weiterhin 119,00 € Verbindlichkeit. Nicht abziehbare Steuer auf Anlagegüter gehört zu deren Anschaffungskosten ([§ 9b EStG](https://www.gesetze-im-internet.de/estg/__9b.html)).

Der [Privatanteil](#privatanteil) bleibt eine eigene Angabe. Als Kleinunternehmer ist der Vorsteuerabzug auch mit einer eigenen Prozentangabe ausgeschlossen. Bei § 13b und innergemeinschaftlichem Erwerb mindert der Abzugsanteil nur die Vorsteuer, nicht die selbst geschuldete Umsatzsteuer.

Beim Buchen hält Haben die tatsächlich angewandten Anteile fest. Voranmeldung, Journal, DATEV-Export und EÜR verwenden diese Werte; Teilzahlungen und Rücknahmen berücksichtigen die zugehörigen Cent-Rundungen. Gebuchte Altbelege ohne Prozentangabe behalten ihren gespeicherten Stand mit oder ohne Vorsteuerabzug. Eine heutige Firmenvorgabe berechnet sie nicht neu. Änderungen an gebuchten Belegen laufen über [Storno und Neuerfassung](#stornieren-und-neu-erfassen); eine Vorsteuerberichtigung nach § 15a ist damit nicht automatisiert.

### Gutschrift für schon Bezahltes

Eine Gutschrift mindert entweder ein noch offenes Entgelt (Storno, Preisnachlass vor der Zahlung) oder eines, das du
schon bezahlt hast (Guthaben aus einer Jahresabrechnung, Bonus). Der Unterschied entscheidet, **wann** die Vorsteuer
berichtigt wird, nicht die Versteuerungsart: Ist und Soll regeln nach § 20 UStG nur die Umsatzsteuer auf deine eigenen
Umsätze, der Vorsteuerabzug hängt nicht an der Zahlung. Bei einem schon bezahlten Entgelt ist die Berichtigung erst
fällig, wenn das Geld zurückkommt oder verrechnet wird (§ 17 Abs. 1 Satz 2 und 8 UStG).

Deshalb setzt du an der Gutschrift den Haken **Erstattet bereits Bezahltes**. Er steht nur an negativen Belegen, die über
die Bank bezahlt sind — nur sie lassen sich ausgleichen —, und nicht bei § 13b, innergemeinschaftlichem Erwerb oder
Einfuhrumsatzsteuer. Haben
bucht die Vorsteuerminderung dann nicht im Belegmonat auf die Vorsteuer, sondern auf ein Zwischenkonto, mit
dem Steuerschlüssel des Satzes:

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 4964 Software und Lizenzen | 6837 Software und Lizenzen | | 100,00 |
| 1548 Vorsteuer in Folgeperiode/im Folgejahr abziehbar | 1434 Vorsteuer in Folgeperiode/im Folgejahr abziehbar | | 19,00 |
| 1600 Verbindlichkeiten | 3300 Verbindlichkeiten | 119,00 | |

Das Konto steht wie „Umsatzsteuer nicht fällig“ (SKR03 1766 und 1761, SKR04 3816 und 3811) auf der Erlösseite in keiner Kennzahl: Kz 66 mindert erst
die Umbuchung beim Ausgleich. Ohne den Haken mindert die Gutschrift die Vorsteuer im Belegmonat. Den Haken setzt du ausdrücklich; Haben leitet ihn nicht aus dem Zahlungsstand ab, denn der kann sich nach
dem Belegdatum noch ändern.

Ein gemeldeter Zeitraum nimmt die Angabe nicht mehr an: Steht der Belegmonat schon in einer abgegebenen Voranmeldung
oder ist das Jahr abgeschlossen, lehnt Haben das Speichern und das Buchen ab.

Ausgeglichen wird die Gutschrift über die Bank (Erstattung), über eine [Verrechnung](belege-bezahlen.md#verrechnen-ohne-zahlung) mit
einem Beleg desselben Lieferanten oder über eine Ausbuchung wie eine Kursdifferenz. Dabei bucht Haben den Anteil vom
Zwischenkonto auf die Vorsteuer um, mit Steuerschlüssel und Bemessungsgrundlage; Kz 66 mindert sich in diesem Zeitraum:

| Konto SKR03 | Konto SKR04 | Soll | Haben |
| --- | --- | ---: | ---: |
| 1548 Vorsteuer in Folgeperiode/im Folgejahr abziehbar | 1434 Vorsteuer in Folgeperiode/im Folgejahr abziehbar | 19,00 | |
| 1576 Vorsteuer 19 % | 1406 Vorsteuer 19 % | | 19,00 |

Bei einer Teilerstattung nimmt jeder Ausgleich seinen Anteil je Steuersatz, mehrere zusammen ergeben genau die
Vorsteuer des Belegs. Ausgebuchtes **Skonto** ist die Ausnahme: Was niemand mehr erstattet, wird vom Zwischenkonto
abgeschrieben und nicht als Vorsteuer gezogen. Wird eine Zuordnung storniert, geht die Umbuchung mit zurück, gebucht am
Tag des Stornos. Der Saldo des Kontos ist ein Bestand und läuft ins nächste Jahr: Eine Gutschrift aus Dezember und die
Erstattung im Januar mindern die Voranmeldung im Januar, nicht rückwirkend im Dezember.

Was das Zwischenkonto für die Auswertungen bedeutet:

- **Voranmeldung:** Kz 66 sieht die Minderung genau im Zeitraum des Ausgleichs. Die Zeile auf 1548/1434 trägt ihren
  Steuerschlüssel, aber keine Kennzahl; die Verprobung im [Abgleich](buchhaltung.md#abgleich-im-journal) lässt beide
  Buchungen aus.
- **EÜR:** 1548/1434 ist ein Bestandskonto und ändert die EÜR nicht — weder Einnahmen noch Ausgaben. Die Vorsteuerzeile
  der EÜR folgt der Umbuchung.
- **E-Bilanz:** Das Konto steht unter den sonstigen Vermögensgegenständen aus Umsatzsteuer, mit Haben-Saldo (die
  Berichtigung ist noch nicht gezogen) unter den Verbindlichkeiten aus Umsatzsteuer — nie in einer Erfolgszeile.
- **DATEV:** Die Zeile geht mit ihrem Gegenkonto und **ohne** BU-Schlüssel raus. 1548/1434 ist wie „Umsatzsteuer nicht
  fällig“ kein Automatikkonto; ein Schlüssel 8/9 würde DATEV veranlassen, aus 19,00 € noch einmal Steuer zu rechnen.
- **Kontenrahmenwechsel:** Gebuchte Belege bleiben in ihrem Rahmen. Wird die Gutschrift erst nach dem Wechsel
  ausgeglichen, bucht die Umbuchung im neuen Rahmen (1434 an 1406) und findet den geparkten Betrag trotzdem; der Saldo
  des alten Kontos bleibt als Bestand stehen.

## Belege nacheinander prüfen

Nach einem Import liegen oft viele Belege auf „Zu prüfen“. Damit du sie ohne Umweg über die Liste abarbeitest, steht oben rechts in der Detailansicht **‹ Vorheriger**, die Position („3 von 17“) und **Nächster ›**; wird es neben dem Titel eng, nur die Pfeile **‹** und **›**. Am Handy stehen sie in einer eigenen Zeile. Die Reihenfolge ist die der Liste ohne gewählte Spalte: der zuletzt hochgeladene Beleg zuerst.

- **Nach dem Buchen:** Im Dialog springt **Buchen und weiter** zum nächsten Beleg „Zu prüfen“; am Ende der Liste geht es vorn weiter. **Buchen** bleibt beim gebuchten Beleg, etwa um ihn danach im Bankabgleich zuzuordnen. Ist keiner mehr offen, steht im Dialog nur **Buchen**; danach steht über dem Beleg „Alle Belege geprüft“ mit einem Link zur Liste.
- **Nach dem Löschen** geht es zum nächsten offenen Beleg, sonst zurück zur Liste.
- **Ungespeicherte Änderungen:** Beim Wechsel fragt Haben in einem Dialog nach; **Ohne Speichern wechseln** verwirft sie.

| Taste | Wirkung |
| --- | --- |
| `J` oder `→` | Nächster Beleg (nicht in Eingabefeldern) |
| `K` oder `←` | Vorheriger Beleg |
| `Strg+Enter` (Mac: `⌘+Enter`) | Wie ein Klick auf **Buchen**, auch aus einem Eingabefeld. Gebucht wird wie mit der Maus erst im Dialog. |
| `Esc` | Bricht die Rückfrage zum Buchen oder Löschen ab, sonst zurück zur Liste (nicht in Eingabefeldern) |

Auf dem Handy wischst du nach links zum nächsten und nach rechts zum vorigen Beleg.

Im [Bankabgleich](bank.md#zuordnen) geht es genauso: Nach dem vollständigen Zuordnen springt die Auswahl zum nächsten offenen Umsatz.

## Vorsteuer in der Voranmeldung

Die Vorsteuer eines gebuchten Belegs zählt im Monat seines **Belegdatums**, auch bei Ist-Versteuerung; Ausnahmen (Leistungsdatum nach dem Belegdatum, Gutschrift „erstattet bereits Bezahltes“) und Herleitung stehen unter [Vorsteuer (Kz 66)](umsatzsteuer.md#vorsteuer-kz-66); § 13b und innergemeinschaftlicher Erwerb zählen im Monat, in dem die Steuer entsteht ([§ 13b als Leistungsempfänger](umsatzsteuer.md#-13b-als-leistungsempfänger), [Innergemeinschaftlicher Erwerb](umsatzsteuer.md#innergemeinschaftlicher-erwerb)). Ungebuchte Belege zählen nicht, die [Vorprüfung](umsatzsteuer.md#vorprüfung) weist darauf hin. Ein Storno zählt mit umgekehrtem Vorzeichen am Datum seiner Gegenbuchung (siehe [Stornieren und neu erfassen](#stornieren-und-neu-erfassen)).

## Stornieren und neu erfassen

Ein gebuchter Beleg lässt sich nicht mehr ändern oder löschen (GoBD). Hast du dich vertippt, etwa den Bruttobetrag ins Feld **Netto** geschrieben, hebst du ihn mit **Beleg stornieren** auf und erfasst ihn richtig neu, wie bei einer Stornorechnung.

1. Den gebuchten Beleg öffnen und **Beleg stornieren** klicken. Im Dialog stehen Lieferant, Belegdatum und Betrag, die Folgen des Stornos und das Feld **Grund** (optional, z. B. „Brutto als Netto erfasst“). Gibt es Bankzuordnungen, werden sie mit Datum, Buchungstext und Betrag aufgeführt.
2. Im Dialog **Stornieren** klicken. Der Beleg zeigt danach „Storniert mit einer Gegenbuchung zum …“ mit einem Link auf die Gegenbuchung im Journal, in der Liste steht er als **Storniert**. Hinter „Im Journal:“ bleiben die Buchungen stehen, die Gegenbuchungen als „Gegenbuchung vom …“.
3. **Neu erfassen** legt einen neuen Entwurf mit derselben Datei und den Feldern des stornierten Belegs an, mit Positionen und **Teilleistungen je Monat**. Du korrigierst ihn und buchst ihn wie jeden anderen. Gibt es den Entwurf schon, führt **Zur Neuerfassung** dorthin.

Was dabei passiert:

- **Gegenbuchung im richtigen Zeitraum.** Haben bucht die Belegbuchung mit vertauschten Seiten zurück („Storno: Beleg …“). Welches Datum sie bekommt, nennt der Hinweis vor dem Stornieren:
    - **Zeitraum der Belegbuchung noch nicht gemeldet:** am Datum der Belegbuchung. Ein Erfassungsfehler, etwa der 11.03. statt des 03.11., verschiebt so keine Vorsteuer in einen Zeitraum, in den sie nicht gehört; die Voranmeldung dieses Zeitraums kommt ohne den Beleg heraus.
    - **Schon gemeldet**, also für den Monat oder das Quartal eine Voranmeldung gesendet oder ihre Abgabe vermerkt, eine Jahreserklärung des Jahres gesendet (Umsatzsteuer, Anlage EÜR, Einkommensteuer, bei einer GmbH auch E-Bilanz, Körperschaft- oder Gewerbesteuer) oder das Jahr abgeschlossen: mit heutigem Datum, frühestens am Belegdatum. Die abgegebene Voranmeldung bleibt unberührt: Die Vorsteuer des Belegs steht weiter in ihrem Zeitraum, der Storno mindert sie im laufenden (§ 17 Abs. 1 UStG).
    - Ebenso Kz 46/47 bzw. 84/85 und 67 bei § 13b. Bei Ist- und Soll-Versteuerung gleich. Eine Voranmeldung, die du außerhalb von Haben abgegeben hast (etwa noch in Lexoffice), kennt Haben nur mit [Abgabevermerk](umsatzsteuer.md#abgabe-außerhalb-von-haben-vermerken); prüfe dann das Datum im Hinweis.
- **Der Beleg bleibt, wie er ist.** Er bleibt gebucht, gesperrt und versiegelt. Den Storno hält eine eigene Zeile fest (Beleg, Gegenbuchung, Datum, Grund), die nur angehängt wird, im Änderungsprotokoll steht und ein eigenes Siegel trägt.
- **EÜR:** Ein privat oder bar bezahlter Beleg zählt am Belegdatum als Ausgabe und am Datum der Gegenbuchung mit umgekehrtem Vorzeichen; bei einer [Zahlung zum Beleg](buchhaltung-buchungssaetze.md#zahlung-zum-beleg) am Datum ihrer Gegenbuchung, nie vor dem Belegdatum. Liegt sie im Folgejahr, mindert sie die Ausgaben dort.
- **Bar aus der Kasse:** Im [Kassenbuch](kasse.md) entsteht eine Gegenzeile mit neuer Nummer und dem Betrag zurück in die Kasse; die ursprüngliche Zeile ist als storniert markiert. Gegenzeile und Gegenbuchung stehen hier immer am Tag des Stornos, weil das Kassenbuch zeitnah und in der Reihenfolge der Tage geführt wird.
- **Über das Geschäftskonto:** Bestätigte Bankzuordnungen werden gemeinsam mit dem Beleg zurückgenommen. Ein mit der Zahlung ausgebuchter Rest wie Skonto wird ebenfalls aufgehoben. Gehört eine Zuordnung zu einer Aufteilung, nennt die Rückfrage alle Teile, auch die zu weiteren Vorgängen; eine Aufteilung wird wie im Bankabgleich nur insgesamt aufgehoben. Die betroffenen Umsätze sind danach wieder offen. Andere, unabhängige Zuordnungen bleiben bestehen. Der stornierte Beleg verschwindet aus den offenen Posten und lässt sich keiner Zahlung mehr zuordnen.
- **Datum der Bankgegenbuchungen:** Ausgangspunkt ist das oben beschriebene Datum der Beleggegenbuchung. Liegt es vor dem Buchungsdatum einer bereits erfolgten Zahlung, tragen deren Bankgegenbuchungen einschließlich verknüpfter Ausbuchungen wie Skonto stattdessen den Buchungstag der Zahlung. Bank- und Beleggegenbuchung können dadurch in unterschiedliche Zeiträume fallen. Gespeicherte Voranmeldungen überschreibt Haben nicht. Prüfe die neu berechneten Steuerwerte und ob eine [berichtigte Anmeldung](umsatzsteuer.md#berichtigte-anmeldung) nötig ist.
- **Ein gemeinsamer Vorgang:** Bankgegenzeilen und Belegstorno werden nur zusammen gespeichert. Verhindert eine Sperre einen Teil, bleibt der ganze Vorgang unverändert; die Fehlermeldung steht sichtbar in der Aktionsleiste. Haben sich die Bankzuordnungen seit der Rückfrage geändert, lädst du den Beleg neu und bestätigst den aktuellen Umfang.
- **Dieselbe Datei:** Beim Hochladen nimmt Haben dieselbe Datei sonst nicht ein zweites Mal an. Die Neuerfassung nutzt sie trotzdem; lädst du die Datei danach noch einmal hoch, landest du bei der Neuerfassung. Je storniertem Beleg gibt es eine Neuerfassung; löschst du den Entwurf, lässt er sich wieder neu erfassen.

Nicht stornieren lassen sich:

| Fall | Was stattdessen |
| --- | --- |
| Es bleibt eine separate Ausbuchung ohne zugehörige Bankzuordnung offen | Erst die Ausbuchung im [Bankabgleich](bank.md) aufheben, dann stornieren. |
| Anlagegut | Die Anlage bliebe im Verzeichnis und würde weiter abgeschrieben. Erfasse den Abgang im [Anlagenverzeichnis](anlagen.md). |
| Beim Umzug als offener Posten übernommen (aus Lexware Office, sevDesk, FastBill, BuchhaltungsButler, Accountable oder über den [JSON-Eingang](belegimport.md)) | Die Vorsteuer ist im bisherigen Programm angemeldet; korrigiere den Beleg dort. |
| Das Jahr des Stornos oder der Zahlung ist abgeschlossen (GmbH, UG) | In ein abgeschlossenes Jahr bucht Haben nichts mehr; auch eine gemeinsame Rücknahme bleibt dann vollständig aus. Liegt schon die Zahlung darin, lässt sich ihre Zuordnung nicht aufheben, weil sie danach nicht neu gebucht werden könnte. Korrigiere den Vorgang stattdessen mit einer Buchung im offenen Jahr, etwa einer Stornorechnung mit Datum im offenen Jahr oder einer Direktbuchung auf die betroffene Kategorie. |
| Der Kontenrahmen wurde seit dem Buchen gewechselt | Die Kontonummern bedeuten im neuen Rahmen etwas anderes. |

## Löschen

**Löschen** gibt es nur für Belege, die noch nicht gebucht sind. Haben fragt in einem Dialog nach. Erst **Beleg löschen** löscht den Beleg, die Datei wird aus der Ablage entfernt. Nutzt das Archiv oder der Lexoffice-Umzug dieselbe Datei (gleicher Inhalt, gleicher SHA-256), bleibt sie liegen. Einen gebuchten Beleg kannst du nicht löschen und nicht ändern, nur [stornieren](#stornieren-und-neu-erfassen).

## Liste und Status

Links in jeder Zeile steht die erste Seite des Belegs als kleines Bild, bei XML-Rechnungen, HEIC und unlesbaren Dateien ein Symbol. Ein Klick auf das Bild öffnet ein Fenster mit dem Dokument, seinen Angaben und Zahlungen. „Nächster Beleg“ folgt dabei Filter, Suche und Sortierung der Liste; geändert und gebucht wird nur auf der Seite des Belegs („Zum Beleg“). Der Rest der Zeile führt ebenfalls dorthin. Am Handy öffnet das Fenster ein PDF nicht selbst, sondern über „PDF öffnen“ in einem neuen Tab.

Die Liste zeigt Datum, Lieferant mit Rechnungsnummer und Quelle (ZUGFeRD, XRechnung, KI oder Hand), Kategorie mit der Nummer ihres Kontos (bei einer Aufteilung „Aufgeteilt auf 3 Zeilen“, darunter ein [eigenes Konto](buchhaltung.md#eigene-konten), wenn der Beleg eines hat), Bruttobetrag und Status. Solange du nicht nach einer Spalte sortierst, steht der zuletzt hochgeladene Beleg oben, gebucht oder nicht, und rechts über der Liste steht hinter der Zahl der Belege „zuletzt hochgeladen zuerst“; ändert sich der Status, bleibt die Zeile, wo sie ist. Die Zahl „… zu prüfen“ in der Kopfzeile zählt die ungebuchten. Die Liste zeigt höchstens 500 Belege, bei mehr steht darunter „Angezeigt sind die ersten 500 von …“; Suche, Filter und Sortierung gelten trotzdem für alle Belege.

Über der Liste filtern **Alle**, **Zu prüfen** (alle ungebuchten Belege, auch „Wartet auf Auslesung“, „Wird ausgelesen“, „Prüfen“ und „Kein Beleg?“, mit ihrer Zahl), **Kein Beleg** (nur die ungebuchten, die laut KI keiner sind, mit ihrer Zahl; der Filter steht nur da, solange es solche gibt oder er gewählt ist) und **Gebucht** (alle gebuchten, auch „Offen“, „Teilbezahlt“, „Bezahlt“ und „Storniert“). Filter und Suche stehen als `status` und `suche` in der Adresse, so zeigen Neu laden, Zurück und ein Link dieselbe Liste; der Filter bleibt bei Sortierung und Suche erhalten. Die Suche gilt innerhalb des gewählten Filters; rechts steht, wie viele Belege passen („2 von 6 Belegen“). Findet sie nichts, nennt die Meldung den Filter, und **Filter zurücksetzen** zeigt wieder alle Belege in der gewählten Sortierung. Ohne Belege nennt die Liste den ersten Schritt: oben ablegen, zum Beispiel eine Stromrechnung, und solange kein Postfach eingerichtet ist, der Knopf **Postfach für Belege einrichten**. Unter „Zu prüfen“, „Kein Beleg“ und „Gebucht“ sagt sie, dass nichts mehr zu prüfen ist, kein Dokument als „Kein Beleg?“ markiert ist oder noch nichts gebucht wurde, ebenfalls mit **Filter zurücksetzen**.

**Zeitraum wählen** neben der Suche grenzt die Liste nach Belegdatum ein: Im Fenster wählst du das Jahr mit den Pfeilen und darin **Ganzes Jahr**, ein Quartal (**Q1** bis **Q4**) oder einen Monat, oder unten **Von** und **Bis** mit **Anzeigen**, beide Tage eingeschlossen; ein Feld allein begrenzt nur auf einer Seite. **Alle Zeiträume** hebt die Wahl auf. Ein Beleg ohne Belegdatum, etwa vor der Auslesung, zählt mit dem Tag des Hochladens. Der Zeitraum steht als `von` und `bis` in der Adresse; **Filter zurücksetzen** entfernt ihn mit.

Die Spaltenköpfe Datum, Lieferant, Kategorie, Brutto und Status sortieren die Liste, die Kategorie nach der Nummer. Der erste Klick sortiert absteigend, ein zweiter Klick auf denselben Kopf dreht die Richtung; der aktive Kopf zeigt einen Pfeil. Die Sortierung steht als `sort` und `dir` in der Adresse, lässt sich also verlinken und bleibt beim Neuladen erhalten.

| Status | Bedeutung |
| --- | --- |
| Wartet auf Auslesung | Der Beleg steht in der [Warteschlange](#warteschlange-und-grenzen) der KI-Auslesung. Das Formular ist solange gesperrt. |
| Wird ausgelesen | Die KI liest den Beleg gerade; der Punkt pulsiert. Das Formular ist solange gesperrt. Wurde der Server während der Auslesung neu gestartet, kommt der Beleg an seinem Platz in der Warteschlange wieder dran. |
| Zu prüfen | Bereit zur Prüfung, noch nicht gebucht. |
| Kein Beleg? | Laut KI kein Beleg, noch nicht gebucht; dahinter „laut KI“. Siehe [Anhänge, die kein Beleg sind](#anhänge-die-kein-beleg-sind). |
| Prüfen | Die Auslesung ist fehlgeschlagen; der Grund steht am Beleg. |
| Gebucht | Festgeschrieben, bar oder privat bezahlt (mit dem Buchen erledigt). Im Kopf der Belegseite, in der Schnellsuche und am Kontakt heißt jeder gebuchte, nicht stornierte Beleg so. |
| Offen | Gebucht, über das Geschäftskonto zu bezahlen, noch keine Zahlung zugeordnet; dahinter „fällig …“, wenn der Beleg eine Fälligkeit hat. |
| Teilbezahlt | Gebucht, ein Teil ist im [Bankabgleich](bank.md) zugeordnet oder ausgebucht oder am Beleg [verrechnet](belege-bezahlen.md#verrechnen-ohne-zahlung); dahinter „100,00 € von 238,00 €“. |
| Bezahlt | Gebucht und ganz bezahlt, auch mit ausgebuchtem Skonto oder verrechnet; dahinter der Tag der letzten Zahlung, Ausbuchung oder Verrechnung. Die einzelnen Zahlungen stehen am Beleg unter **Zahlungen** ([Belege bezahlen](belege-bezahlen.md#bezahlung)). |
| Storniert | Gebucht und per Gegenbuchung aufgehoben, siehe [Stornieren und neu erfassen](#stornieren-und-neu-erfassen). |

Mit **Original herunterladen** im Menü **⋯** bekommst du die Datei so zurück, wie du sie hochgeladen hast. Für XML und HEIC zeigt Haben keine Vorschau, sondern einen Link zum Öffnen der Datei.

## Grenzen

- Fremdwährung: Die Zahlung kennt Haben für den Kurs nicht. Wird vor der Leistung gezahlt, nennt § 16 Abs. 6 UStG den Monat der Zahlung; Haben nimmt den Monat der Leistung oder, wenn sie nach dem Belegdatum liegt, den Belegmonat. Liegt die Leistung nach dem Belegdatum und wird erst danach gezahlt, nimmt Haben ebenfalls den Belegmonat statt des Leistungsmonats. Beim innergemeinschaftlichen Erwerb nennt § 16 Abs. 6 UStG keinen eigenen Monat; Haben nimmt den Monat, in dem die Erwerbsteuer entsteht. Siehe [Fremdwährung](belege-ausland.md#fremdwährung).
- § 13b und innergemeinschaftlicher Erwerb, bar oder privat bezahlt, mit [DATEV-Personenkonten](auswertungen.md#personenkonten) und ohne Lieferanten aus den Kontakten: zählen nach Belegdatum, auch wenn die Steuer früher entstanden ist ([Zahlung zum Beleg](buchhaltung-buchungssaetze.md#zahlung-zum-beleg)).
- Die Vorgaben am Tag der Leistung und höchstens ein [eigener Steuersatz](#eigener-steuersatz) bis 25 %, je Satz eine Zeile.
- Mehrere Kategorien auf einem Beleg nur auf die festen Kategorien, nicht auf frei gewählte Sachkonten, und nur in Euro mit deutscher Umsatzsteuer oder § 13b (EU, Drittland und Bauleistung im Inland): nicht mit innergemeinschaftlichem Erwerb, Fremdwährung oder Anlagegut. Die Steuerbehandlung gilt für den ganzen Beleg, nicht je Position.
- Teilleistungen je Monat bei § 13b nur für EU-Leistungen in Euro und nicht an einer Gutschrift, nur für ganze Monate ab **Leistung von**, gleichmäßig verteilt, höchstens 60 Teilleistungen. Andere Teilleistungen erfasst du je Teilleistung als eigenen Beleg. In einer Bilanz (GmbH, UG) stehen Aufwand und Verbindlichkeit spätestens zum Ende des Monats, in dem die erste Teilleistung endet; liegt der im alten Jahr, ganz im alten Jahr.
- Zahlung vor der Leistung bei § 13b aus dem Drittland, bei einer Bauleistung im Inland oder bei einer EU-Leistung im oder vor dem Belegmonat ohne **Teilleistungen je Monat**: Die Steuer entsteht insoweit schon mit Ablauf des Monats der Zahlung (§ 13b Abs. 4 Satz 2 UStG); Haben bucht zu dem Tag, an dem sie ohne die Zahlung entstünde.
- Gutschrift nach § 13b zu einer EU-Leistung, die noch nicht ausgeführt ist: Die Steuer entsteht erst mit Ablauf des Monats der Leistung, aus dem geminderten Entgelt (§ 13b Abs. 1 UStG; § 17 Abs. 1 UStG berichtigt nur eine schon entstandene Steuer). Haben mindert Kz 46/47 schon im Monat der Gutschrift und meldet die Steuer der Rechnung mit ihrer Umbuchung voll. [Verrechnest](belege-bezahlen.md#verrechnen-ohne-zahlung) du die Gutschrift im Monat ihres Datums mit der Rechnung, heben sich beide in diesem Monat auf, und mit der Ausführung kommt nur der Rest. Bei vollem Vorsteuerabzug ändert sich die Zahllast ohnehin nicht (Kz 47 = Kz 67).
- § 13b Abs. 3 UStG (Dauerleistung über mehr als ein Jahr ohne Teilentgelte: Steuer spätestens mit Ablauf jedes Kalenderjahres) rechnet Haben nicht; bei einer EU-Leistung kommt die Steuer mit Ablauf des Monats, in dem der Leistungszeitraum endet, bei Zahlung über die Bank vorher mit der Zahlung.
- § 13b nur für sonstige Leistungen ausländischer Unternehmer (Kz 46/47 und 84/85) und für Bauleistungen von Unternehmern im Inland (Kz 84/85), nicht für Gebäudereinigung, Gold, Metalle oder Mobilfunkgeräte, und nicht bei Anlagegütern. Waren aus dem EU-Ausland sind ein [innergemeinschaftlicher Erwerb](belege-ausland.md#innergemeinschaftlicher-erwerb--1a-ustg); einen Beleg der Kategorie „Wareneinkauf (Handelsware)“ mit § 13b bucht Haben nicht.
- Innergemeinschaftlicher Erwerb nur steuerpflichtig zu 19 % oder 7 % (Kz 89/93 und 61). Nicht unterstützt: steuerfreie Erwerbe (§ 4b UStG, Kz 91), Erwerbe zu anderen Sätzen (Kz 95/98), neue Fahrzeuge ohne USt-IdNr. des Lieferanten, Erwerbe als Kleinunternehmer oder mit nur steuerfreien Umsätzen (Erwerbsschwelle, § 1a Abs. 3 UStG), Erwerbe einer Anlage ohne vollständigen Vorsteuerabzug (auch bei Teilabzug nur eines Steuersatzes), Dreiecksgeschäfte als letzter Abnehmer (§ 25b UStG), Aufteilung auf mehrere Kategorien und erhaltenes Skonto. Die Einfuhr aus dem Drittland ist kein Erwerb; die Einfuhrumsatzsteuer erfasst du mit dem Bescheid des Zolls (siehe [Einfuhrumsatzsteuer](belege-ausland.md#einfuhrumsatzsteuer)).
- Die Kategorie Hardware ist für geringwertige Wirtschaftsgüter gedacht; was über mehrere Jahre abgeschrieben wird, buchst du als **Anlagegut** (siehe [Anlagen und AfA](anlagen.md)).
- HEIC-Fotos werden abgelegt, aber weder in der Vorschau angezeigt noch von der KI gelesen.
- Dauerbelege nur für Ausgaben in Euro mit festen Beträgen, ohne § 13b, innergemeinschaftlichen Erwerb, Aufteilung auf mehrere Kategorien, Privatanteil oder Anlagegut. Einen Privatanteil tragen nur Vorlagen, die das Update umgestellt hat.
