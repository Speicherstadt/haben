import type { Kontenrahmen } from "./datev-konten.ts";

/*
 * Konten mit Steuerautomatik (AV „Automatische Errechnung der Vorsteuer“, AM „Automatische Errechnung der Umsatzsteuer“).
 * Quelle: DATEV-Kontenrahmen SKR 03 und SKR 04, gültig für 2026 (Art.-Nr. 11174 und 11175), Spalte „Zusatzfunktionen“
 * und die Bezeichnung des Kontos mit Satz und Art.
 *
 * Je Eintrag Konto oder Bereich, dann die Art und der Satz in Prozent (`rate` in Basispunkten):
 * - U: Umsatzsteuer, V: Vorsteuer; der Betrag ist brutto gebucht.
 * - B: § 13b UStG, E: innergemeinschaftlicher Erwerb; „x % Vorsteuer und x % Umsatzsteuer“, der Betrag ist netto, beide
 *   Steuern kommen dazu.
 * - X: Automatik, die Haben nicht nachrechnet: ohne Vorsteuerabzug, § 13a, Dreiecksgeschäft, Neufahrzeuge und Sätze außer
 *   7 und 19 % (5 und 16 % aus 2020, 5,5, 7,8 und 9,0 % nach § 24 UStG).
 * AM-Konten ohne Steuer (steuerfreie Erlöse, 0 %) stehen nicht darin: Dort rechnet DATEV keine Steuer heraus.
 */
const KONTEN: Record<Kontenrahmen, string> = {
  SKR03: `
    1511 V7 1512 X 1517 X 1518 V19 1711 U7 1712 X 1717 X 1718 U19 2401 U7 2403 U7 2406 U19 2408 U19 2431 U7 2436 U19 2752 U19
    3010-3019 V7 3030-3039 V19 3060 E7 3062-3063 E19 3066 X 3067 X 3070 X 3071 X 3075 X 3076 X 3089 X 3091 V7 3092 V19
    3106 V19 3108 V7 3110 B7 3113 B7 3115 B7 3120-3121 B19 3123 B19 3125-3126 B19 3130 X 3133 X 3135 X 3140-3141 X 3143 X
    3145-3146 X 3151 B19 3154 X 3300-3309 V7 3347 V7 3400-3409 V19 3418 V19 3420-3424 E7 3425-3429 E19 3430 X 3435 X 3440 X
    3505-3509 X 3540-3549 X 3553 X 3560 X 3565 X 3710-3711 V7 3714 V7 3715 V19 3717 E7 3718 E19 3720-3721 V19 3724 E7
    3725 E19 3731 V7 3734 V7 3736 V19 3738 V19 3741 E19 3743 E7 3746 E7 3748 E19 3750-3751 V7 3754 V7 3755 V19 3760-3761 V19
    3780-3781 V7 3784 V7 3785 V19 3787 X 3790-3791 V19 3792 X 3793 X 3794 X 3795 X 3798 X
    8191 U19 8198 U19 8199 U19 8300-8309 U7 8310-8314 U7 8315-8319 U19 8334 U7 8340-8349 X 8400-8409 U19 8410-8419 U19
    8449 U19 8519 U19 8591 U7 8595 U19 8611 U19 8613 U19 8630-8634 U7 8640-8644 U19 8649 X 8708 U19 8709 U19 8710-8711 U7
    8720-8721 U19 8725 U7 8726 U19 8731 U7 8736 U19 8746 U7 8748 U19 8750-8751 U7 8760-8761 U19 8780-8781 U7 8790-8791 U19
    8801-8806 U19 8820-8825 U19 8850 U19 8910-8913 U19 8915-8916 U7 8917 U7 8920 U19 8921 U19 8922 U19 8925-8927 U19
    8930 U7 8931 U7 8932 U7 8933 U7 8935-8937 U19 8940-8943 U19 8945-8946 U7 8947 U7`,
  SKR04: `
    1181 V7 1182 X 1184 X 1186 V19 3260 U7 3261 X 3270 X 3272 U19 4133 U19 4134 U19 4136 U19 4300-4309 U7 4310-4314 U7
    4315-4319 U19 4334 U7 4340-4349 X 4400-4409 U19 4410-4419 U19 4449 U19 4569 U19 4610-4615 U7 4616 U7 4620-4626 U19
    4630-4635 U7 4636 U7 4640-4644 U19 4645 U19 4646 U19 4650-4655 U7 4656 U7 4660-4666 U19 4670-4675 U7 4676 U7
    4680-4684 U19 4686-4687 U19 4708 U19 4709 U19 4710-4711 U7 4720-4721 U19 4725 U7 4726 U19 4731 U7 4736 U19 4746 U7
    4748 U19 4750-4751 U7 4760-4761 U19 4780-4781 U7 4790-4791 U19 4834 X 4836 U19 4845 U19 4862 U19 4865 U19 4941 U7
    4945 U19 4947 U19 4948 U19
    5110-5119 V7 5130-5139 V19 5160 E7 5162-5163 E19 5166 X 5167 X 5170 X 5171 X 5175 X 5176 X 5189 X 5191 V7 5192 V19
    5300-5309 V7 5347 V7 5400-5409 V19 5418 V19 5420-5424 E7 5425-5429 E19 5430 X 5435 X 5440 X 5505-5509 X 5540-5549 X
    5553 X 5560 X 5565 X 5710-5711 V7 5714 V7 5715 V19 5717 E7 5718 E19 5720-5721 V19 5724 E7 5725 E19 5731 V7 5734 V7
    5736 V19 5738 V19 5741 E19 5743 E7 5746 E7 5748 E19 5750-5751 V7 5754 V7 5755 V19 5760-5761 V19 5780-5781 V7 5784 V7
    5785 V19 5787 X 5790-5791 V19 5792 X 5793 X 5794 X 5795 X 5798 X 5906 V19 5908 V7 5910 B7 5913 B7 5915 B7 5920-5921 B19
    5923 B19 5925-5926 B19 5930 X 5933 X 5935 X 5940-5941 X 5943 X 5945-5946 X 5951 B19 5954 X
    6281 U7 6286 U19 6885 U19 6931 U7 6933 U7 6936 U19 6938 U19`,
};

/*
 * Kontenbereiche mit der Zusatzfunktion KU „Keine Errechnung der Umsatzsteuer möglich“, die der Kontenrahmen über den
 * Kontenklassen nennt (DATEV-Kontenrahmen SKR 03 und SKR 04, gültig für 2026, Art.-Nr. 11174 und 11175, „Erläuterungen
 * zu den Kontenfunktionen“). Auf diesen Konten rechnet DATEV keine Steuer, ein Steuerschlüssel gilt der anderen Seite,
 * außer diese ist ein Personenkonto (zielseite in datev-steuer.ts).
 */
const KU: Record<Kontenrahmen, string> = {
  SKR03: `
    0600-0800 0809 0819-0963 0968-0969 0987-0989 0996-0999 1000-1371 1373-1509 1513-1516 1519-1709 1713-1716 1725-1868
    1870-1878 1880-1999 2310-2319 2481 2660-2669 2727-2729 2737-2741 2841 2865 2867 3029 3107 3109 3349 3950-3999 4510-4519
    7000-7999 8192-8193 8604 8614 8905-8906 8918-8919 8924 8929 8939 8949-8999 9000-9998`,
  SKR04: `
    0050-0089 1000-1179 1200-1486 1488-1899 2000-2308 2310-2318 2320-2328 2330-2338 2340-2348 2350-2358 2360-2368 2370-2378
    2380-2388 2390-2398 2400-2900 2908-2999 3000-3069 3079-3084 3100-3249 3300-3899 4137-4138 4605 4619 4637-4639 4659 4679
    4689-4699 4800-4829 4838 4840 4843 4846-4847 4855-4859 4927-4929 4935-4939 4949 5349 5860-5899 5907-5909 6895-6899
    7685-7689 7705 7725 7751 7781 9000-9998`,
};

const bereiche = (text: string): [number, number][] =>
  text
    .trim()
    .split(/\s+/)
    .map((teil) => {
      const [von, bis = von] = teil.split("-");
      return [Number(von), Number(bis)];
    });

const OHNE_STEUER: Record<Kontenrahmen, [number, number][]> = { SKR03: bereiche(KU.SKR03), SKR04: bereiche(KU.SKR04) };

/** Vierstelliges Sachkonto mit KU: DATEV kann auf ihm keine Umsatzsteuer errechnen */
export function datevOhneSteuer(kontenrahmen: Kontenrahmen, konto: string): boolean {
  const n = Number(konto);
  return OHNE_STEUER[kontenrahmen].some(([von, bis]) => n >= von && n <= bis);
}

/** Wie DATEV die Steuer einer Zeile rechnet: Umsatz- oder Vorsteuer aus dem Bruttobetrag, § 13b oder innergemeinschaftlicher Erwerb dazu */
export type DatevSteuerArt = "ust" | "vorsteuer" | "13b" | "ige";

export interface DatevSteuersatz {
  art: DatevSteuerArt;
  /** Basispunkte */
  rate: 700 | 1900;
}

const ART: Record<string, DatevSteuerArt> = { U: "ust", V: "vorsteuer", B: "13b", E: "ige" };

function lesen(text: string): Map<string, DatevSteuersatz | "unbekannt"> {
  const konten = new Map<string, DatevSteuersatz | "unbekannt">();
  const teile = text.trim().split(/\s+/);
  for (let i = 0; i < teile.length; i += 2) {
    const [von, bis = von] = teile[i]!.split("-");
    const code = teile[i + 1]!;
    const wert: DatevSteuersatz | "unbekannt" = code === "X" ? "unbekannt" : { art: ART[code[0]!]!, rate: (Number(code.slice(1)) * 100) as 700 | 1900 };
    for (let konto = Number(von); konto <= Number(bis); konto++) konten.set(String(konto).padStart(4, "0"), wert);
  }
  return konten;
}

const AUTOMATIK: Record<Kontenrahmen, Map<string, DatevSteuersatz | "unbekannt">> = { SKR03: lesen(KONTEN.SKR03), SKR04: lesen(KONTEN.SKR04) };

/**
 * Steuerautomatik eines vierstelligen Sachkontos: Art und Satz, „unbekannt“ für eine Automatik, die Haben nicht nachrechnet,
 * null ohne Automatik.
 */
export function datevAutomatik(kontenrahmen: Kontenrahmen, konto: string): DatevSteuersatz | "unbekannt" | null {
  return AUTOMATIK[kontenrahmen].get(konto) ?? null;
}
