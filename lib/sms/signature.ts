import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Twilio request signing (https://www.twilio.com/docs/usage/security#validating-requests):
 * base64(HMAC-SHA1(authToken, fullUrl + each POST param name+value, sorted by name)).
 */
export function twilioSignature(authToken: string, url: string, params: Record<string, string | string[]>): string {
  const data =
    url +
    Object.keys(params)
      .sort()
      .map((k) => {
        const v = params[k];
        return (Array.isArray(v) ? [...v].sort() : [v]).map((x) => k + x).join("");
      })
      .join("");
  return createHmac("sha1", authToken).update(Buffer.from(data, "utf-8")).digest("base64");
}

export function validTwilioSignature(
  authToken: string,
  signature: string | null | undefined,
  url: string,
  params: Record<string, string | string[]>,
): boolean {
  if (!authToken || !signature) return false;
  // Twilio may sign with or without the default port (https :443 / http :80); accept both forms.
  let candidates: string[];
  try {
    const u = new URL(url);
    const defaultPort = u.protocol === "https:" ? "443" : "80";
    const rest = `${u.pathname}${u.search}`;
    candidates = [url, `${u.protocol}//${u.hostname}${rest}`, `${u.protocol}//${u.hostname}:${u.port || defaultPort}${rest}`];
  } catch {
    return false;
  }
  const given = Buffer.from(signature);
  return candidates.some((c) => {
    const expected = Buffer.from(twilioSignature(authToken, c, params));
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
}
