// Niederschrift einer Einpersonen-GmbH. Texte kommen als Daten, keine Auswertung von Nutzereingaben.
#let d = json(bytes(sys.inputs.data))
#set document(title: d.title, author: d.firma)
#set text(font: "IBM Plex Sans", size: 11pt, lang: "de")
#set par(leading: 0.7em, spacing: 1.2em)
#set page(paper: "a4", margin: 25mm, footer: context align(right, text(size: 8pt)[Seite #counter(page).display()]))
#let titel(body) = text(font: "IBM Plex Sans SmBld", size: 12pt, body)
#titel(d.title)
#v(5mm)
#text(font: "IBM Plex Sans SmBld", d.firma)
#linebreak()
#text(size: 9pt, d.register)
#v(8mm)
#d.einleitung
#v(4mm)
#titel("1. Feststellung des Jahresabschlusses")
#parbreak()
#d.feststellung
#v(4mm)
#titel("2. Ergebnisverwendung")
#parbreak()
#d.vortrag
#parbreak()
#d.verwendung
#v(12mm)
#block(breakable: false)[
  #d.ortDatum
  #v(16mm)
  #line(length: 80mm, stroke: 0.5pt)
  #linebreak()
  #d.name
  #linebreak()
  Unterschrift des Alleingesellschafters
]
#v(10mm)
#text(size: 7pt, fill: rgb("666666"), d.referenz)
