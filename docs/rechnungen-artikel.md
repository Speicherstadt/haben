---
title: "Artikelkatalog, Pflichtfelder und Einheiten"
description: >-
  Häufige Positionen als Artikel speichern, mit Bild, Rabatt je Kunde und Pflichtfeld wie Seriennummer, dazu eigene Einheiten für die E-Rechnung.
---

# Artikel und Einheiten

Was hier steht, gilt für [Rechnungen](rechnungen.md) und [Angebote](angebote.md).

## Artikelkatalog

Unter **Artikel** (Bereich Verkauf) legst du Positionen an, die du oft brauchst: Stundensatz, Tagessatz, Wartungspauschale. Den Menüpunkt **Artikel** blendest du unter [Einstellungen › Bereiche](einrichtung-fragen.md#bereiche-ausblenden) ein oder aus.

- **Grundangaben:** Ein Artikel hat Bezeichnung, Einheit, Preis und Steuersatz. Unter **Preis ist** wählst du netto oder brutto.
- **Optional:** ein **Text zur Position**, eine Artikelnummer und eine interne Notiz.
- **Englisch:** **Auf Englisch** und **Englischer Text**, siehe [Rechnungen auf Englisch](rechnungen-ausland.md#rechnungen-auf-englisch).
- **§ 35a:** die Vorgabe **Kosten für § 35a EStG** ([Arbeits-, Maschinen- und Fahrtkosten](rechnungen-steuerhinweise.md#arbeits--maschinen--und-fahrtkosten--35a-estg)).
- Passt der Preis nicht zum Preismodus des Belegs, rechnet Haben ihn beim Einfügen um: 9,80 € brutto werden in einer Netto-Rechnung zu 8,24 €. Ohne Steuerausweis bleibt der Preis, der Steuersatz wird 0 %.
- **Aus dem Katalog einfügen** im Editor sucht nach Bezeichnung und Artikelnummer und fügt den Artikel mit Menge 1 ein.
- Ein Klick in die Bezeichnung einer Position zeigt den Katalog. Wählst du einen Treffer, übernimmt die Position Text, Artikelnummer, Einheit, Preis und Steuersatz; die Menge bleibt. Ohne Auswahl bleibt die Bezeichnung freier Text.
- Unten in der Liste legst du mit **Neuen Artikel anlegen** bzw. **„…“ als neuen Artikel anlegen** einen Artikel an, ohne den Entwurf zu verlassen.
- **Als Artikel speichern** im Menü `⋯` einer Position legt sie im Katalog an.
- **Einstellungen › Import** übernimmt Artikel aus einer Datei (**Was importieren?** „Artikel“), etwa aus Lexware Office ([CSV-Import](csv-import-artikel.md#artikel)).

### Ändern und archivieren

- Änderungen am Katalog wirken nur auf neue Positionen; offene [Zeiteinträge mit Artikel](leistungen.md#sätze-aus-artikeln) rechnen mit dem aktuellen Stand ab.
- Nicht mehr gebrauchte Artikel archivierst du. Über der Liste suchst du nach Bezeichnung, Nummer oder Text. **Archiviert** zeigt die abgelegten Artikel.

In der Vorlage einer [wiederkehrenden Rechnung](rechnungen-wiederkehrend.md#wiederkehrende-rechnungen) wählst du Artikel genauso. Neue Artikel legst du dort nicht an.

### Bild für Angebote {#artikelbild}

Unter **Bild für Angebote** gibst du dem Artikel ein Bild, das im [Angebot](angebote-positionen.md#artikelbilder) unter der Bezeichnung steht. Wähle ein PNG oder JPEG und speichere den Artikel.

Ein großes Foto verkleinert Haben auf höchstens 800 Pixel je Seite; Aufnahmeort und andere Angaben aus der Datei speichert es nicht mit.

Ein neues Bild ersetzt das alte, **Bild entfernen** löscht es, beides beim Speichern. **Als Artikel speichern** nimmt das Bild der Position nicht mit.

### Rabatte je Kunde

Öffne den Artikel und wähle unter **Rabatte je Kunde** den Knopf **Rabatt hinzufügen**. Wähle den Kunden und trage z. B. `10 %` oder `5,00` ein. Mit dem Papierkorb neben dem Rabatt entfernst du ihn.

Bei inaktiven Kunden siehst du Namen und Rabatt. Den Rabatt kannst du nur entfernen. Speichere den Artikel.

Beim Einfügen in eine Rechnung, ein Angebot oder eine direkte Auftragsbestätigung übernimmt Haben den [Positionsrabatt](rechnungen-gliederung.md#rabatte) für den gewählten Kunden, ebenso beim [Abrechnen von Zeiteinträgen](leistungen-abrechnen.md#abrechnen).

Ein fester Rabatt gilt je Einheit, netto oder brutto wie der Artikel, und darf den Einzelpreis auch nach einer Preissenkung nicht übersteigen.

Beispiel: Für drei Stunden mit 5 € Rabatt je Stunde stehen bei gleicher Preisart 15 € an der Position. Änderst du die Menge, passt Haben den Betrag an, bis du den Rabatt überschreibst oder löschst.

Öffnest du einen gespeicherten Entwurf erneut, gilt der gespeicherte Betrag für die ganze Position.

Wechselst du im Entwurf den Kunden, behalten eingefügte Positionen ihren Rabatt.

Wiederkehrende Rechnungen haben keinen Positionsrabatt. Gilt für den Kunden ein Rabatt, steht in der Vorlage der volle Einzelpreis, und ein Hinweis unter der Position nennt den Rabatt und den Einzelpreis danach. Soll er gelten, trag diesen Preis ein.

### Pflichtfelder

Braucht jede Rechnung über einen Artikel eine bestimmte Angabe, etwa die Seriennummer eines verkauften Geräts, legst du sie am Artikel fest:

1. Trag eine **Artikelnummer** ein.
2. Wähle unter **Pflichtfelder** den Knopf **Pflichtfeld hinzufügen**.
3. Gib den Namen ein, z. B. `Seriennummer`. Je Artikel gehen bis zu 10.

- Jede Rechnungsposition mit dieser Artikelnummer zeigt das Feld unter der Bezeichnung.

    Auf der Rechnung und in der E-Rechnung steht die Angabe als Zeile „Seriennummer: ABC123“ unter der Beschreibung. Schreibst du die Zeile dort selbst, muss die Angabe direkt hinter dem Doppelpunkt stehen, nicht darunter.
- Fehlt sie, speicherst du den Entwurf trotzdem, aber er lässt sich nicht festschreiben, auch nicht über die [REST-API](api-festschreiben.md#festschreiben-und-versenden).
- Auch eine [Abschlagsrechnung](rechnungen-abschlaege.md#abschlags--und-schlussrechnung) mit dieser Artikelnummer verlangt die Angabe, also schon vor der Lieferung.

    Kennst du sie noch nicht, trag den Abschlag als Position ohne Artikelnummer ein.
- Verkaufst du mehrere Geräte, leg je Gerät eine Position an (**⋯ → Duplizieren**) oder trag bei Menge 2 beide Nummern mit Komma ein. **Duplizieren** und **Kopieren** übernehmen die Angaben nicht.
- Angebote, Auftragsbestätigungen und Lieferscheine fragen nicht danach.

    Kommt die Beschreibung von dort in die Rechnung, füllt eine Zeile „Seriennummer: ABC123“ darin das Feld. Ergänzt du sie erst am Lieferschein, nimm die [Rechnung aus Lieferscheinen](lieferscheine.md#rechnung-aus-lieferscheinen).
- Die Vorlage einer [wiederkehrenden Rechnung](rechnungen-wiederkehrend.md#wiederkehrende-rechnungen), die aktiv ist und sofort festschreibt, speicherst du nur mit allen Angaben.

    Kommt ein Pflichtfeld erst später an den Artikel, bleiben ihre Rechnungen als Entwurf stehen, bis du die Angabe in der Vorlage ergänzt; die Vorlage nennt den Grund.

Der Name steht auch auf englischen Belegen so, wie du ihn eingibst.

Haben mehrere Artikel dieselbe Nummer, zählt der mit derselben Bezeichnung; passt keine, fragt die Position die Felder aller ab. Archivierte Artikel verlangen nichts.

Änderst du die Artikelnummer am Artikel, verlangen offene Entwürfe und Vorlagen mit der alten Nummer die Angabe nicht mehr und lassen sich ohne sie festschreiben, bis du dort die neue Nummer einträgst.

## Eigene Einheiten

Unter **Einstellungen › Stammdaten › Einheiten** legst du weitere Einheiten an, etwa `UE` für eine Unterrichtseinheit oder `m²`, `lfm` und `kg`. Sie stehen dann in Artikeln, Rechnungen, Angeboten und Serienrechnungen zur Wahl.

- **Bezeichnung:** wie auf dem Beleg, höchstens 10 Zeichen. Groß- und Kleinschreibung zählen nicht, und keine eigene Einheit heißt wie eine feste.
- **Code:** Die E-Rechnung verlangt für jede Einheit einen Code nach [UN/ECE Recommendation 20](https://unece.org/trade/uncefact/cl-recommendations), etwa `MTR` für Meter, `MTK` für Quadratmeter oder `KGM` für Kilogramm. Passt keiner, nimm `C62` (Stück).
- **Archivieren statt löschen:** Eine Einheit lässt sich weder umbenennen noch löschen. Archiviert steht sie nicht mehr zur Wahl; wo sie schon steht, bleibt sie.
- Steht in einer Position eine unbekannte Einheit, etwa aus der [REST-API](api.md), nennt Haben das vor dem Festschreiben.
- Auf englischen Belegen steht eine eigene Einheit wie angelegt.
