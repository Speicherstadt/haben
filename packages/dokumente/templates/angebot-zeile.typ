// Angebot (#358): Optionale und alternative Positionen zählen nicht zur Angebotssumme. Ihre Zellen stehen in der Farbe der
// Beschriftungen und kursiv, eine Alternative eingerückt unter ihrer Hauptposition, unter dem Betrag der Hinweis. Ohne
// `kind` (jede Rechnung, jede reguläre Position) bleibt die Zeile, wie sie ist.
// zeile: Zellen der Position; beschreibung: Index der Zelle mit der Bezeichnung; betrag: Index der Zelle mit dem Betrag,
// none ohne Preise (Lieferschein)
#let angebots-zeile(l, zeile, farbe, hinweis, beschreibung: 1, betrag: auto) = {
  let art = l.at("kind", default: none)
  if art == none { return zeile }
  let letzte = if betrag == auto { zeile.len() - 1 } else { betrag }
  zeile.enumerate().map(((i, zelle)) => {
    let gedaempft = text(fill: farbe, emph(zelle))
    if i == beschreibung and art == "alternative" { pad(left: 3mm, gedaempft) }
    else if i == letzte and hinweis != none { stack(spacing: 1mm, gedaempft, text(size: 0.8em, fill: farbe, hinweis)) }
    else { gedaempft }
  })
}
