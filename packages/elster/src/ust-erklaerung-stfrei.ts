import type { Cents } from "@haben/core";
import type { XmlNode } from "./erklaerung.ts";
import type { UstErklaerungFigures } from "./ust-erklaerung.ts";
import { wholeEuros } from "./xml.ts";

const kz = (wert: Cents | undefined) => wert ?? 0;

/**
 * Steuerfreie Umsätze: mit Vorsteuerabzug die Kz 41 und 43 (Summenzeile entfällt ab 2025, USt_30415 bis 2024),
 * ohne Vorsteuerabzug die Zeilen 46 und 47 (Kz 48). Ab 2025 fällt deren Summenzeile E3104601 weg; die Zeile 49
 * (E3104901/02, zum Gesamtumsatz gehörende) übermittelt Haben nicht.
 */
export function ust2aStfrei(f: UstErklaerungFigures, year: number): XmlNode | false {
  const weitere = kz(f.kz43) !== 0 || kz(f.kz43Nr2bis7) !== 0;
  const mit = kz(f.kz41) !== 0 || weitere;
  const ohne = kz(f.kz48Zeile46) !== 0 || kz(f.kz48Zeile47) !== 0;
  return (
    (mit || ohne) && [
      "Ums_stfrei",
      [
        [
          "Tabelle",
          [
            mit && [
              "Mit_VoSt_Abz",
              [
                kz(f.kz41) !== 0 && ["Ig_Lfg", [["E3103301", wholeEuros(f.kz41!)]]],
                weitere && [
                  "Ums_stfrei_weit",
                  [
                    kz(f.kz43) !== kz(f.kz43Nr2bis7) && ["E3103801", wholeEuros(kz(f.kz43) - kz(f.kz43Nr2bis7))],
                    kz(f.kz43Nr2bis7) !== 0 && ["E3103901", f.kz43Nr2bis7Vorschrift || "4 Nr. 2 bis 7"],
                    kz(f.kz43Nr2bis7) !== 0 && ["E3103902", wholeEuros(f.kz43Nr2bis7!)],
                    year <= 2024 && ["E3104201", wholeEuros(f.kz43!)],
                  ],
                ],
              ],
            ],
            ohne && [
              "Ohne_VoSt_Abz",
              [
                [
                  "Nicht_Ges_Ums",
                  [
                    kz(f.kz48Zeile46) !== 0 && ["E3104401", wholeEuros(f.kz48Zeile46!)],
                    kz(f.kz48Zeile47) !== 0 && ["E3104501", f.kz48Zeile47Nummern ?? ""],
                    kz(f.kz48Zeile47) !== 0 && ["E3104502", wholeEuros(f.kz48Zeile47!)],
                    // Bis 2024 die Summe der Zeilen 46 und 47 aus den jeweils abgeschnittenen Werten
                    year <= 2024 && ["E3104601", `${Number(wholeEuros(f.kz48Zeile46 ?? 0)) + Number(wholeEuros(f.kz48Zeile47 ?? 0))}`],
                  ],
                ],
              ],
            ],
          ],
        ],
      ],
    ]
  );
}
