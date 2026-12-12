import { describe, expect, it } from "vitest";
import { plzOrteAusZeilen, QUELLE, quellenvermerk } from "./erzeugen.ts";

/**
 * Beispiele aus DE.txt: gewöhnliche Zeilen, eine Dublette, eine Behörde unter einer PLZ mit Genauigkeit, Potsdam ohne
 * Genauigkeit (steht so auch unter 14469), eine Firma ohne Genauigkeit, eine PLZ nur mit einem Ortsteil im gleichnamigen
 * Ort, eine falsch kodierte Zeile, echte Orte ohne Genauigkeit und eine zu kurze Zeile
 */
const zeilen = [
  "DE\t93047\tRegensburg\tBavaria\tBY\tUpper Palatinate\t093\tKreisfreie Stadt Regensburg\t09362\t49.0\t12.1\t4",
  "DE\t93047\tRegensburg\tBavaria\tBY\tUpper Palatinate\t093\tKreisfreie Stadt Regensburg\t09362\t49.01\t12.11\t4",
  "DE\t93047\tUniversität\tBavaria\tBY\tUpper Palatinate\t093\tKreisfreie Stadt Regensburg\t09362\t48.9994\t12.0937\t",
  "DE\t80331\tMünchen\tBavaria\tBY\tUpper Bavaria\t091\tKreisfreie Stadt München\t09162\t48.1345\t11.571\t4",
  "DE\t01945\tGuteborn\tBrandenburg\tBB\t\t00\tLandkreis Oberspreewald-Lausitz\t12066\t51.4167\t13.9333\t4",
  "DE\t01945\tGrünewald\tBrandenburg\tBB\t\t00\tLandkreis Oberspreewald-Lausitz\t12066\t51.4\t14\t4",
  "DE\t14469\tPotsdam\tBrandenburg\tBB\t\t00\tKreisfreie Stadt Potsdam\t12054\t52.41\t13.03\t4",
  "DE\t14467\tPotsdam\tBrandenburg\tBB\t\t00\tKreisfreie Stadt Potsdam\t12054\t52.403\t13.0626\t",
  "DE\t14467\tFinanzamt Potsdam\tBrandenburg\tBB\t\t00\tKreisfreie Stadt Potsdam\t12054\t52.4\t13.06\t",
  "DE\t15344\tRehfelde\tBrandenburg\tBB\t\t00\tLandkreis Märkisch-Oderland\t12064\t52.53\t13.9\t4",
  "DE\t15345\tRehfelde Rehfelde\tBrandenburg\tBB\t\t00\tLandkreis Märkisch-Oderland\t12064\t52.53\t13.93\t",
  "DE\t50667\tKöln\tNorth Rhine-Westphalia\tNW\tCologne\t053\tKöln, Stadt\t05315\t50.94\t6.96\t4",
  "DE\t50668\tKÃ¶ln\tNorth Rhine-Westphalia\tNW\tCologne\t053\tKöln, Stadt\t05315\t50.95\t6.97\t",
  // Echte Orte ohne Genauigkeit, deren Name nur mit Zusatz vorkommt (#2393): Der Grundname steht anderswo mit Genauigkeit
  "DE\t35066\tFrankenberg (Eder)\tHessen\tHE\tRegierungsbezirk Kassel\t066\tLandkreis Waldeck-Frankenberg\t06635\t51.0585\t8.7833\t4",
  "DE\t09669\tFrankenberg/Sachsen\tSaxony\tSN\t\t00\tLandkreis Mittelsachsen\t14522\t50.9259\t13.0596\t",
  "DE\t06766\tThalheim\tSaxony-Anhalt\tST\t\t00\tAnhalt-Bitterfeld\t15082\t51.6527\t12.2276\t4",
  "DE\t09380\tThalheim / Erzgebirge\tSaxony\tSN\t\t00\tErzgebirgskreis\t14521\t50.7\t12.85\t",
  "DE\t99869\tMühlberg\tThuringia\tTH\t\t00\tLandkreis Gotha\t16067\t50.8683\t10.8232\t4",
  "DE\t04931\tMühlberg (Elbe)\tBrandenburg\tBB\t\t00\tLandkreis Elbe-Elster\t12062\t51.4333\t13.2167\t",
  // Doppelt mit Zusatz („Nienburg (Weser) Nienburg (Weser)“) wie „Rehfelde Rehfelde“
  "DE\t06429\tNienburg (Saale)\tSaxony-Anhalt\tST\t\t00\tSalzlandkreis\t15089\t51.8333\t11.75\t4",
  "DE\t31582\tNienburg (Weser) Nienburg (Weser)\tLower Saxony\tNI\t\t00\tLandkreis Nienburg/Weser\t03256\t52.6537\t9.2221\t",
  // Ein Ort, dessen Name nirgends mit Genauigkeit steht, aber mit einer Lage in ganzen Bogenminuten (48° 15′, 8° 28′)
  "DE\t78664\tEschbronn\tBaden-Württemberg\tBW\tFreiburg Region\t083\tLandkreis Rottweil\t08325\t48.25\t8.4667\t",
  // Eine Firma mit eigener PLZ und der genauen Lage ihrer Anschrift
  "DE\t04350\tBMW\tSaxony\tSN\t\t\tKreisfreie Stadt Leipzig\t14713\t51.4092\t12.4474\t",
  "zu kurz",
];

describe("plzOrteAusZeilen", () => {
  it("nimmt Orte mit Genauigkeit, sonst nur Ortsnamen ohne Firmen, repariert Umlaute und sortiert", () => {
    expect(plzOrteAusZeilen(zeilen)).toEqual({
      "01945": ["Grünewald", "Guteborn"],
      "04931": ["Mühlberg (Elbe)"],
      "06766": ["Thalheim"],
      "09380": ["Thalheim/Erzgebirge"],
      "09669": ["Frankenberg/Sachsen"],
      "14467": ["Potsdam"],
      "14469": ["Potsdam"],
      "15344": ["Rehfelde"],
      "15345": ["Rehfelde"],
      "06429": ["Nienburg (Saale)"],
      "31582": ["Nienburg (Weser)"],
      "35066": ["Frankenberg (Eder)"],
      "50667": ["Köln"],
      "50668": ["Köln"],
      "78664": ["Eschbronn"],
      "80331": ["München"],
      "93047": ["Regensburg"],
      "99869": ["Mühlberg"],
    });
  });

  it("hält Datenstand und SHA-256 der Quelldatei fest", () => {
    expect(quellenvermerk(new TextEncoder().encode("abc"), "Wed, 09 Dec 2026 02:52:33 GMT")).toEqual({
      quelle: QUELLE,
      stand: "2026-12-09T02:52:33.000Z",
      sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    });
    expect(quellenvermerk(new Uint8Array(), null).stand).toBeNull();
  });

  it("gibt für keine Zeilen ein leeres Objekt", () => {
    expect(plzOrteAusZeilen([])).toEqual({});
  });
});
