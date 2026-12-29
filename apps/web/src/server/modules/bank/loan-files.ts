import { eq } from "drizzle-orm";
import { schema } from "../../db/index.ts";
import { unterlagen } from "../unterlagen/index.ts";
import { DarlehenError } from "./darlehen.ts";

/** Unterlagen am Darlehen (#325) */
export const {
  list: listLoanFiles,
  load: loadLoanFile,
  add: addLoanFile,
  update: updateLoanFile,
  remove: deleteLoanFile,
} = unterlagen({
  tabelle: schema.loanFiles,
  spalte: "loanId",
  ort: "am Darlehen",
  fehler: (meldung) => new DarlehenError(meldung),
  async sperren(tx, loanId) {
    const [loan] = await tx.select({ id: schema.loans.id }).from(schema.loans).where(eq(schema.loans.id, loanId)).for("no key update");
    if (!loan) throw new DarlehenError("Darlehen nicht gefunden.");
  },
});
