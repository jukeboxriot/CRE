/**
 * Carrier / CTIA opt-out keywords. A message that is exactly one of these words (ignoring case, spaces and
 * trailing punctuation) is a keyword, not a conversation. Twilio's Advanced Opt-Out handles the replies for
 * real numbers; we record the opt-out so nothing else is sent until the number texts START.
 */
export const STOP_WORDS = ["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT"] as const;
export const START_WORDS = ["START", "YES", "UNSTOP", "OPTIN"] as const;
export const HELP_WORDS = ["HELP", "INFO"] as const;

export type Keyword = "STOP" | "START" | "HELP";

export function classifyKeyword(body: string | null | undefined): Keyword | null {
  const w = String(body ?? "").trim().toUpperCase().replace(/[\s.!?]+$/g, "").replace(/[\s-]+/g, "");
  if ((STOP_WORDS as readonly string[]).includes(w)) return "STOP";
  if ((START_WORDS as readonly string[]).includes(w)) return "START";
  if ((HELP_WORDS as readonly string[]).includes(w)) return "HELP";
  return null;
}

/** "NEW: the walk-in cooler is warm" forces a new maintenance request even while another one is being discussed. */
export function stripNewPrefix(body: string): { forceNew: boolean; text: string } {
  const m = /^\s*(new|request)\s*[:\-–]\s*/i.exec(body) ?? /^\s*new\s+(?=\S)/i.exec(body);
  return m ? { forceNew: true, text: body.slice(m[0].length).trim() } : { forceNew: false, text: body.trim() };
}
