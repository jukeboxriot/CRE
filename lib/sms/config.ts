/** SMS settings from the environment. Nothing here is a secret except TWILIO_AUTH_TOKEN, which is never sent to the browser. */
export type SmsDriverName = "mock" | "twilio";

export function smsConfig() {
  const driver: SmsDriverName = (process.env.SMS_DRIVER ?? "mock").toLowerCase() === "twilio" ? "twilio" : "mock";
  return {
    driver,
    accountSid: process.env.TWILIO_ACCOUNT_SID ?? "",
    authToken: process.env.TWILIO_AUTH_TOKEN ?? "",
    fromNumber: process.env.TWILIO_FROM_NUMBER ?? (driver === "mock" ? "+15555550100" : ""),
    messagingServiceSid: process.env.TWILIO_MESSAGING_SERVICE_SID ?? "",
    /** Public base URL Twilio reaches this app at, e.g. https://cre.example.com. Used for status callbacks and signature checks. */
    webhookBaseUrl: (process.env.SMS_WEBHOOK_BASE_URL ?? "").replace(/\/$/, ""),
    /** Optional link appended to vendor / tenant texts. Off by default: the app has no vendor or tenant login yet. */
    linkBaseUrl: process.env.SMS_LINK_BASE_URL ?? "",
    /** The dev-only "simulate an inbound text" form + unsigned webhook posts. On for the mock driver outside production. */
    simulateEnabled: driver === "mock" && (process.env.NODE_ENV !== "production" || process.env.SMS_ALLOW_SIMULATE === "1"),
  };
}

export type SmsConfig = ReturnType<typeof smsConfig>;

export function twilioConfigProblems(c: SmsConfig = smsConfig()): string[] {
  if (c.driver !== "twilio") return [];
  const p: string[] = [];
  if (!c.accountSid) p.push("TWILIO_ACCOUNT_SID is not set");
  if (!c.authToken) p.push("TWILIO_AUTH_TOKEN is not set");
  if (!c.fromNumber && !c.messagingServiceSid) p.push("TWILIO_FROM_NUMBER (or TWILIO_MESSAGING_SERVICE_SID) is not set");
  if (!c.webhookBaseUrl) p.push("SMS_WEBHOOK_BASE_URL is not set (needed for status callbacks and signature checks)");
  return p;
}
