"""Doku für Sprachmodelle und Agenten: jede Seite auch als Markdown, dazu llms.txt (https://llmstxt.org/).

Neben jeder Seite liegt ihre Quelle aus docs/ unter derselben Adresse mit .md statt .html
(https://haben.app/rechnungen.md), mit eigenem Front Matter (Titel, Beschreibung, Adresse der Seite).
GitHub Pages liefert nur fertige Dateien aus und kann nicht nach dem Accept-Kopf wählen; darum verweist
jede Seite im Kopf mit <link rel="alternate" type="text/markdown"> auf ihre Fassung (overrides/main.html).
Relative Links in der Quelle (bank.md#abschnitt) zeigen so auf die Markdown-Fassung der anderen Seite.

llms.txt listet die Seiten in der Reihenfolge der Navigation (mkdocs.yml, nav) mit Titel und Beschreibung;
Seiten außerhalb der Navigation (Entscheidungen unter adr/) stehen unter „Optional“. Titel und Beschreibung
kommen aus der gebauten Seite, also aus demselben Front Matter wie für Suchmaschinen. Seiten mit noindex
(404, Weiterleitungen) bekommen keine Markdown-Fassung und stehen nicht in llms.txt.

Aufruf nach dem Build: python scripts/doku-llms/haben_doku_llms.py docs site mkdocs.yml https://haben.app/
"""

import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

ERKLAERUNG = (
    "Haben ist eine Open-Source-Buchhaltung zum Selbsthosten. Die Doku ist auf Deutsch. "
    "Jede Seite gibt es auch als Markdown: dieselbe Adresse mit .md statt .html."
)


class _Kopf(HTMLParser):
    """Liest die <meta>-Elemente einer gebauten Seite (overrides/main.html)."""

    def __init__(self):
        super().__init__()
        self.meta = {}

    def handle_starttag(self, tag, attrs):
        if tag != "meta":
            return
        a = dict(attrs)
        schluessel = a.get("property") or a.get("name")
        if schluessel and schluessel not in self.meta and a.get("content") is not None:
            self.meta[schluessel] = a["content"]


def seite_lesen(html: str) -> dict:
    """Titel, Beschreibung und noindex einer gebauten Seite.

    Der Titel ist og:title ohne den Namen der Website davor („Haben: “), wie im Front Matter.
    """
    kopf = _Kopf()
    kopf.feed(html)
    titel = kopf.meta.get("og:title", "")
    praefix = f"{kopf.meta.get('og:site_name', '')}: "
    if titel.startswith(praefix):
        titel = titel[len(praefix):]
    return {
        "titel": titel,
        "beschreibung": " ".join(kopf.meta.get("description", "").split()),
        "noindex": "noindex" in kopf.meta.get("robots", ""),
    }


def ohne_front_matter(text: str) -> str:
    """Die Quelle ohne den Block zwischen den ersten beiden ---."""
    if text.startswith("---\n"):
        ende = text.find("\n---\n", 3)
        if ende != -1:
            return text[ende + 5 :].lstrip("\n")
    return text


def seiten_adresse(rel: Path, site_url: str) -> str:
    """Adresse der HTML-Seite; die Startseite ist site_url selbst (scripts/doku-startseite)."""
    html = rel.with_suffix(".html").as_posix()
    return site_url if html == "index.html" else site_url + html


def markdown_schreiben(docs: Path, site: Path, site_url: str) -> dict:
    """Schreibt site/<seite>.md für jede gebaute Seite ohne noindex.

    Gibt {Pfad der Quelle relativ zu docs: Angaben aus seite_lesen} der geschriebenen Seiten zurück.
    """
    seiten = {}
    for quelle in sorted(docs.rglob("*.md")):
        rel = quelle.relative_to(docs)
        html = site / rel.with_suffix(".html")
        if not html.is_file():
            continue
        info = seite_lesen(html.read_text(encoding="utf-8"))
        if info["noindex"]:
            continue
        kopf = "\n".join(
            [
                "---",
                f"title: {json.dumps(info['titel'], ensure_ascii=False)}",
                f"description: {json.dumps(info['beschreibung'], ensure_ascii=False)}",
                f"url: {seiten_adresse(rel, site_url)}",
                "---",
                "",
                "",
            ]
        )
        ziel = site / rel
        ziel.write_text(kopf + ohne_front_matter(quelle.read_text(encoding="utf-8")), encoding="utf-8")
        seiten[rel.as_posix()] = info
    return seiten


_NAV_ZEILE = re.compile(r'^( *)- (?:"([^"]*)"|([^:]+?)):\s*(\S*)\s*$')


def nav_lesen(mkdocs: str) -> list:
    """Die Navigation aus mkdocs.yml als [(Gruppen, Datei)], ohne YAML-Bibliothek.

    Gruppen sind die Namen der Ebenen über der Seite; ein Eintrag ohne Datei ist eine Gruppe.
    """
    eintraege, gruppen, in_nav = [], [], False
    for zeile in mkdocs.splitlines():
        if zeile.startswith("nav:"):
            in_nav = True
            continue
        if not in_nav or not zeile.strip():
            continue
        if not zeile.startswith((" ", "-")):
            break
        treffer = _NAV_ZEILE.match(zeile)
        if not treffer:
            raise ValueError(f"Zeile der Navigation nicht erkannt: {zeile!r}")
        tiefe = len(treffer.group(1))
        name = treffer.group(2) if treffer.group(2) is not None else treffer.group(3)
        datei = treffer.group(4)
        gruppen = [g for g in gruppen if g[0] < tiefe]
        if datei:
            eintraege.append((tuple(g[1] for g in gruppen), datei))
        else:
            gruppen.append((tiefe, name))
    return eintraege


def _zeile(rel: str, info: dict, site_url: str) -> str:
    link = f"- [{info['titel']}]({site_url}{rel})"
    return f"{link}: {info['beschreibung']}" if info["beschreibung"] else link


def llms_txt(nav: list, seiten: dict, site_url: str, site_name: str) -> str:
    """llms.txt: Startseite als Zusammenfassung, dann je oberster Gruppe der Navigation ein Abschnitt.

    Seiten ganz oben in der Navigation (Start, Übersicht) stehen unter „Einstieg“, Seiten außerhalb unter „Optional“.
    """
    start = seiten.get("index.md", {"beschreibung": ""})
    teile = [f"# {site_name}", ""]
    if start["beschreibung"]:
        teile += [f"> {start['beschreibung']}", ""]
    teile += [ERKLAERUNG, ""]
    abschnitte, gelistet = {}, set()
    for gruppen, datei in nav:
        if datei not in seiten or datei in gelistet:
            continue
        gelistet.add(datei)
        abschnitte.setdefault(gruppen[0] if gruppen else "Einstieg", []).append(_zeile(datei, seiten[datei], site_url))
    rest = [_zeile(rel, seiten[rel], site_url) for rel in sorted(seiten) if rel not in gelistet]
    if rest:
        abschnitte["Optional"] = rest
    for titel, zeilen in abschnitte.items():
        teile += [f"## {titel}", "", *zeilen, ""]
    return "\n".join(teile)


def adresse_oder_vorgabe(adresse: str) -> str:
    """Wie site_url in mkdocs.yml: ohne DOKU_URL (leeres Argument) gilt haben.app."""
    return adresse or "https://haben.app/"


def site_name_lesen(mkdocs: str) -> str:
    treffer = re.search(r"^site_name:\s*(.+?)\s*$", mkdocs, flags=re.M)
    return treffer.group(1) if treffer else ""


if __name__ == "__main__":
    docs, site, mkdocs_datei, adresse = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]), sys.argv[4]
    adresse = adresse_oder_vorgabe(adresse)
    mkdocs = mkdocs_datei.read_text(encoding="utf-8")
    nav = nav_lesen(mkdocs)
    fehlend = [datei for _, datei in nav if not (docs / datei).is_file()]
    if fehlend:
        sys.exit(f"Seiten aus der Navigation fehlen in {docs}: {', '.join(fehlend)}")
    seiten = markdown_schreiben(docs, site, adresse)
    (site / "llms.txt").write_text(llms_txt(nav, seiten, adresse, site_name_lesen(mkdocs)), encoding="utf-8")
    print(f"{len(seiten)} Seiten als Markdown und llms.txt geschrieben")
