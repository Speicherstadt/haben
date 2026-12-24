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

// Das breiteste Stück einer Zeile, das nicht umbrechen soll: ein Wort, mit `iban` auch eine IBAN samt „IBAN“ davor
#let iban-muster = regex("(?:IBAN:? )?[A-Z]{2}\\d{2}(?: [0-9A-Z]{4})+(?: [0-9A-Z]{1,3})?")
#let laengstes-wort(laeufe, run-style, iban: false) = {
  if iban { laeufe = laeufe.map(run => (..run, text: run.text.replace(iban-muster, treffer => treffer.text.replace(" ", "\u{00A0}")))) }
  let je-zeichen = laeufe.map(run => run.text.clusters().map(_ => run)).flatten()
  let stelle = 0
  let laengstes = 0pt
  for wort in laeufe.map(run => run.text).join("").split(" ") {
    let zeichen = wort.clusters()
    laengstes = calc.max(laengstes, schnitt-breite(zeichen, je-zeichen.slice(stelle, stelle + zeichen.len()), run-style))
    stelle += zeichen.len() + 1
  }
  laengstes
}

// Wie breit eine Fußspalte sein müsste (#1649), der Reihe nach: damit kein Wort getrennt wird, keine IBAN umbricht, keine Zeile
// umbricht. Der halbe Punkt fängt Rundung auf, sonst gälte ein genau passendes Wort als zu breit.
#let spaltenbedarf(zeilen, run-style) = {
  let breite(laeufe) = schnitt-breite(laeufe.map(run => run.text), laeufe, run-style)
  let messungen = (laeufe => laengstes-wort(laeufe, run-style), laeufe => laengstes-wort(laeufe, run-style, iban: true), breite)
  // Beschriftung und Wert wie in footer-layout-col: Die Beschriftung bekommt höchstens die Hälfte
  let label = calc.max(0pt, ..zeilen.filter(zeile => "label" in zeile).map(zeile => breite(zeile.label)))
  let abstand = (0.5em).to-absolute()
  messungen.map(messen => 0.5pt + calc.max(0pt, ..zeilen.map(zeile => {
    let wert = messen(zeile.runs)
    if "label" in zeile { label + abstand + calc.max(label, wert) } else { wert }
  })))
}

// Verteilt `platz` auf Spalten: jede so breit wie die anderen, aber nicht unter ihrem Wert in `unten` und nicht über dem in `oben`.
// Die gemeinsame Breite steht fest, sobald die Summe aufgeht; gesucht wird sie durch Halbieren.
#let gleichmaessig(platz, unten, oben) = {
  let mit(breite) = unten.zip(oben).map(((u, o)) => calc.clamp(breite.pt(), u.pt(), o.pt()) * 1pt)
  let (klein, gross) = (0pt, platz)
  for _ in range(40) {
    let mitte = (klein + gross) / 2
    if mit(mitte).sum() <= platz { klein = mitte } else { gross = mitte }
  }
  mit(klein)
}

// Breite jeder Fußspalte nach ihrem Inhalt. Passt überall alles, sind sie gleich breit. Sonst gibt zuerst nach, was am wenigsten
// stört: Zeilen brechen um, dann eine IBAN, erst zuletzt wird ein Wort getrennt. Keine Spalte ist schmaler als 25 mm.
#let spaltenbreiten(spalten, platz, run-style) = {
  let mindestens = calc.min(25mm.to-absolute(), platz / spalten.len())
  let bedarf = spalten.map(zeilen => spaltenbedarf(zeilen, run-style))
  let unten = spalten.map(_ => mindestens)
  for stufe in range(3) {
    let oben = bedarf.map(b => calc.max(mindestens, b.at(stufe)))
    if oben.sum() > platz { return gleichmaessig(platz, unten, oben) }
    unten = oben
  }
  gleichmaessig(platz, unten, spalten.map(_ => platz))
}

// Die Spalten des Fußes nebeneinander: eigene (footerRows, footerFormatted) oder die automatischen (footer), dazu die
// Registerangaben als weitere Spalte (`register`, je Angabe eine Zeile). look.footerAlign „unten“ stellt die letzten Zeilen
// auf eine Linie (#2046).
#let fussspalten(d, breite, farbe, run-style, register: ()) = {
  set text(size: 7pt, fill: farbe)
  set par(leading: 0.45em)
  let schlicht(inhalt) = (runs: ((text: inhalt, bold: false, italic: false, underline: false),))
  let eigene = d.at("footerRows", default: none)
  let formatiert = d.at("footerFormatted", default: none)
  let spalten = if eigene != none { eigene } else if formatiert != none { formatiert.map(zeilen => zeilen.map(runs => (runs: runs))) } else {
    d.footer.map(zeilen => zeilen.map(schlicht))
  }
  if register.len() > 0 { spalten.push(register.map(schlicht)) }
  let luecke = 6mm
  context {
    let breiten = spaltenbreiten(spalten, (breite - luecke * (spalten.len() - 1)).to-absolute(), run-style)
    grid(
      columns: breiten,
      column-gutter: luecke,
      align: if d.at("look", default: (:)).at("footerAlign", default: "oben") == "unten" { bottom } else { top },
      ..spalten.zip(breiten).map(((zeilen, b)) => footer-layout-col(zeilen, b, run-style)),
    )
  }
}

// Eine auto-Spalte behält bei kurzen Nummern ihre natürliche Breite. Nur eine überlange Nummer
// bekommt einen begrenzten Kasten, damit für Beschreibung und Beträge Platz bleibt.
#let nummernfeld(inhalt, breite) = context {
  if measure(text(inhalt)).width <= breite { inhalt } else { box(width: breite, umbrechbar(inhalt, breite)) }
}
