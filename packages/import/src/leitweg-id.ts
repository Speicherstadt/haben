/**
 * Form der Leitweg-ID nach der KoSIT-Formatspezifikation Leitweg-ID: Grobadressierung aus 2 bis 12 Ziffern, wahlweise
 * Feinadressierung aus bis zu 30 Buchstaben und Ziffern, Prüfziffer aus 2 Ziffern, getrennt durch Bindestriche
 */
export const LEITWEG_ID_FORM = /^\d{2,12}(-[A-Za-z0-9]{1,30})?-\d{2}$/;
