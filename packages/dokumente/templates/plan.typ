// Planung (#1611) quer auf A4: Kopf und die Tabelle mit allen Monaten auf der ersten Seite, ab einer neuen Seite Planherkunft und
// „Nicht eingeplant“, am Ende die Hinweise. Alle Texte und Beträge kommen fertig formatiert als JSON über sys.inputs.data.

#let d = json(bytes(sys.inputs.data))
#import "barrierefreiheit.typ": titel-h1
#import "footer-format.typ": zellentext

#let ink = rgb(d.palette.ink)
#let muted = rgb(d.palette.muted)
#let rule = rgb(d.palette.rule)

#let semibold(body) = text(font: "IBM Plex Sans SmBld", body)

#set document(title: d.docTitle, author: d.author)
#set text(font: "IBM Plex Sans", size: 8pt, fill: ink, lang: "de", region: "de", number-type: "lining", number-width: "tabular")
#set par(leading: 0.5em, spacing: 0.8em)
#set page(
  paper: "a4",
  flipped: true,
  margin: (top: 15mm, bottom: 15mm, left: 15mm, right: 15mm),
  footer: context {
    set text(size: 0.85em, fill: muted)
    grid(
      columns: (1fr, auto),
      [#d.erstellt · #d.title],
      [Seite #counter(page).display() von #counter(page).final().first()],
    )
  },
)

// Überschriften der Stufe 2 (Planherkunft, Nicht eingeplant, Hinweise) im Schnitt der Vorlage statt der Größen von Typst
#show heading.where(level: 2): it => block(above: 1.2em, below: 0.8em, semibold(text(size: 1.5em, it.body)))

// Titel und Untertitel stehen in einer Zeile und sind zusammen die Überschrift
#titel-h1[#semibold(text(size: 1.75em, d.title))
#h(3mm)
#text(fill: muted, d.untertitel)]

#v(1mm)
#table(
  columns: (auto, 1fr, auto, 1fr),
  stroke: (x, y) => (bottom: 0.4pt + rule),
  inset: (x: 0.6em, y: 0.5em),
  ..d.kopf.map(k => (text(fill: muted, k.label), k.wert)).flatten(),
  ..if calc.odd(d.kopf.len()) { ([], []) } else { () },
)

#v(3mm)
#if d.warnung != none { block(semibold(d.warnung)) }
// Über der Tabelle: Wer TEUR liest, muss es vor der ersten Zahl wissen
#text(fill: muted, d.einheit)
#table(
  columns: (1fr,) + (auto,) * (d.spalten.len() - 1),
  align: (x, y) => if x == 0 { left + bottom } else { right + bottom },
  stroke: (x, y) => if y == 0 { (bottom: 0.6pt + ink) } else if d.zeilen.at(y - 1).art != "zeile" { (top: 0.6pt + ink, bottom: 0.4pt + rule) } else { (bottom: 0.4pt + rule) },
  // Schmaler als in der BWA: bis zu zwölf Monate stehen nebeneinander
  inset: (x: 0.45em, y: 0.42em),
  table.header(..d.spalten.map(s => text(fill: muted, s))),
  ..d.zeilen.map(z => z.zellen.map(c => if z.art == "zeile" { c } else { semibold(c) })).flatten(),
)

#if d.teile.len() > 0 { pagebreak() }
#for teil in d.teile {
  heading(level: 2, outlined: false, teil.titel)
  table(
    columns: (1fr, 1fr, 1.4fr, auto),
    align: (x, y) => if x == 3 { right + bottom } else { left + bottom },
    stroke: (x, y) => if y == 0 { (bottom: 0.6pt + ink) } else { (bottom: 0.4pt + rule) },
    inset: (x: 0.7em, y: 0.42em),
    table.header(..teil.spalten.map(s => text(fill: muted, s))),
    ..teil.zeilen.map(z => z.enumerate().map(((i, c)) => if i in teil.frei { zellentext(c) } else { c })).flatten(),
  )
}

#heading(level: 2, outlined: false, "Hinweise")
#for h in d.hinweise { block(text(fill: muted, h)) }
