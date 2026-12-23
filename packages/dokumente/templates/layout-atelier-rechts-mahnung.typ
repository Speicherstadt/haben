// Atelier, Fuß rechts (#113) für Mahnungen: wie Atelier, aber Angaben zum Beleg und Fuß in einer Randspalte rechts, getrennt durch eine
// Haarlinie in der Akzentfarbe ab Höhe der Absenderzeile. Display-Serif Cormorant Garamond. Nach DIN 5008 Form B.
#import "layout-basis.typ": *

#let serif = "Cormorant Garamond"
#let gesperrt(body, farbe: muted) = text(size: 6.6pt, fill: farbe, tracking: 0.14em, upper(body))
#let haar = 0.35pt + accent
#let spalte-x = 158mm
#let spalte-breite = 42mm
// Linie mittig zwischen Brief und Randspalte, je 4 mm Luft
#let linie-x = spalte-x - 4mm
#let rechts-rand = 210mm - (linie-x - 4mm)

#let fuss-spalte(gestapelt) = {
  set text(size: 7.2pt, fill: muted)
  set par(leading: 0.5em)
  // Bündige Werte (footerRows): die Beschriftung über dem Wert, gesetzt wie die Angaben zum Beleg darüber; ohne Platz in einer Zeile
  let spalten = footer-sidebar-cols(spalte-breite, l => gesperrt(l), gestapelt: gestapelt)
  stack(spacing: 4.5mm, ..spalten, ..if legal != none { (text(size: 6.6pt, legal.split(" · ").map(z => einpassen(z, spalte-breite)).join(linebreak())),) })
}

#let randdaten = box(width: spalte-breite, stack(spacing: 3.6mm, ..d.meta.map(m => stack(spacing: 1.3mm, gesperrt(m.label), text(font: serif, size: 10.5pt, context umbrechbar(zusammen(m.value), spalte-breite))))))

#set document(title: d.docTitle, author: d.author)
#set text(font: font.regular, size: 9pt, fill: ink, lang: "de", region: "de", number-type: "lining", number-width: "tabular")
#set par(leading: 0.62em, spacing: 1em)
#set page(
  paper: "a4",
  margin: (top: oben, bottom: 22mm, left: links, right: rechts-rand),
  foreground: entwurf-vermerk(d.at("draft", default: none)),
  background: context {
    let bild = d.at("background", default: none)
    if bild != none and (look.backgroundPages == "alle" or counter(page).get().first() == 1) {
      place(top + left, image(bild, width: 100%, height: 100%, fit: "cover"))
    }
    if look.foldMarks {
      place(top + left, dx: 4mm, dy: 105mm, line(length: 4mm, stroke: 0.4pt + rule))
      place(top + left, dx: 4mm, dy: 148.5mm, line(length: 6mm, stroke: 0.4pt + rule))
      place(top + left, dx: 4mm, dy: 210mm, line(length: 4mm, stroke: 0.4pt + rule))
    }
    place(top + left, dx: linie-x, dy: 58mm, line(angle: 90deg, length: 297mm - 58mm - 16mm, stroke: haar))
    place(bottom + left, dx: spalte-x, dy: -16mm, sidebar-footer(spalte-breite, fuss-spalte, randdaten, 45mm + 17.7mm - 3.9mm))
  },
  footer: seitenzahl(),
)

// Kopf: Logo rechts in der Randspalte und Name in der Serif links; Logo links und Name rechts bündig mit der Randspalte;
// in der Mitte steht nur das Logo
#if d.at("logo", default: none) != none and logo-stelle != "rechts" {
  logo(rand: rechts-rand)
  if logo-stelle == "links" {
    let breite = spalte-x + spalte-breite - links
    let name = text(font: serif, size: 21pt, tracking: 0.02em, d.author)
    place(top + left, dy: 2mm, box(width: breite, align(right, kopf-name(name, breite: breite - look.logoWidth * 1mm - 6mm))))
  }
} else {
  if d.at("logo", default: none) != none {
    place(top + left, dx: spalte-x - links, box(width: spalte-breite, logo-bild(d.logo, d.author, look.logoHeight * 1mm, spalte-breite)))
  }
  place(top + left, dy: 2mm, kopf-name(text(font: serif, size: 21pt, tracking: 0.02em, d.author)))
}
#anschrift()
// Angaben zum Beleg in der Randspalte, ab Höhe der Anschrift, jede Länge
#place(top + left, dx: spalte-x - links, dy: 45mm - oben + 17.7mm - 3.9mm, randdaten)
#bis-betreff()
#titel-h1(groesse: 36pt, text(font: serif, d.title))
#if d.reference != none { v(-1mm); text(fill: muted, zellentext(d.reference)) }
#v(7mm)
#let kopf(body) = gesperrt(body)
#let linien(x, y) = if y == 0 { (bottom: haar) } else { (bottom: 0.3pt + rule) }
#mahnung-inhalt(kopf: kopf, stroke: linien)
