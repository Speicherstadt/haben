# Steuersätze der EU-Länder

Befund `oss-saetze`: Die „Taxes in Europe Database“ der EU-Kommission nennt für ein Land andere Sätze als `OSS_SAETZE` (`packages/core/src/oss-saetze.ts`), aus denen Rechnungen im One-Stop-Shop den Satz des Verbrauchslands nehmen (#3657).

1. Den ersten Tag der Änderung feststellen: `anfrage(laender, stichtag)` in `scripts/jahreswerte/oss-saetze.ts` baut die Anfrage für einen Stichtag; per POST mit den Kopfzeilen aus `pruefeOssSaetze` an `TEDB_URL` schicken und die Antwort mit `saetzeAusAntwort` lesen. Dazu die Meldung der Finanzverwaltung des Landes.
2. Die alte Zeile mit `bis` beenden, die neue mit `von` anlegen; nie eine Zeile überschreiben, Rechnungen über frühere Leistungen brauchen sie. Normalsatz zuerst, dann absteigend, ohne 0 % und ohne regionale Sätze.
3. Abrufdatum im Kopf der Datei nachziehen und in `packages/core/src/oss.test.ts` den letzten alten und den ersten neuen Tag testen.
