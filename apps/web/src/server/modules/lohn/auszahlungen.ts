import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { gebuchteAbrechnungen } from "./buchung.ts";

/** Eine auszuzahlende Abrechnung eines Monats, mit der Bankverbindung aus den Stammdaten */
export interface LohnAuszahlung {
  payslipId: string;
  employeeId: string;
  name: string;
  year: number;
  month: number;
  zahltag: string;
  amount: number;
  /** IBAN aus den Stammdaten, leer ohne */
  iban: string;
  /** Die Stammdaten nennen eine andere IBAN als die festgeschriebene Abrechnung */
  ibanGeaendert: boolean;
  /** Ob die Abrechnung gebucht ist, also im Saldo der Lohnverbindlichkeiten steckt */
  gebucht: boolean;
}

/** Festgeschriebene, nicht stornierte Abrechnungen des Monats mit Auszahlung, nach Personalnummer (#2889) */
export async function lohnAuszahlungen(year: number, month: number): Promise<LohnAuszahlung[]> {
  const rows = await db
    .select({ p: schema.payslips, e: schema.employees })
    .from(schema.payslips)
    .innerJoin(schema.employees, eq(schema.employees.id, schema.payslips.employeeId))
    .leftJoin(schema.payslipCancellations, eq(schema.payslipCancellations.payslipId, schema.payslips.id))
    .where(and(eq(schema.payslips.year, year), eq(schema.payslips.month, month), isNull(schema.payslipCancellations.id)))
    .orderBy(asc(schema.employees.personalnummer));
  const auszahlbar = rows.filter((r) => r.p.lockedAt && r.p.auszahlung > 0);
  const gebucht = await gebuchteAbrechnungen(auszahlbar.map((r) => r.p.id));
  return auszahlbar.map(({ p, e }) => ({
    payslipId: p.id,
    employeeId: e.id,
    name: `${e.vorname} ${e.nachname}`,
    year,
    month,
    zahltag: p.zahltag,
    amount: p.auszahlung,
    iban: e.iban,
    ibanGeaendert: p.mitarbeiter.iban !== "" && p.mitarbeiter.iban !== e.iban,
    gebucht: gebucht.has(p.id),
  }));
}
