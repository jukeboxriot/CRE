/**
 * Phone numbers are stored in E.164 ("+15125550142"). Input is normalized on save; anything that can't be
 * turned into a plausible E.164 number is rejected by validation.
 *
 * Without a leading "+", numbers are read as North American (NANP, country code 1): 10 digits, or 11 starting with 1.
 */
export function normalizePhone(input: string | null | undefined): string | null {
  if (input == null) return null;
  const s = String(input).trim();
  if (!s) return null;
  // Letters (vanity numbers, "ext. 12") can't be texted reliably: reject them.
  if (/[a-z]/i.test(s.replace(/^tel:/i, ""))) return null;
  const plus = s.replace(/^tel:/i, "").trim().startsWith("+") || s.startsWith("00");
  let digits = s.replace(/\D/g, "");
  if (s.startsWith("00")) digits = digits.slice(2);
  if (plus) {
    if (digits.length < 8 || digits.length > 15 || digits.startsWith("0")) return null;
    if (digits.startsWith("1") && digits.length !== 11) return null; // NANP is always +1 + 10 digits
    return `+${digits}`;
  }
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length !== 10) return null;
  // NANP area codes and exchanges never start with 0 or 1.
  if (/^[01]/.test(digits) || /^[01]/.test(digits.slice(3))) return null;
  return `+1${digits}`;
}

export const isE164 = (s: string | null | undefined): s is string => !!s && /^\+[1-9]\d{7,14}$/.test(s);

/** "+15125550142" -> "(512) 555-0142"; other countries are shown as stored. */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}
