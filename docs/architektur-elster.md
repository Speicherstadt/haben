---
title: "Architektur: ERiC, ELSTER-Gateway, E-Rechnung"
description: >-
  Wie Haben ERiC in einem eigenen Prozess ausführt, über das ELSTER-Gateway übermittelt und E-Rechnungen
  erzeugt und liest.
# Für Entwickler: nicht in der Suche der Website (entwicklung-befehle.md, „Navigation und Suche“)
search:
  exclude: true
---

# ELSTER und E-Rechnung

## ERiC-Worker

ERiC, die native Bibliothek der Finanzverwaltung, läuft nie im Anwendungsprozess. `EricProcessClient` in `packages/elster` startet für jeden Aufruf einen kurzlebigen Kindprozess (`worker.ts`), der ERiC per `koffi` lädt (über die Node-API, die Bun nachbildet), genau eine Anfrage über IPC ausführt und sich beendet.

- **Absturz oder Hänger:** Stürzt ERiC ab oder hängt, bekommt die Anwendung nur eine Fehlermeldung, beim echten Senden dazu, ob ELSTER die Daten haben kann ([ELSTER-Gateway](#elster-gateway)); nach 120 Sekunden wird der Kindprozess beendet.
- **Kein Core-Dump:** Der Kindprozess startet ohne Core-Dump (`ulimit -c 0`): Unter Bun wäre der Dump eines Absturzes mehrere GB groß, und wo ihn ein Dienst wie systemd-coredump annimmt, käme die Fehlermeldung erst nach Sekunden bis Minuten.
- **Postfachabruf:** Beim Postfachabruf sendet derselbe Kindprozess die PostfachAnfrage und lädt danach die Anhänge über Otto (`libotto.so` aus dem ERiC-Paket); die Dateien reisen base64-kodiert über IPC zurück, bestätigt wird erst, wenn die Anwendung sie gespeichert hat.

Für eine Übermittlung:

- **Zertifikat:** Haben entschlüsselt das Zertifikat und schreibt es in ein temporäres Verzeichnis (Rechte 0700, Datei 0600), das nach dem Aufruf gelöscht wird.
- **PIN:** Die PIN wird je Übermittlung abgefragt; gespeichert wird sie nur, wenn du den automatischen Postfachabruf einschaltest (verschlüsselt, für das Postfach).
- **Testmerker:** Vor dem Senden prüft der Client, dass der Testmerker im XML zur gewünschten Art passt (Test- oder Echtübermittlung).

Ohne ERiC verwendet Haben einen simulierten Client und zeigt das in der Oberfläche an.

ERiC selbst liefert Haben nicht mit.

- **Installation:** `packages/elster/src/install.ts` lädt das Paket auf Wunsch von `download.elster.de` (Einstellungen, `ERIC_AUTO_INSTALL` im Entrypoint oder `install-cli.ts`), entpackt per Stream nur die Einträge unter `Linux-x86_64/` in einen Unterordner von `ERIC_DIR` und schaltet über die Datei `AKTUELL` um, wenn Bibliothek und Plugins vollständig sind; so lässt sich auch ein Volume als Ziel nutzen. `ERIC_HOME` hat Vorrang.
- **Neuer Client:** Der ELSTER-Client wird neu erzeugt, sobald sich das ERiC-Verzeichnis ändert.
- **Andere Plattformen:** Auf Rechnern ohne Linux x86_64 startet `ERIC_WORKER_COMMAND` den Worker als x86_64-Prozess unter QEMU (`deploy/eric-x86_64/einrichten.sh`), die App selbst bleibt nativ; mit dem Befehl lassen auch Installation und Oberfläche ERiC zu (`ericPlatformSupported`).

## ELSTER-Gateway

Jede Übermittlung an die Finanzverwaltung läuft über `server/modules/elster/elster-gateway.ts`: Voranmeldung, Dauerfristverlängerung, Zusammenfassende Meldung, Jahreserklärungen, E-Bilanz, Kapitalertragsteuer-Anmeldung, Lohnsteuer-Anmeldung und -bescheinigung, Nachrichten an das Finanzamt, Änderung der Bankverbindung und Postfach. Das Gateway übernimmt, was jede davon braucht, damit eine neue Übermittlungsart nichts vergessen kann:

| Aufgabe | Funktion | Was sie sicherstellt |
| --- | --- | --- |
| Zugang | `zugang` | mit ERiC jeder Vorgang nur mit eigener Hersteller-ID, auch Prüfen und Test; der simulierte Client prüft und testet ohne sie mit der Test-ID und sendet nie echt, weil er sonst festschreiben würde, ohne dass etwas beim Finanzamt ist |
| Signatur | `signatur` | aktives Zertifikat und PIN; die gespeicherte PIN nur beim Postfach |
| Sendesperre | `underSendLock` | eine Echtübermittlung desselben Vorgangs nie zweimal gleichzeitig; Voranmeldung und Jahreserklärung sehen beim zweiten Aufruf danach „bereits gesendet“. Solange eine frühere Übermittlung der Abgabe unklar ist, lehnt sie echtes Senden, Vermerke und das Storno einer Ausschüttung ab. Die Sperre allein würde Nachrichten und Anträge ohne Status nacheinander zweimal senden; die vorgeschaltete Auftragsschicht führt gleichzeitige identische Starts zusammen. Nach Abschluss bleibt ein erneuter Start möglich. Die Transaktion hält nur die Sperre, gearbeitet wird auf anderen Verbindungen |
| Protokoll | `protocolSubmission` | jeder Versuch wird gespeichert, ein unklarer erst mit der Klärung; scheitert das nach erfolgter Echtübermittlung, ist die Abgabe bis zur Klärung gesperrt, Transferticket und Protokoll bleiben am Auftrag. Ticket und XML stehen zusätzlich im Server-Log (IBANs darin maskiert) |
| Ablauf | `uebermitteln` | Sperre, Zugang, XML bauen, prüfen oder senden, protokollieren, in dieser Reihenfolge |

Die Server-Funktionen warten nicht auf ERiC (`auftrag.ts`, #1300): Sie legen einen Auftrag in `elster_jobs` an, antworten mit seiner ID, und die Oberfläche fragt den Stand jede Sekunde ab (`useElsterAuftrag`). Je Abgabe läuft höchstens ein Auftrag; ein zweiter Klick bekommt den laufenden.

Der Schlüssel eines Auftrags ist ein SHA-256-Hash, damit Nachrichtentexte nicht im Auftrag oder Audit-Log landen und die Indexgrenze nicht überschreiten. Je Serverprozess laufen höchstens zwei Aufträge, damit Sperren den Datenbankpool nicht füllen; weitere Starts werden sofort abgelehnt.

Wer einen Auftrag ausführt, hält eine Advisory-Sperre in einer offenen Transaktion, gesetzt vor dem Anlegen und gelöst nach dem Abschließen. Ein lokales Register hält laufende Arbeit auch bei Verlust dieser Verbindung fest.

Ohne lokalen Ausführer und ohne Sperre schließen Abfrage, nächster Start derselben Abgabe, ihre Seite und der Serverstart den Auftrag ab.

Scheiterte nur das Speichern des Abschlusses, hält ihn der Prozess im Speicher, und der Auftrag bekommt sein Ergebnis. Sonst endet eine Echtübermittlung, deren Antwort schon protokolliert ist, als fertig, eine andere, die ERiC schon hatte, als „unklar“, alles Übrige als Fehler.

Die Auftragsabwicklung gilt für den vorgesehenen Betrieb mit einem App-Container; mehrere gleichzeitig aktive App-Prozesse sind nicht abgesichert (#766).

Unmittelbar vor der Übergabe an ERiC speichert `sendestandSpeichern` (`unklar.ts`, #2941) am Auftrag den Schlüssel der Sendesperre, die Bezeichnung der Abgabe, den Zeitpunkt und, verschlüsselt, XML und Werte.

Der Inhalt wird gelöscht, sobald der Auftrag mit Antwort oder Fehler endet oder geklärt ist; endet er „unklar“, kommt dazu, was ERiC noch geantwortet hat. Bei ELSTER abfragen lässt sich der Eingang ohne Transferticket nicht (ERiC-Entwicklerhandbuch 45.2.6.0, Kap. 6.2.5 und 9.15.1).

„Unklar“ endet ein Auftrag auch ohne Neustart (#3825). In der Datenbank steht das erst, nachdem die Sendesperre gelöst ist; wer an ihr wartete, wird deshalb auch abgelehnt, solange ein übergebener Auftrag ohne Antwort noch als laufend dasteht (`unklareAblehnen`).

- **ERiC bestätigt nicht:** Beim echten Senden legt der Worker unmittelbar vor `EricBearbeiteVorgang` eine Markierung ins Temp-Verzeichnis des Aufrufs. Endet er danach ohne Antwort (Zeitgrenze, Absturz) oder mit einem Code, der eine Annahme durch ELSTER nicht sicher ausschließt (`packages/elster/src/ausgang.ts`), trägt das Ergebnis `unklar`; auch ein unbekannter Code gehört dazu. Ohne Markierung ist nichts gesendet, und es bleibt ein Fehler.
- **Das Protokoll ließ sich nicht speichern** (Tabelle oben). Endet auch der Server, bevor der Abschluss gespeichert ist, bleibt der Auftrag unklar, und das Ticket steht nur im Server-Log. Lässt sich der gesendete Stand noch entschlüsseln, gibt es hier kein „nicht angekommen“.
- **Zeitgrenzen:** Auf die Antwort von ELSTER wartet ERiC beim echten Senden höchstens 90 Sekunden (`transfer.response_timeout`; für den Verbindungsaufbau gilt eine eigene Frist von 30 Sekunden, ERiC-Entwicklerhandbuch 45.2.6.0, Kap. 4.1.2.1). So antwortet es in der Regel selbst, bevor Haben den Prozess nach 120 Sekunden beendet.

Wiederholt wird nichts. `klaereUebermittlung` (`klaerung.ts`) gibt das Senden frei oder schreibt die Abgabe mit dem gespeicherten Stand fest, über dieselbe Funktion `protokollieren` wie nach dem Senden. Jede Abgabe hat dafür eine `Abgabeart`, `modules/finanzamt/klaerung.ts` sammelt sie; fehlt eine, meldet es der Typecheck.

Die Bestätigung der Datenschutzhinweise prüft der Client selbst vor jedem Aufruf (`elster.ts`). Ein Test (`elster-gateway.test.ts`) schlägt fehl, sobald eine andere Datei Test-Hersteller-ID, simulierten Client, Zertifikat oder PIN selbst behandelt.

## E-Rechnung

Beim Festschreiben entsteht die Rechnung in zwei Stufen:

1. **Sichtbares PDF:** Typst setzt die Vorlage des Layouts der Belegart (`templates/layout-*.typ` auf `layout-basis.typ`, Klar in der Fassung „Klassisch“ `rechnung.typ`) mit der gewählten Schrift als PDF/A-3b. Der Compiler (`@myriaddreamin/typst-ts-node-compiler`) läuft in einem eigenen Prozess (`render-worker.ts`). Die Vorschau der Editoren setzt dieselbe Vorlage aus dem Stand des Formulars als SVG, in einem weiteren.
2. **E-Rechnung:** `toEInvoiceData` in `daten.ts` baut aus denselben Daten das Rechnungsmodell nach EN 16931 (`model.ts` in `@speicherstadt/einvoice`, Felder in UBL-Namen). Daraus schreibt Haben das XML selbst, mit den Modulen desselben Pakets:
    - **CII** (`cii.ts`, D16B) für XRechnung CII und **ZUGFeRD** (Profil EN 16931). Bei ZUGFeRD hängt `zugferd.ts` das CII als `factur-x.xml` mit `pdf-lib` an das PDF/A-3 aus Typst (AFRelationship „Alternative“) und ergänzt dessen XMP um die Factur-X-Angaben; die übrigen Metadaten und Zeitstempel bleiben die aus Typst, dieselbe Rechnung ergibt also dasselbe PDF. Das CII speichert Haben zusätzlich neben dem PDF.
    - **UBL** (`ubl.ts`, UBL 2.1) für XRechnung UBL, als `Invoice` oder bei Storno und Korrektur als `CreditNote`; das Typst-PDF bleibt als Sichtfassung dabei.

    Die Reihenfolge der Elemente folgt jeweils dem Schema. Länder- und Währungscodes prüft `validateForFormat` gegen die Codelisten der EN 16931 (`code-lists.ts`). Das XML jeder Beispielrechnung aus `beispielrechnungen.ts` liegt in `test-fixtures/e-rechnung/`; `e-rechnung-vergleich.test.ts` meldet jede Abweichung. Die Tests in `referenzen.test.ts` suchen jede gesetzte Referenz im erzeugten XML, weil der KoSIT-Validator ein fehlendes optionales Feld nicht meldet.

Eingehende E-Rechnungen liest `@speicherstadt/einvoice` (`read-pdf.ts`, über `@haben/dokumente` eingebunden): das eingebettete XML aus ZUGFeRD-PDFs oder reines XML (CII, UBL). Die Felder des Belegs werden daraus vorbefüllt, ohne KI.
