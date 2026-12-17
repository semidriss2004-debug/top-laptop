// Algerian phone numbers: mobiles 05/06/07 + 8 digits (10 digits),
// landlines 02/03/04 + 7 digits (9 digits). +213 / 00213 / 213 are accepted.

/** The number in local form (0XXXXXXXXX), or "" when it is not a valid Algerian number. */
export function normalizeAlgerianPhone(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let digits = raw.replace(/[\s\-.()]+/g, "");
  if (digits.startsWith("+213")) digits = "0" + digits.slice(4);
  else if (digits.startsWith("00213")) digits = "0" + digits.slice(5);
  else if (/^213\d{8,9}$/.test(digits)) digits = "0" + digits.slice(3);
  return /^0(?:[5-7]\d{8}|[2-4]\d{7})$/.test(digits) ? digits : "";
}
