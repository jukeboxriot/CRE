/** "Leak, Ceiling  ,leak" -> ["leak", "ceiling"]: lower-cased, de-duplicated, max 12 tags of 40 chars. */
export function parseTags(input: string | string[] | null | undefined): string[] {
  const list = Array.isArray(input) ? input : (input ?? "").split(/[,\n]/);
  const out: string[] = [];
  for (const t of list) {
    const tag = t.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 40);
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length >= 12) break;
  }
  return out;
}
