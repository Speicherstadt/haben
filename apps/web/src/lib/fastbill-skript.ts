/** Browser-Skript für Ausgabenbelege aus FastBill (public/fastbill-belege.js) und die Stelle, an der Haben die Liste einsetzt */
export const FASTBILL_SCRIPT_URL = "/fastbill-belege.js";
export const FASTBILL_LIST_MARKER = /\/\*HABEN_LISTE\*\/\s*\[\]/;

/** Browser-Skript für die DATEV-Buchungsstapel aus FastBill (public/fastbill-datev.js) und die Stelle, an der Haben die Jahre einsetzt */
export const FASTBILL_DATEV_SCRIPT_URL = "/fastbill-datev.js";
export const FASTBILL_YEARS_MARKER = /\/\*HABEN_JAHRE\*\/\s*\[\]/;
