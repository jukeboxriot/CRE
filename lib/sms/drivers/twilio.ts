import type { SmsDriver } from "./types";
import type { SmsConfig } from "../config";

/** Twilio Programmable Messaging over its REST API (no SDK dependency). */
export function twilioDriver(c: SmsConfig, fetchImpl: typeof fetch = fetch): SmsDriver {
  return {
    name: "twilio",
    async send({ to, from, body, statusCallback }) {
      if (!c.accountSid || !c.authToken) return { ok: false, errorMessage: "Twilio is not configured (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN)" };
      const form = new URLSearchParams({ To: to, Body: body });
      if (c.messagingServiceSid) form.set("MessagingServiceSid", c.messagingServiceSid);
      else form.set("From", from);
      if (statusCallback) form.set("StatusCallback", statusCallback);
      try {
        const res = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(c.accountSid)}/Messages.json`, {
          method: "POST",
          headers: {
            Authorization: `Basic ${Buffer.from(`${c.accountSid}:${c.authToken}`).toString("base64")}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: form.toString(),
        });
        const json = (await res.json().catch(() => ({}))) as { sid?: string; status?: string; code?: number; message?: string };
        if (!res.ok || !json.sid) return { ok: false, errorCode: json.code != null ? String(json.code) : String(res.status), errorMessage: json.message ?? `Twilio HTTP ${res.status}` };
        return { ok: true, sid: json.sid, status: json.status === "sent" ? "SENT" : json.status === "delivered" ? "DELIVERED" : "QUEUED" };
      } catch (e) {
        return { ok: false, errorMessage: `Twilio request failed: ${(e as Error).message}` };
      }
    },
  };
}
