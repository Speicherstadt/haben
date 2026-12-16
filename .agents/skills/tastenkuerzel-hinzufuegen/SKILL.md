---
name: "tastenkuerzel-hinzufuegen"
description: "Ein Tastenkürzel in Haben hinzufügen, ändern oder entfernen, auf einer Seite, in einem Bauteil oder global. Vor jedem Tastaturhandler (keydown, onKeyDown für ein Kürzel) laden."
---

# Tastenkürzel hinzufügen

Welche Tasten erlaubt sind und wie ein Kürzel gezeigt wird, steht in `DESIGN.md` („Tastenkürzel“), was es für Nutzer gibt, in `docs/barrierefreiheit.md`. Ein Kürzel hat genau einen Weg: Gruppe in `lib/tastenkuerzel.ts`, Aktion über `useTastenkuerzel` (`lib/use-tastenkuerzel.ts`). Der Hook hängt die Taste an und zeigt die Gruppe in der Übersicht (`?`), solange das Bauteil auf der Seite steht.

## Neues Kürzel

1. **Taste wählen** nach `DESIGN.md` („Tastenkürzel“), auf derselben Seite und global nicht schon vergeben (Liste: `KUERZEL_GRUPPEN`). Eine Taste ohne `mod` wirkt nie im Eingabefeld. Vor der ersten Änderung die Übersicht (`?`) der betroffenen Seite nach Skill `pr-screenshots` aufnehmen.
2. **Gruppe** in `lib/tastenkuerzel.ts`: ein Eintrag in einer bestehenden `…_GRUPPE` oder eine neue mit `as const satisfies KuerzelGruppe`, definiert und in `KUERZEL_GRUPPEN` eingetragen an derselben Stelle, an der sie in der Übersicht stehen soll (der Test vergleicht beide Reihenfolgen).
   - `titel` ist die Überschrift in der Übersicht. Hängen die Aktionen einer Seite an verschiedenen Bauteilen, bekommt jedes seine Gruppe mit demselben `titel` und `doku` (wie `BANK_WECHSEL_GRUPPE` und `BANK_MARKIEREN_GRUPPE`).
   - Wirkt es auf jeder Seite, ist `titel: GLOBAL` und die Gruppe steht am Ende der Liste; angemeldet wird sie in einem Bauteil, das die Hülle (`routes/_app.tsx`) auf jeder Seite rendert.
   - `tasten`: gleichwertige Varianten, `mod` für Strg bzw. ⌘, Namen wie in der Übersicht (`Esc`, `Leertaste`, `→`; neue Namen in `TASTEN_NAMEN`).
   - `imFeld: true` nur, wenn es mit `mod` auch aus einem Eingabefeld wirken soll; `imDialog: true` nur, wenn es über einem offenen Dialog wirken muss; `nurAnzeigen: true`, wenn das Bauteil die Taste in seinem eigenen `onKeyDown` auswertet (dann nur Anmeldung, `useTastenkuerzel(GRUPPE, {})`).
3. **Aktion** im Bauteil: `useTastenkuerzel(GRUPPE, { name: (event) => … })`, je Kürzel der Gruppe eine. Gibt die Aktion `false` zurück, war nichts zu tun, und die Taste behält ihre übliche Wirkung. Gilt das Kürzel nur in einem Zustand, `{ aktiv: … }`: Dann steht es sonst auch nicht in der Übersicht. Muss es vor den Kürzeln der Seite greifen (wie die Suche), `{ capture: true }`.
4. **Nie** ein eigenes `addEventListener("keydown")` oder ein Vergleich mit `event.key` für ein Kürzel, außer bei `nurAnzeigen` (Schritt 2). Eingabefelder, offene Dialoge, Menüs und `defaultPrevented` prüft der Hook. Die Ausnahme für Esc steht in `DESIGN.md` („Tastenkürzel“).
5. **Zeigen:** am Knopf `aria-keyshortcuts={ariaKuerzel(…)}` und `title` mit `useKuerzelText`, sichtbar mit `Kuerzel`, alle aus derselben Konstante wie die Gruppe.

## Tests und Doku

- `lib/tastenkuerzel.test.ts` prüft ohne Zutun: Die Gruppe steht in `KUERZEL_GRUPPEN` und wird angemeldet, kein `addEventListener("keydown")` am Hook vorbei (ein `onKeyDown` am Element sieht der Test nicht, das prüft das Review), die Tasten der Seiten stimmen in beiden Richtungen mit `docs/barrierefreiheit.md` überein, die globalen stehen dort in „Taste | Wirkung“ (ein entferntes globales dort von Hand streichen). Wird er rot, die Ursache beheben, nicht die Liste `erlaubt` erweitern; dort steht nur, was mit Esc schließt, was es selbst geöffnet hat (Schritt 4).
- Dazu ein Fall für `treffer` (bei `imFeld`, `imDialog`) oder für `passtTaste` (neue Art Taste, neuer Name in `TASTEN_NAMEN`), und Playwright für die Wirkung auf der Seite.
- `docs/barrierefreiheit.md`: Zeile in „Seite | Kürzel“ (erste Spalte enthält `doku`), ein globales in „Taste | Wirkung“; die Seite des Bereichs, wenn sie Kürzel nennt.
