import { smsConfig } from "./config";
import { validTwilioSignature } from "./signature";

/** The URL Twilio signed: the public base (SMS_WEBHOOK_BASE_URL) + path + query, else what the proxy headers say. */
export function publicUrl(req: Request): string {
  const u = new URL(req.url);
  const base = smsConfig().webhookBaseUrl;
  if (base) return `${base}${u.pathname}${u.search}`;
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ?? req.headers.get("host");
  return proto && host ? `${proto}://${host}${u.pathname}${u.search}` : u.toString();
}

export async function readForm(req: Request): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const ct = req.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) {
    const j = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    for (const [k, v] of Object.entries(j)) if (v != null) out[k] = String(v);
    return out;
  }
  const text = await req.text();
  for (const [k, v] of new URLSearchParams(text)) out[k] = v;
  return out;
}

/**
 * Twilio driver: the X-Twilio-Signature header must validate against TWILIO_AUTH_TOKEN.
 * Mock driver: unsigned posts are accepted only while the dev simulator is enabled (never in production).
 */
export function authorizeWebhook(req: Request, params: Record<string, string>): { ok: true } | { ok: false; status: number; reason: string } {
  const cfg = smsConfig();
  if (cfg.driver === "twilio") {
    if (!cfg.authToken) return { ok: false, status: 500, reason: "TWILIO_AUTH_TOKEN is not configured" };
    return validTwilioSignature(cfg.authToken, req.headers.get("x-twilio-signature"), publicUrl(req), params)
      ? { ok: true }
      : { ok: false, status: 403, reason: "Invalid Twilio signature" };
  }
  if (cfg.authToken && req.headers.get("x-twilio-signature")) {
    return validTwilioSignature(cfg.authToken, req.headers.get("x-twilio-signature"), publicUrl(req), params) ? { ok: true } : { ok: false, status: 403, reason: "Invalid Twilio signature" };
  }
  return cfg.simulateEnabled ? { ok: true } : { ok: false, status: 403, reason: "Unsigned webhooks are disabled" };
}

export const twiml = (status = 200) => new Response('<?xml version="1.0" encoding="UTF-8"?><Response></Response>', { status, headers: { "Content-Type": "text/xml" } });
