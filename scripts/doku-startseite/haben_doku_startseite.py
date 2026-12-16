"""Startseite der Doku unter https://haben.app/ statt https://haben.app/index.html.

Mit use_directory_urls: false (mkdocs.yml) heißt die Startseite index.html, und Zensical schreibt
diese Adresse in den Canonical-Link, in og:url und in die Sitemap. Links von außen zeigen aber auf
https://haben.app/; Google wählt dann / als kanonisch und meldet index.html in der Search Console
als „Duplikat – Google hat eine andere Seite als der Nutzer als kanonische Seite bestimmt“.
Das Theme setzt den Canonical-Link außerhalb eines eigenen Blocks, darum hier nach dem Build.

Auch die robots.txt zeigt auf die Adresse: Haben AT baut dieselbe Doku unter einer eigenen Adresse (DOKU_URL).

Seiten mit noindex (404, Weiterleitungen mit weiterleitung: im Front Matter) nimmt Zensical trotzdem in die Sitemap auf;
noindex_aus_sitemap entfernt sie dort.

Aufruf nach dem Build: python scripts/doku-startseite/haben_doku_startseite.py site https://haben.app/
"""

import re
import sys
from pathlib import Path


def startseite_umstellen(site: Path, site_url: str) -> int:
    """Ersetzt site_url + "index.html" durch site_url in index.html und sitemap.xml.

    Nur die ganze Adresse in Anführungszeichen oder im <loc>-Element; andere Seiten bleiben, wie sie
    sind. Gibt die Zahl der Ersetzungen zurück.
    """
    alt = f"{site_url}index.html"
    ersetzungen = (
        (site / "index.html", (f'"{alt}"', f'"{site_url}"')),
        (site / "sitemap.xml", (f"<loc>{alt}</loc>", f"<loc>{site_url}</loc>")),
    )
    anzahl = 0
    for datei, (vorher, nachher) in ersetzungen:
        text = datei.read_text(encoding="utf-8")
        anzahl += text.count(vorher)
        datei.write_text(text.replace(vorher, nachher), encoding="utf-8")
    return anzahl


def robots_umstellen(site: Path, site_url: str) -> int:
    """Setzt die Zeile "Sitemap: …" in robots.txt auf site_url + "sitemap.xml". Gibt die Zahl der Zeilen zurück."""
    datei = site / "robots.txt"
    neu = f"Sitemap: {site_url}sitemap.xml"
    text, anzahl = re.subn(r"^Sitemap: .*$", lambda _: neu, datei.read_text(encoding="utf-8"), flags=re.M)
    datei.write_text(text, encoding="utf-8")
    return anzahl


def noindex_aus_sitemap(site: Path, site_url: str) -> int:
    """Entfernt die <url>-Einträge der Seiten mit <meta name="robots" content="noindex"> aus sitemap.xml.

    Gibt die Zahl der entfernten Einträge zurück.
    """
    datei = site / "sitemap.xml"
    text = datei.read_text(encoding="utf-8")
    anzahl = 0
    for seite in sorted(site.glob("*.html")):
        if 'name="robots" content="noindex"' not in seite.read_text(encoding="utf-8"):
            continue
        eintrag = rf"[ \t]*<url>\s*<loc>{re.escape(site_url + seite.name)}</loc>.*?</url>\n?"
        text, n = re.subn(eintrag, "", text, flags=re.S)
        anzahl += n
    datei.write_text(text, encoding="utf-8")
    return anzahl


if __name__ == "__main__":
    seite, adresse = Path(sys.argv[1]), sys.argv[2]
    print(f"{startseite_umstellen(seite, adresse)} Adressen der Startseite und {robots_umstellen(seite, adresse)} Sitemap-Zeile in robots.txt auf {adresse}")
    print(f"{noindex_aus_sitemap(seite, adresse)} Seiten mit noindex aus der Sitemap genommen")
