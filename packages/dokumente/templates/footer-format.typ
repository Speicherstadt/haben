// Ein Wort, das nicht in die Spalte passt, bricht zuerst nach @, Punkt, / und - um (Teile); Typst bricht sonst nicht innerhalb
// eines Worts, es liefe in die Nachbarspalte. Nur ein Teil, der allein nicht passt, bekommt hinter jedem Zeichen eine
// Umbruchstelle (U+200B). Wörter, die passen, bleiben unverändert, damit Kopieren und Suchen im PDF sie finden.
#let trenner = ("@", ".", "/", "-")

// Breite von Zeichen in ihren tatsächlichen Schnitten, auch wenn nur ein Teil des Worts ausgezeichnet ist
#let schnitt-breite(zeichen, laeufe, run-style) = {
  let stuecke = ()
  for (z, run) in zeichen.zip(laeufe) {
    if stuecke.len() > 0 and stuecke.at(-1).run == run { stuecke.at(-1).text += z } else { stuecke.push((run: run, text: z)) }
  }
  if stuecke.len() == 0 { 0pt } else { measure(stuecke.map(s => run-style(s.run, text(s.text))).join()).width }
}

// Die Zeichen eines Worts in Teile, die jeweils mit einem Trenner enden (der letzte Teil endet mit dem Wort)
#let wortteile(zeichen) = {
  let teile = ((),)
  for z in zeichen {
    teile.at(-1).push(z)
    if z in trenner { teile.push(()) }
  }
  teile.filter(teil => teil.len() > 0)
}

// Je Zeichen des Worts: Umbruchstelle dahinter?
#let wortmarken(zeichen, laeufe, breite, run-style) = {
  let von(i) = calc.min(i, laeufe.len())
  if zeichen.len() == 0 or schnitt-breite(zeichen, laeufe, run-style) <= breite { return zeichen.map(_ => false) }
  let teile = wortteile(zeichen)
  let anfang = 0
  let marken = ()
  for (i, teil) in teile.enumerate() {
    let passt = schnitt-breite(teil, laeufe.slice(von(anfang), von(anfang + teil.len())), run-style) <= breite
    // Passt ein Teil, genügt die Stelle hinter seinem Trenner; der letzte Teil endet am Wortende
    marken += teil.enumerate().map(((j, _)) => if passt { i < teile.len() - 1 and j == teil.len() - 1 } else { true })
    anfang += teil.len()
  }
  marken
}

#let footer-wrap(runs, breite, run-style) = {
  let je-zeichen = runs.map(run => run.text.clusters().map(_ => run)).flatten()
  let marken = ()
  let wortanfang = 0
  for wort in runs.map(run => run.text).join("").split(regex("\\r\\n|[ \\t\\r\\n]")) {
    let zeichen = wort.clusters()
    let laeufe = je-zeichen.slice(calc.min(wortanfang, je-zeichen.len()), calc.min(wortanfang + zeichen.len(), je-zeichen.len()))
    marken += wortmarken(zeichen, laeufe, breite, run-style)
    marken.push(false)
    wortanfang += zeichen.len() + 1
  }
  let stelle = 0
  for run in runs {
    let zeichen = run.text.clusters()
    let start = stelle
    let teile = ("",)
    for (i, z) in zeichen.enumerate() {
      teile.at(-1) += z
      if marken.at(start + i, default: false) { teile.push("") }
    }
    // Die Umbruchstelle hat auch im PDF keine Breite. In der Schriftgröße des Worts
    // kann sie sonst am Zeilenende den letzten Buchstaben über den Rand schieben.
    run-style(run, teile.join(text(size: 0pt, "\u{200B}")))
    stelle += zeichen.len()
  }
}

// Ein Fußtext ohne Auszeichnungen (die Zeilen aus d.footer, die Registerangaben), mit denselben Umbruchstellen
#let umbrechbar(inhalt, breite) = footer-wrap(((text: inhalt, bold: false, italic: false, underline: false),), breite, (run, body) => body)

// Im Gegensatz zur Fußzeile ergibt sich die Breite einer Positionszelle erst beim Satz der Tabelle.
#let zellentext(inhalt) = layout(platz => umbrechbar(inhalt, platz.width))

#let footer-layout-col(zeilen, breite, run-style) = context {
  let normal(runs) = footer-wrap(runs, breite, run-style)
  let labels = zeilen.filter(zeile => "label" in zeile)
  if labels.len() == 0 {
    zeilen.map(zeile => normal(zeile.runs)).join(linebreak())
  } else {
    let abstand = (0.5em).to-absolute()
    let label-breite = calc.min(
      (breite - abstand) / 2,
      calc.max(..labels.map(zeile => measure(zeile.label.map(run => run-style(run, text(run.text))).join()).width)),
    )
    let wert-breite = breite - label-breite - abstand
    let zellen = zeilen.map(zeile => if "label" in zeile {
      (footer-wrap(zeile.label, label-breite, run-style), footer-wrap(zeile.runs, wert-breite, run-style))
    } else {
      (grid.cell(colspan: 2, if zeile.runs.all(run => run.text == "") { box(height: 0.7em) } else { normal(zeile.runs) }),)
    }).flatten()
    grid(columns: (label-breite, wert-breite), column-gutter: abstand, row-gutter: 0.45em, align: top + left, ..zellen)
  }
}

// Eine auto-Spalte behält bei kurzen Nummern ihre natürliche Breite. Nur eine überlange Nummer
// bekommt einen begrenzten Kasten, damit für Beschreibung und Beträge Platz bleibt.
#let nummernfeld(inhalt, breite) = context {
  if measure(text(inhalt)).width <= breite { inhalt } else { box(width: breite, umbrechbar(inhalt, breite)) }
}
