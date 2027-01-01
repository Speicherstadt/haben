---
title: "Beleg prüfen: Vorschau, Lieferant, Angaben"
description: >-
  Beleg neben dem Formular ansehen, Werte im PDF finden, Lieferant wählen, Angaben prüfen und viele Belege
  nacheinander abarbeiten.
---

# Beleg prüfen

Der Beleg steht neben dem Formular, wenn das Fenster breit genug ist; sonst öffnet ihn **Vorschau** im Seitenkopf, am Handy **Beleg** in der Leiste unten.

## Datum prüfen

Haben fragt beim Buchen nach, wenn das Belegdatum mehr als zwölf Monate zurückliegt, mehr als 31 Tage in der Zukunft liegt oder vor dem Beginn der Bücher liegt.

Unter **Zu prüfen** tragen solche Belege den Hinweis **Datum prüfen**. Auch bei Belegen aus dem Postfach oder der REST-API steht der Hinweis am Beleg. Vergleiche den ausgeschriebenen Tag mit dem Original. Stimmt er, bestätige die Buchung im Dialog. Sonst brich ab und ändere das Belegdatum. Wartet der Beleg nach der Freigabe auf den Umrechnungskurs, erscheint die Rückfrage erst wieder, wenn du den Beleg änderst.

## Schritt für Schritt

1. **Beleg ablegen:** [hochladen](belege-hochladen.md).
2. Den Beleg in der Liste öffnen. Ist er aus einer E-Rechnung oder von der KI vorbefüllt, steht neben **Belegdaten**, woher und wann, etwa „mit KI ausgelesen am 05.11.“.
3. Unter **Belegdaten** **Lieferant**, **Rechnungsnummer**, **Belegdatum**, **Leistung** (von und bis, leer gilt das Belegdatum), **Fällig am**, [**Bezahlung**](belege-bezahlen.md#bezahlung) und **Umsatzsteuer** prüfen oder eintragen.
    - Liegt die Leistung nach dem Belegdatum, zählt die Vorsteuer eines über die Bank bezahlten Belegs erst später ([Vorsteuer (Kz 66)](umsatzsteuer-vorsteuer.md#vorsteuer-kz-66)).
4. Unter **Positionen** je Position **Kategorie**, Betrag und **Satz** prüfen oder eintragen, dazu wahlweise eine **Beschreibung** (siehe [Beträge](belege-betraege.md)).
    - Die **Kategorie** findest du beim Tippen über Nummer, Name oder Gruppe, auch ohne Umlaute („burobedarf“ findet Bürobedarf).
    - Gehören Teile der Rechnung in verschiedene Kategorien, bekommt jeder Teil seine Position (siehe [Mehrere Kategorien auf einem Beleg](belege-kategorien.md#mehrere-kategorien-auf-einem-beleg)).
    - Darunter klappst du Seltenes auf: Unter **Steuer und Währung** liegen **USt-IdNr. des Lieferanten**, **Teilleistungen je Monat** (§ 13b), **Währung** und der [abziehbare Anteil der Vorsteuer](belege-buchen.md#anteiliger-vorsteuerabzug). Der Abschnitt klappt von selbst auf, wenn eines davon gebraucht wird. Unter **Notiz** steht dein eigener Text zum Beleg.
5. **Buchen**, dann im Dialog **Buchen und weiter** oder **Buchen** (siehe [Belege nacheinander prüfen](#belege-nacheinander-prüfen)). Ungespeicherte Änderungen werden vorher gespeichert. Danach steht am Beleg „Gebucht …“ mit Links auf seine Buchungen im [Journal](buchhaltung-buchungen.md).

**Speichern** und **Buchen** stehen im Seitenkopf, am Handy in der Leiste unten.

- **Zwischenstand:** Mit **Speichern** sicherst du, ohne zu buchen.
- **Fehlt etwas,** springt Haben zum ersten Feld, das es braucht.
- **Parallel geändert:** Hat ein anderer Tab oder ein Programm über die API den Beleg inzwischen geändert und hat dein Formular keine ungespeicherten Änderungen, bucht Haben nicht und bittet dich, die Seite neu zu laden.
- **Menü ⋯** hinter **Buchen:** **Zur Anlage** (bei [mehreren Anlagegütern](anlagen-beleg.md#mehrere-anlagegüter-auf-einer-rechnung) je eines mit Namen), **Original herunterladen**, **Beleg duplizieren**, **Mit KI neu auslesen** und **Löschen**.

## Lieferant wählen

Den **Lieferanten** wählst du so:

- **Aus den Kontakten** (Rolle **Lieferant**): Haben übernimmt Name und USt-IdNr. Der Stift im Feld öffnet den Kontakt. Gebuchte Belege stehen dann auch am [Kontakt](kontakte-rechnungen.md#rechnungen-und-belege-am-kontakt).
- **Neu anlegen:** unten in der Liste „… als neuen Lieferanten anlegen“. Der Dialog übernimmt Name und USt-IdNr. vom Beleg.
    - Bei einer E-Rechnung auch Anschrift und E-Mail, bei der KI-Auslesung dieselben Angaben, wenn der Beleg sie nennt.
    - Er weist auf einen vorhandenen Kontakt mit derselben USt-IdNr. hin.
- **Frei eintippen,** ohne Kontakt.

> [!WARNING]
> Prüfe eine IBAN vom Beleg beim Lieferanten über einen bekannten Weg, bevor du sie übernimmst. Eine ausgetauschte IBAN in einer Rechnung ist ein bekanntes Muster für Betrug (abweichende IBAN [in der E-Rechnung](belege-iban.md#abweichende-iban-in-der-e-rechnung) und [auf PDF oder Foto](belege-iban.md#abweichende-iban-auf-pdf-oder-foto)).

Kann Haben die gespeicherten Lieferantenangaben nicht lesen, kannst du den neuen Kontakt von Hand ausfüllen. Einen bestehenden Kontakt ändert der Beleg nie.

Eine IBAN vom Beleg (aus der E-Rechnung, der KI-Auslesung oder dem GiroCode) steht nur als **Vorschlag** unter dem Feld IBAN, mit Herkunft und ob die Prüfziffer stimmt. Ins Feld kommt sie erst mit **IBAN übernehmen**.

## Vorschau und Ansicht

- **Breite:** Am Griff zwischen Beleg und Formular ziehst du den Beleg breiter oder schmaler, ein Doppelklick darauf stellt die Breite ab Werk wieder her. Haben merkt sich die Breite in diesem Browser.
- **Leiste über den Seiten:** Dort wählst du die Seite, zoomst und drehst die Ansicht.
    - Im vergrößerten Beleg am Desktop zeigst du auch die ganze Seite.
    - Im vergrößerten Beleg und am Handy suchst du im Text des PDF (**Im Beleg suchen**, Enter geht zum nächsten Treffer) und druckst.
    - Ist die Leiste zu schmal, etwa am Handy, stehen die letzten Knöpfe hinter **Mehr** am Ende.
- **Original:** **Öffnen** rechts in der Leiste zeigt es im eigenen Tab, herunterladen kannst du es im Menü **⋯**.
- **Seite oder Datei fehlt:** Lädt eine PDF-Seite nicht, kannst du sie auf dem Blatt mit **Erneut versuchen** neu laden. Zeigt Haben eine Datei gar nicht an, etwa ein PDF mit Passwort, nennt es den Grund und bietet **Datei herunterladen** an.
- **Text:** In einem PDF lässt er sich markieren und kopieren; ein Scan oder Foto hat keinen Text, Haben erkennt dort keinen (keine OCR).

## Wort aus dem Beleg übernehmen

Ein angeklicktes Wort trägt Haben in ein Feld des Formulars.

- **Feld wählen:** unter der Leiste über den Seiten in **Wort übernehmen in** (**Rechnungssteller**, Nummer, Datum, Gesamt oder die Steuer eines Satzes). Eine Zeile darunter sagt, ob es gepasst hat.
- **Wann:** solange der Beleg bearbeitet werden darf; die Steuerberatung und gebuchte Belege sehen keine Wahl.
- **Tastatur:** Von der Wahl mit zweimal `Tab` auf ein Wort der gezeigten Seite, mit den Pfeiltasten zu den anderen, auch auf den nächsten Seiten, mit `Enter` übernehmen.

<a id="seitenansicht-im-archiv"></a>Unter **Archiv › Belege** und **Archiv › Auftragsdokumente** zeigt Haben PDFs und Bilder in derselben Ansicht wie einen Beleg, nur ohne Wort übernehmen und Fundstellen. Du kannst zoomen, die Ansicht drehen, in PDFs suchen und Text kopieren. Der Downloadlink im Seitenkopf liefert die Originaldatei auch dann, wenn die Vorschau sie nicht öffnen kann. Trägt ein Beleg dort eine E-Rechnung, als XML oder im PDF, stehen [ihre Angaben](belege-e-rechnung.md#e-rechnung-ansehen) an erster Stelle.

## Werte im Beleg finden

Haben umrahmt im PDF jeden gespeicherten Wert, den es dort findet: Lieferant, Rechnungsnummer, Belegdatum, Leistung, Fällig am, USt-IdNr., die Positionen mit Beschreibung und Betrag, die Steuer je Satz und das Gesamt. Box und Feld tragen dieselbe Nummer.

- Zeigst du auf ein Feld oder eine Nummer, hebt Haben beide hervor.
- Klickst du in ein Feld, rollt seine Box ins Bild; ein Klick auf die Nummer an der Box springt ins Feld, auch in **Steuer und Währung**. Liegt der Beleg über dem Formular, schließt er sich dabei.
- Am Handy und im vergrößerten Beleg stehen unter dem Beleg die gefundenen Werte als Knöpfe (ein Klick rollt zur Box) und die Einträge mit „!“ als Hinweiszeilen.
- Das Auge rechts in der Leiste über den Seiten blendet die Boxen aus und wieder ein. Haben merkt sich die Wahl auf diesem Gerät, auch für die nächsten Belege.

Gesucht wird im Text des PDF, so wie der Wert im Feld steht, ein Datum auch als „30. September 2025“ oder „30.09.25“, ein Betrag mit und ohne Tausenderpunkt. Nach dem Speichern sucht Haben neu. Scans, Fotos und Seiten nach der zehnten bekommen keine Boxen.

**Warnzeichen „!“:** Bei einem ausgelesenen Beleg (E-Rechnung oder KI) steht es in Warnfarbe, wenn der Wert im Text fehlt, etwa nach einem Lesefehler; prüfe ihn dann besonders. Überlange Namen und Nummern einer E-Rechnung kürzt Haben auf die Länge der Felder und nennt sie im Hinweis.

- **Wo:** an Rechnungsnummer, Belegdatum, USt-IdNr. sowie an so ausgelesener Steuer oder Gesamt.
- **Nicht** bei Lieferant und Positionen: Der Kontaktname weicht oft vom Briefkopf ab, und Positionen teilst du auch selbst auf.

## Belege nacheinander prüfen

Nach einem Import liegen oft viele Belege auf „Zu prüfen“. Oben rechts in der Detailansicht stehen **‹ Vorheriger**, die Position („3 von 17“) und **Nächster ›**. Die Reihenfolge ist die der Liste ohne gewählte Spalte: der zuletzt hochgeladene Beleg zuerst.

- **Nach dem Buchen:** Im Dialog springt **Buchen und weiter** zum nächsten Beleg „Zu prüfen“. **Buchen** bleibt beim gebuchten Beleg, etwa um ihn danach im Bankabgleich zuzuordnen. Ist keiner mehr offen, steht über dem Beleg „Alle Belege geprüft“.
- **Nach dem Löschen** geht es zum nächsten offenen Beleg, sonst zurück zur Liste.
- **Ungespeicherte Änderungen:** Beim Wechsel zu einem anderen Beleg oder zurück zur Liste fragt Haben nach; **Ohne Speichern wechseln** verwirft sie.
    - Über die Navigation, mit „Zurück“ im Browser und über die Schnellsuche fragt es wie sonst [bei ungespeicherten Änderungen](rechnungen-entwurf.md#ungespeicherte-änderungen); dort heißt der Knopf **Ohne Speichern verlassen**.
    - Nach dem Speichern, Buchen oder Löschen fragt es nicht.

| Taste | Wirkung |
| --- | --- |
| `J` oder `→` | Nächster Beleg (nicht in Eingabefeldern) |
| `K` oder `←` | Vorheriger Beleg |
| `Strg+Enter` (Mac: `⌘+Enter`) | Wie ein Klick auf **Buchen**, auch aus einem Eingabefeld. Gebucht wird wie mit der Maus erst im Dialog. |
| `Esc` | Bricht die Rückfrage zum Buchen oder Löschen ab, sonst zurück zur Liste (nicht in Eingabefeldern) |

Auf dem Handy wischst du nach links zum nächsten und nach rechts zum vorigen Beleg. Im [Bankabgleich](bank-zuordnen.md) geht es genauso: Nach dem vollständigen Zuordnen springt die Auswahl zum nächsten offenen Umsatz.
