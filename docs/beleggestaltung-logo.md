---
title: "Logo, Akzentfarbe und Blatt einstellen"
description: >-
  Logo hochladen, Akzentfarbe und Schrift wählen und festlegen, was auf dem Blatt steht: GiroCode, Falzmarken,
  Kunden- und Artikelnummer.
---

# Logo, Farbe und Blatt

Änderungen gelten für das, was ab dann erzeugt wird, auch für Mahnung, Auftragsbestätigung und Lieferschein zu älteren Belegen; schon festgeschriebene PDFs bleiben unverändert.

## Logo

Unter **Einstellungen › Beleggestaltung › Logo und Blatt** oder über das Zahnrad in der [Vorschau](rechnungen-entwurf.md#vorschau) lädst du dein Logo hoch, als PNG (gern mit transparentem Hintergrund) oder JPEG bis 1 MB.

- Es steht oben im Briefkopf von Rechnungen, Angeboten und Mahnungen, ohne Verzerrung; Größe und Stelle legst du unter [Logo und Blatt](#logo-und-blatt) fest. Es wird sofort gespeichert; **Entfernen** fragt vorher nach.
- Die Vorschau bei Rechnung, Angebot und Mahnung zeigt es ebenfalls.
- Auf Wunsch steht es auch in der [Signatur](einrichtung-email.md#signatur) der E-Mails.

## Akzentfarbe

Unter **Einstellungen › Beleggestaltung › Akzentfarbe** stellst du die Farbe der Spaltenköpfe und Linien ein, etwa passend zu deinem Logo.

Ab Werk ist **Farbe des Layouts** an: Das [Layout](beleggestaltung-layouts.md#layouts) bestimmt die Farbe, Atelier ein Gold, alle anderen das Grün `#1F6F5C`. Übernimmst du eine eigene Farbe, gilt sie für alle Layouts, bis du **Farbe des Layouts** wieder einschaltest.

- Text, Linien und Fußzeile stehen in Grautönen mit dem Farbton der Akzentfarbe, bei Blau also leicht bläulich.
- Du wählst sie mit dem Farbfeld oder trägst sie als Hex-Wert in der Form `#RRGGBB` ein, hier wie in der Spalte **Gestaltung** der [Vorschau](rechnungen-entwurf.md#vorschau).

    Dort stehen zusätzlich Vorschläge; mit **Schwarz** sind die Belege ohne Farbe, die Grautöne neutral. **Auf Standard zurücksetzen** stellt das Grün wieder her und schaltet wie jede eigene Farbe **Farbe des Layouts** aus.
- Die Vorschau im Editor zeigt sie ebenfalls.
- Ist eine eigene Farbe auf weißem Papier schwer zu lesen (Kontrast unter 4,5 : 1 nach WCAG), weist Haben darauf hin. Speichern geht trotzdem; eine dunklere Variante des Logo-Farbtons liest sich besser.

## Logo und Blatt

Unter **Einstellungen › Beleggestaltung › Logo und Blatt** oder über das Zahnrad in der [Vorschau](rechnungen-entwurf.md#vorschau) legst du fest, wie das Blatt aussieht.

| Einstellung | Bedeutung |
| --- | --- |
| Schrift | **Wie im Layout** (ab Werk; jedes Layout bringt seine Schrift mit), ohne Serifen IBM Plex Sans, Source Sans 3, Fira Sans, Figtree, Inter, Libre Franklin oder Nunito Sans, mit Serifen IBM Plex Serif, Literata oder Lora; im PDF eingebettet, wie PDF/A es verlangt. In der Vorschau zeigt das Blatt die Schrift unter der Maus oder den Pfeiltasten zur Probe; gespeichert wird nur die gewählte |
| Logo S, M, L | Höchstens 12 × 40 mm, 18 × 60 mm (ab Werk) oder 24 × 80 mm; auch L endet über dem Anschriftfeld |
| Logo links, Mitte, rechts | Stelle im Briefkopf; „Mitte“ steht mittig auf dem Blatt, mit [eigenen Rändern](beleggestaltung-briefpapier.md#ränder-neben-dem-briefpapier) mittig dazwischen. Elegant mit Fuß in der Randspalte kennt keine Mitte und setzt das Logo dann rechts; in der Vorschau ist „Mitte“ dort aus. Auch ein eigenes Layout kann [Stellen ausschließen](belegvorlagen-hochladen.md#optionen-und-stellen-des-logos). |
| Falz- und Lochmarken | Striche am linken Rand für den Fensterumschlag nach DIN 5008 |
| GiroCode | QR-Code für die Überweisung, auf Rechnung und Mahnung |
| Zahlungslink | Zweiter QR-Code auf Rechnung und Mahnung, sobald in den Firmendaten ein [Zahlungslink](rechnungen-zahlungswege.md#zahlungslink) steht |
| Kundennummer | Nur auf dem Blatt; das XML der E-Rechnung nennt sie weiter |
| Artikelnummer | Spalte „Art.-Nr.“, sobald eine Position eine Nummer hat; nur auf dem Blatt, das XML der E-Rechnung nennt sie weiter (bei einer Position ohne Preis in der Beschreibung ihrer Pauschale) |
| Spalte USt je Position | Entfällt nur, wenn alle Positionen denselben Steuersatz haben; bei mehreren Sätzen bleibt sie stehen |
| Empfangsbestätigung auf Lieferscheinen | Satz und Linie für Datum und Unterschrift unter den Positionen, ab Werk an; nur unter **Einstellungen**, nicht in der Vorschau |

In den eingebauten Layouts bleiben lange Bezeichnungen und Beschreibungen in der Positionsspalte. URLs und Dateinamen brechen bevorzugt nach Punkten, Schrägstrichen, Bindestrichen oder dem @-Zeichen um. Nur wenn ein Teil allein zu breit ist, wird er innerhalb des Teils umgebrochen.

Lange Kennungen in Einleitung, Schlusstext und Positionsüberschriften brechen am Textrand um. Auch eine lange Artikelnummer lässt der Beschreibung und den Beträgen Platz. Auf Mahnungen bleibt die Rechnungsnummer im Kopf, im Rechnungsbezug, in der Tabelle und im Zahlungstext vollständig lesbar.

Pflichtangaben und Summen lassen sich hier nicht ausblenden; zur Fußzeile auf dem Briefpapier siehe [Briefpapier](beleggestaltung-briefpapier.md#briefpapier).
