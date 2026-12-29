/**
 * Ohne Schrägstriche am Ende, in linearer Zeit. `/\/+$/` allein prüfte in einer langen Folge aus „/“ jede Stelle bis zu ihrem
 * Ende; der Blick zurück lässt nur die erste zu.
 */
export const ohneEndSchraegstriche = (pfad: string): string => pfad.replace(/(?<!\/)\/+$/, "");
