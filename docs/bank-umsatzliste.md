---
title: "Umsatzliste: Suchen, filtern, Vorschläge bestätigen"
description: >-
  Bankumsätze in Haben durchgehen: Detailfeld, Filter, Status in der Liste und Vorschläge einzeln oder gesammelt
  bestätigen.
---

# Umsatzliste

Ab zwei Konten zeigt die erste Kachel, **Alle Konten**, die Umsätze aller Konten in einer Liste, hinter dem Verwendungszweck mit dem Namen des Kontos. Dorthin führt auch **Alle anzeigen** bei den Bankumsätzen der [Schnellsuche](suche.md).

## Umsatz ansehen

Wählst du einen Umsatz aus, zeigt das Feld rechts Name und Betrag, Datum, Verwendungszweck und IBAN. Wertstellung (an einem anderen Tag), Bankreferenz und der offene Rest erscheinen, wenn es sie gibt. Die importierten Angaben lassen sich nicht ändern.

Unten steht die erste Seite des Belegs; ein Klick öffnet ihn groß. Auf schmalen Bildschirmen steht das Feld unter der Liste; beim Antippen eines Umsatzes scrollt die Seite dorthin.

Die Zuordnung beginnt mit dem passenden Vorschlag, sonst mit der Auswahl **Rechnung oder Beleg wählen**, auch wenn noch keine offenen Posten vorhanden sind.

Alles andere steht hinter dem Pfeil am Hauptknopf, für Buchungen ohne Rechnung **Direkt buchen**; dort erscheinen auch gelernte Direktbuchungsvorschläge. Warum ein Vorschlag passt und was die Buchung bewirkt, steht hinter dem Fragezeichen daneben.

## Suchen und filtern

Über der Liste stehen Suche, Filter und Zeitraum:

- **Suchfeld:** findet dieselben Umsätze wie die [Schnellsuche](suche.md#was-sie-findet), dazu Beträge: `19.9` findet 19,90 €.
- **Filter:** Der Knopf nennt, was gilt, und die Zahl der Treffer („Offen · 9“).

    - **Offen**, **Zugeordnet** (auch verrechnete), **Mit Vorschlag** und **Alle** schränken nach Status ein.
    - Dazu zeigen **Zugänge** und **Abgänge** nur positive bzw. negative Beträge, **Duplikatsverdacht** nur Umsätze mit offenem [Dublettenverdacht](bank-dubletten.md#dubletten), **Ohne Auszug** nur Umsätze, die auf keinem [Kontoauszug](bank-kontoauszuege.md) stehen; ein zweiter Klick hebt sie auf.
- **Kalender** grenzt nach Buchungsdatum ein, wie bei den [Belegen](belege-liste.md).

[Vorgemerkte Umsätze](bank-abruf.md) stehen unabhängig von der Sortierung oben. Sie zählen nicht in der Zahl am Filter, und die Schnellsuche findet sie nicht.

Es stehen höchstens 500 Treffer da; die Zahl am Filter nennt alle. Passt nichts, führt **Filter zurücksetzen** zurück zu **Offen**.

Wählst du einen anderen Umsatz, lädt Haben nur dessen Details; die Liste bleibt stehen. Bis sie da sind, steht rechts noch der vorige Umsatz; ändern lässt er sich solange nicht.

Liste und Details lädt die Seite nach jeder Änderung auf ihr neu (Zuordnung, Aufheben, Verrechnen, Dublette), nach **Jetzt abrufen** und nach einem Import. Umsätze aus dem täglichen Hintergrundabruf erscheinen beim nächsten Laden der Liste, etwa wenn du den Filter oder die Sortierung änderst.

**Nächsten offenen** im gewählten Umsatz (am Pfeil neben dem Hauptknopf, bei einem erledigten Umsatz als eigener Knopf) wählt den nächsten offenen Umsatz. Gerade getippter Suchtext, der noch nicht in der Adresse steht, wird dabei verworfen.

Ist alles zugeordnet, steht über der Liste „Alles zugeordnet.“ mit den Links **Belege prüfen** und **Voranmeldung prüfen**.

Die Spaltenköpfe sortieren die Liste; ohne Auswahl steht der neueste Umsatz oben, nach Status zuerst, was zu tun ist.

## Status in der Liste

| Hinweis | Bedeutung |
| --- | --- |
| Vorschlag | Es gibt einen passenden offenen Posten; darunter Rechnung oder Voranmeldung mit Nummer, bei einem Beleg der Lieferant. Bei einem [bestätigbaren Vorschlag](#vorschläge-bestätigen) steht statt des Worts „Vorschlag“ gleich da, was gebucht würde („Rechnung 2026-003“). |
| Regel | Eine eigene [Buchungsregel](bank-buchungsregeln.md) schlägt diese Buchung vor; darunter steht das Ziel. Bei einem bestätigbaren Regelvorschlag steht das Buchungsziel im Text und „Regel“ daneben. |
| Teilweise | Ein Teil des Umsatzes ist zugeordnet; darunter, wie viel noch offen ist. |
| Beleg fehlt | Ausgabe ohne Zuordnung und ohne Vorschlag. |
| Offen | Eingang ohne Zuordnung und ohne Vorschlag. |
| Zugeordnet | Der ganze Betrag ist zugeordnet. |
| Vorgemerkt | Von der Bank angekündigt, noch nicht gebucht: nur zur Ansicht, nichts zu tun. |
| Verrechnet | Mit einem gegenläufigen Umsatz verrechnet, ohne Buchung (siehe [Gegenläufige Umsätze verrechnen](bank-aufheben.md#gegenläufige-umsätze-verrechnen)). |
| Privat | Auf einem privaten Konto als kein Betriebsvorgang gekennzeichnet (siehe [Umsätze ohne Buchungsart](bank-privatkonto.md#privates-konto-umsätze-ohne-buchungsart)). |

## Vorschläge bestätigen

Bei Umsätzen mit bestätigbarem Vorschlag nennt die Spalte Status, was gebucht würde („Rechnung R-2026-001“, „Erlöse 19 %“, darunter „KOST1 100 Laden“). Einen einzelnen bestätigst du direkt in der Liste: Klicke auf den Haken am Ende der Zeile, oder drücke **Enter**, wenn der Umsatz gewählt ist und seine Zeile den Fokus hat.

Auf einer anderen Zeile wählt **Enter** den Umsatz erst aus, auch auf der, die Haben beim Öffnen vorauswählt. Danach steht der Fokus auf dem nächsten Umsatz mit Vorschlag, nach dem letzten auf der Meldung.

Mehrere bestätigst du in einem Schritt:

1. Markiere die Umsätze mit dem Markierfeld vor der Zeile; die Leertaste markiert den Umsatz mit dem Fokus. Das Markierfeld im Spaltenkopf setzt alle Haken, höchstens 200 auf einmal.
2. Klicke auf **… bestätigen** (etwa **3 bestätigen**), das dann statt der Spaltenköpfe dasteht. Haben bucht alle markierten Umsätze so, als hättest du jeden einzeln gebucht, und zwar alle oder keinen; geht bei einem etwas schief, nennt die Meldung ihn.

Ist ein Teil des Umsatzes schon zugeordnet, bucht das Bestätigen nur den Rest; die Zeile nennt ihn („noch 40,00 € offen“).

Umsätze ohne bestätigbaren Vorschlag haben weder Markierfeld noch Haken. Was an ihnen noch offen ist, buchst du in der Detailansicht ([Zuordnen](bank-zuordnen.md)); dort wählst du Beleg oder Kategorie selbst.

## Was sich bestätigen lässt

Bestätigen lässt sich ein Vorschlag nur, wenn er ohne Rückfrage buchbar ist:

- eine Rechnung oder ein Beleg mit genau dem offenen Betrag des Umsatzes, ohne Skonto und ohne Kursdifferenz;
- eine Rechnung mit ihren offenen Korrekturen („Rechnung minus Korrektur“), gebucht als Aufteilung, ohne Skonto;
- eine Buchung auf eine Kategorie nach früheren Zuordnungen;
- die einfachen Arten ohne weitere Angaben: Privat, Spende, Gebühren, Mahnerlöse, gezahlte Mahngebühren und Verzugszinsen, Zinserträge;
- bei eingeschalteten [Sphären](buchhaltung-sphaeren.md) eine Direktbuchung von Aufwand oder Ertrag nur mit eindeutiger KOST1 mit Sphäre.
    Der Vorschlag zeigt die bisher für diese Gegenseite auf diesem Konto gewählte KOST1 oder die Vorbelegung des Kontos, bei einer [Buchungsregel](bank-buchungsregeln.md) nur die Vorbelegung. Kommen dort mehrere aktive KOST1 mit Sphäre infrage, buchst du den Umsatz einzeln;
- auf einem Zahlungsdienstleister-Konto ein ganz offener Zahlungseingang, der genau zum offenen Betrag passt und einen weiteren Hinweis hat, etwa die Bestellnummer; die Gebühr bleibt offen ([Zahlungen und Gebühren zuordnen](bank-gebuehren.md#zuordnen));
- ein Geldtransit zwischen zwei eigenen Bankkonten, wenn es genau eine Gegenbuchung gibt ([sammelweise](#geldtransit-sammelweise)), und einer zum PayPal-Konto, wenn beide Seiten [dieselbe Referenz](bank-paypal.md#abgleich-über-die-referenz) nennen.

Steuerzahlungen, Darlehen, Voranmeldungen und Aufladungen buchst du einzeln in der Detailansicht.

## Geldtransit sammelweise

„Geldtransit mit …“ steht als Vorschlag in der Zeile, wenn ihre Gegen-IBAN ein anderes eigenes Konto nennt und dort genau ein Umsatz mit umgekehrtem Betrag steht, ganz offen und höchstens fünf Tage entfernt. Nennt die Gegenbuchung ein anderes Konto, gilt sie nicht.

Beim PayPal-Konto entscheidet statt IBAN und Tagen die gemeinsame Referenz. Bestätigen bucht immer beide Umsätze, auch wenn du nur einen markiert hast; sind beide markiert, wird das Paar einmal gebucht, und die Meldung zählt die gebuchten Umsätze.

In der Detailansicht bleiben: keine oder mehrere passende Gegenbuchungen (etwa zwei gleich hohe Überträge in denselben Tagen), Privatkonten und Konten von Zahlungsdienstleistern, außer PayPal mit gemeinsamer Referenz.
