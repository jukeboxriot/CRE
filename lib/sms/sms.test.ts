import { test } from "node:test";
import assert from "node:assert/strict";
import { formatPhone, isE164, normalizePhone } from "./phone";
import { classifyKeyword, stripNewPrefix } from "./keywords";
import { twilioSignature, validTwilioSignature } from "./signature";
import { decideInbound, mapProviderStatus, pickContact, shouldApplyStatus, type RecentThread } from "./routing";
import {
  guessCategory,
  guessPriority,
  requestAckText,
  tenantStatusText,
  titleFromRequest,
  vendorAssignedText,
  vendorChanges,
  vendorUpdateText,
  woRef,
  fmtMessageTime,
  type VendorSnapshot,
  type WoForText,
} from "./templates";
import { smsConfig, twilioConfigProblems } from "./config";
import { twilioDriver } from "./drivers/twilio";
import { mockDriver } from "./drivers/mock";
import { authorizeWebhook, publicUrl } from "./webhook";
import { tenantContactSchema, vendorSchema } from "../validation";

// ------------------------------------------------------------------ phones
test("phones normalize to E.164 (North American by default)", () => {
  assert.equal(normalizePhone("(512) 555-0142"), "+15125550142");
  assert.equal(normalizePhone("512.555.0142"), "+15125550142");
  assert.equal(normalizePhone("1-512-555-0142"), "+15125550142");
  assert.equal(normalizePhone("+1 512 555 0142"), "+15125550142");
  assert.equal(normalizePhone("tel:+15125550142"), "+15125550142");
  assert.equal(normalizePhone("+44 20 7946 0958"), "+442079460958");
  assert.equal(normalizePhone("0044 20 7946 0958"), "+442079460958");
});

test("bad phones are rejected", () => {
  for (const bad of ["", "   ", "555-0142", "(012) 555-0142", "(512) 155-0142", "+1 512 555 014", "512-555-0142 ext 4", "1-800-FLOWERS", "+0123456789", "12345678901234567"]) {
    assert.equal(normalizePhone(bad), null, bad);
  }
  assert.equal(normalizePhone(null), null);
});

test("E.164 check and display formatting", () => {
  assert.ok(isE164("+15125550142"));
  assert.ok(!isE164("5125550142"));
  assert.ok(!isE164(null));
  assert.equal(formatPhone("+15125550142"), "(512) 555-0142");
  assert.equal(formatPhone("+442079460958"), "+442079460958");
  assert.equal(formatPhone(null), "");
});

// ------------------------------------------------------------------ keywords
test("STOP / START / HELP keywords, case and punctuation insensitive; sentences are not keywords", () => {
  for (const w of ["STOP", "stop", " Stop. ", "unsubscribe", "Cancel", "END", "quit", "STOP ALL", "stopall"]) assert.equal(classifyKeyword(w), "STOP", w);
  for (const w of ["START", "yes", "Unstop"]) assert.equal(classifyKeyword(w), "START", w);
  for (const w of ["HELP", "info?"]) assert.equal(classifyKeyword(w), "HELP", w);
  for (const w of ["please stop the leak", "stop by tomorrow", "", "yes the cooler is fixed"]) assert.equal(classifyKeyword(w), null, w);
});

test("NEW prefix forces a new request", () => {
  assert.deepEqual(stripNewPrefix("NEW: toilet is clogged"), { forceNew: true, text: "toilet is clogged" });
  assert.deepEqual(stripNewPrefix("new - door lock broken"), { forceNew: true, text: "door lock broken" });
  assert.deepEqual(stripNewPrefix("New toilet is clogged"), { forceNew: true, text: "toilet is clogged" });
  assert.deepEqual(stripNewPrefix("  Thanks!  "), { forceNew: false, text: "Thanks!" });
  assert.equal(stripNewPrefix("Newspaper box is broken").forceNew, false);
});

// ------------------------------------------------------------------ Twilio signatures
test("signature matches Twilio's documented example and the official library", () => {
  const params = { CallSid: "CA1234567890ABCDE", Caller: "+12349013030", Digits: "1234", From: "+12349013030", To: "+18005551212" };
  assert.equal(twilioSignature("12345", "https://mycompany.com/myapp.php?foo=1&bar=2", params), "0/KCTR6DLpKmkAf8muzZqo1nDgQ=");
  // Cross-checked with twilio.getExpectedTwilioSignature (special characters in the body).
  const sms = { From: "+15125550152", To: "+15555550100", Body: "Hello & welcome = test", MessageSid: "SM123" };
  assert.equal(twilioSignature("secret-token", "https://cre.example.com/api/sms/inbound", sms), "gRCIHo5Ge4qExWWM2v0PqWvMhpk=");
});

test("signature validation: right token/url/params pass; anything else fails", () => {
  const url = "https://cre.example.com/api/sms/inbound";
  const p = { From: "+15125550152", Body: "Hi" };
  const sig = twilioSignature("tok", url, p);
  assert.ok(validTwilioSignature("tok", sig, url, p));
  assert.ok(validTwilioSignature("tok", twilioSignature("tok", "https://cre.example.com:443/api/sms/inbound", p), url, p), "default port variant");
  assert.ok(!validTwilioSignature("other", sig, url, p));
  assert.ok(!validTwilioSignature("tok", sig, url, { ...p, Body: "Hi!" }));
  assert.ok(!validTwilioSignature("tok", sig, "https://evil.example.com/api/sms/inbound", p));
  assert.ok(!validTwilioSignature("tok", null, url, p));
  assert.ok(!validTwilioSignature("", sig, url, p));
  assert.ok(!validTwilioSignature("tok", "short", url, p));
});

// ------------------------------------------------------------------ inbound routing
const now = new Date("2026-12-03T20:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
const contact = { id: "c1", leaseActive: true, propertyId: "p1", unitId: "u1" };
const thread = (o: Partial<RecentThread>): RecentThread => ({ conversationId: "conv", workOrderId: "wo", workOrderOpen: true, lastMessageAt: hoursAgo(1), archived: false, kind: "tenant", ...o });
const decide = (o: Partial<Parameters<typeof decideInbound>[0]>) => decideInbound({ keyword: null, forceNew: false, vendorId: null, contacts: [], recent: null, now, ...o });

test("keywords win over everything", () => {
  assert.deepEqual(decide({ keyword: "STOP", contacts: [contact], recent: thread({}) }), { type: "keyword", keyword: "STOP", conversationId: "conv" });
  assert.deepEqual(decide({ keyword: "HELP" }), { type: "keyword", keyword: "HELP", conversationId: null });
});

test("tenant: replies join a recent open work order thread; otherwise a new request", () => {
  assert.deepEqual(decide({ contacts: [contact], recent: thread({}) }), { type: "reply", conversationId: "conv" });
  assert.deepEqual(decide({ contacts: [contact], recent: thread({ lastMessageAt: hoursAgo(73) }) }), { type: "new_request", contactId: "c1" });
  assert.deepEqual(decide({ contacts: [contact], recent: thread({ workOrderOpen: false }) }), { type: "new_request", contactId: "c1" }, "closed work order");
  assert.deepEqual(decide({ contacts: [contact], recent: thread({ archived: true }) }), { type: "new_request", contactId: "c1" });
  assert.deepEqual(decide({ contacts: [contact], recent: thread({}), forceNew: true }), { type: "new_request", contactId: "c1" }, "NEW prefix");
  assert.deepEqual(decide({ contacts: [contact], recent: thread({ workOrderId: null }) }), { type: "reply", conversationId: "conv" }, "recent property chat");
  assert.deepEqual(decide({ contacts: [contact] }), { type: "new_request", contactId: "c1" });
});

test("tenant matched on several leases prefers the active one", () => {
  const old = { id: "old", leaseActive: false, propertyId: "p0", unitId: "u0" };
  assert.equal(pickContact([old, contact])?.id, "c1");
  assert.equal(pickContact([old])?.id, "old");
  assert.equal(pickContact([]), null);
});

test("vendor: continues their latest thread for 30 days, else a general vendor thread", () => {
  assert.deepEqual(decide({ vendorId: "v1", recent: thread({ kind: "vendor", lastMessageAt: hoursAgo(24 * 20) }) }), { type: "reply", conversationId: "conv" });
  assert.deepEqual(decide({ vendorId: "v1", recent: thread({ kind: "vendor", lastMessageAt: hoursAgo(24 * 31) }) }), { type: "vendor_thread", vendorId: "v1" });
  assert.deepEqual(decide({ vendorId: "v1" }), { type: "vendor_thread", vendorId: "v1" });
  assert.deepEqual(decide({ vendorId: "v1", contacts: [contact] }), { type: "vendor_thread", vendorId: "v1" }, "vendor match wins");
});

test("unknown numbers go to the unmatched inbox", () => {
  assert.deepEqual(decide({}), { type: "unmatched" });
  assert.deepEqual(decide({ recent: thread({ kind: "unmatched", workOrderId: null }) }), { type: "reply", conversationId: "conv" });
  assert.deepEqual(decide({ recent: thread({ kind: "unmatched", archived: true }) }), { type: "unmatched" });
});

test("provider status mapping never goes backwards", () => {
  assert.equal(mapProviderStatus("delivered"), "DELIVERED");
  assert.equal(mapProviderStatus("undelivered"), "UNDELIVERED");
  assert.equal(mapProviderStatus("sending"), "QUEUED");
  assert.equal(mapProviderStatus("nonsense"), null);
  assert.ok(shouldApplyStatus("QUEUED", "SENT"));
  assert.ok(shouldApplyStatus("SENT", "DELIVERED"));
  assert.ok(!shouldApplyStatus("DELIVERED", "SENT"));
  assert.ok(!shouldApplyStatus("DELIVERED", "QUEUED"));
  assert.ok(shouldApplyStatus("SENT", "FAILED"));
  assert.ok(!shouldApplyStatus("DELIVERED", "FAILED"));
});

// ------------------------------------------------------------------ message templates
const wo: WoForText = {
  id: "3f2a9c10-1111-2222-3333-444455556666",
  title: "Walk-in cooler not holding temperature",
  status: "PENDING_VENDOR",
  priority: "HIGH",
  scheduledDate: new Date("2026-12-05T00:00:00Z"),
  property: { name: "Riverwalk Dining Pavilion", address: "1 River Rd", city: "San Antonio", state: "TX" },
  unit: { unitNumber: "A" },
};

test("work order reference and texts carry the summary", () => {
  assert.equal(woRef(wo.id), "WO-3F2A9C");
  const a = vendorAssignedText(wo);
  assert.match(a, /assigned WO-3F2A9C "Walk-in cooler not holding temperature" at Riverwalk Dining Pavilion, Suite A \(1 River Rd, San Antonio\)/);
  assert.match(a, /Priority: High\. Scheduled Sat, Dec 5\./);
  assert.ok(!a.includes("http"), "no link unless configured");
  assert.match(vendorAssignedText(wo, "https://cre.example.com/"), /https:\/\/cre\.example\.com\/work-orders\/3f2a9c10/);
  assert.match(vendorUpdateText(wo, ["status is now In progress", "scheduled Mon, Dec 7"]), /Update on WO-3F2A9C .*: status is now In progress; scheduled Mon, Dec 7\./);
  assert.match(tenantStatusText({ ...wo, status: "IN_PROGRESS" }), /request WO-3F2A9C .* is in progress\. Scheduled Sat, Dec 5\./);
  assert.match(tenantStatusText({ ...wo, status: "COMPLETED" }), /is complete\. Reply if anything still isn't right\./);
  assert.match(tenantStatusText({ ...wo, status: "OPEN" }, true), /has been opened/);
  assert.match(requestAckText(wo, "Luis"), /Thanks, Luis\. We logged your request as WO-3F2A9C/);
});

test("vendor change summary covers status, schedule, due date, priority and scope", () => {
  const before: VendorSnapshot = { status: "PENDING_VENDOR", vendorId: "v", scheduledDate: null, dueDate: null, priority: "HIGH", title: "T", description: null, locationDescription: null };
  assert.deepEqual(vendorChanges(before, { ...before }), []);
  assert.deepEqual(
    vendorChanges(before, { ...before, status: "IN_PROGRESS", scheduledDate: new Date("2026-12-07T00:00:00Z"), dueDate: new Date("2026-12-09T00:00:00Z"), priority: "EMERGENCY", description: "more", locationDescription: "Roof, NW" }),
    ["status is now In progress", "scheduled Mon, Dec 7", "due Wed, Dec 9", "priority Emergency", "scope/description updated", "location: Roof, NW"],
  );
  assert.deepEqual(vendorChanges({ ...before, scheduledDate: new Date("2026-12-07T00:00:00Z") }, before), ["schedule cleared"]);
});

test("texted-in requests get a title, category and priority", () => {
  assert.equal(titleFromRequest("the walk-in freezer door won't seal. Ice everywhere."), "The walk-in freezer door won't seal");
  assert.equal(titleFromRequest("   "), "Texted-in maintenance request");
  assert.ok(titleFromRequest("x ".repeat(100)).length <= 80);
  assert.equal(guessCategory("Our AC is not cooling at all"), "HVAC");
  assert.equal(guessCategory("toilet in the back is clogged"), "Plumbing");
  assert.equal(guessCategory("walk-in cooler is warm"), "Refrigeration");
  assert.equal(guessCategory("hood exhaust fan is loud"), "Kitchen Exhaust / Hood");
  assert.equal(guessCategory("hello"), undefined);
  assert.equal(guessPriority("I smell gas in the kitchen"), "EMERGENCY");
  assert.equal(guessPriority("water leak under the sink"), "HIGH");
  assert.equal(guessPriority("paint is chipped by the door"), "MEDIUM");
});

test("message times are shown in Toronto time", () => {
  assert.equal(fmtMessageTime(new Date("2026-12-04T03:51:00Z")), "Dec 3, 10:51 PM ET");
  assert.equal(fmtMessageTime(new Date("2026-07-01T16:00:00Z")), "Jul 1, 12:00 PM ET");
});

// ------------------------------------------------------------------ validation
test("vendor and tenant contact phones are validated and stored in E.164; opt-in needs a phone", () => {
  const v = vendorSchema.safeParse({ name: "X", trades: "", phone: "(512) 555-0142", smsOptIn: "on" });
  assert.ok(v.success);
  assert.equal(v.success && v.data.phone, "+15125550142");
  assert.equal(v.success && v.data.smsOptIn, true);
  const bad = vendorSchema.safeParse({ name: "X", trades: "", phone: "555-0142" });
  assert.ok(!bad.success);
  assert.match(bad.error!.flatten().fieldErrors.phone?.[0] ?? "", /valid phone/);
  const noPhone = tenantContactSchema.safeParse({ name: "Kim", smsOptIn: "on" });
  assert.ok(!noPhone.success);
  assert.match(noPhone.error!.flatten().fieldErrors.phone?.[0] ?? "", /mobile number/);
  const ok = tenantContactSchema.safeParse({ name: "Kim", phone: "480 555 0135", smsOptIn: "" });
  assert.ok(ok.success && ok.data.phone === "+14805550135" && ok.data.smsOptIn === false);
});

// ------------------------------------------------------------------ drivers + config
test("config defaults to the mock driver; Twilio needs its settings", () => {
  const saved = { ...process.env };
  try {
    delete process.env.SMS_DRIVER;
    assert.equal(smsConfig().driver, "mock");
    assert.deepEqual(twilioConfigProblems(), []);
    process.env.SMS_DRIVER = "twilio";
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_FROM_NUMBER;
    delete process.env.SMS_WEBHOOK_BASE_URL;
    const c = smsConfig();
    assert.equal(c.driver, "twilio");
    assert.equal(c.simulateEnabled, false, "no simulator with twilio");
    assert.equal(twilioConfigProblems(c).length, 4);
  } finally {
    process.env = saved;
  }
});

test("mock driver sends nothing and returns a mock sid", async () => {
  const r = await mockDriver.send({ to: "+15125550142", from: "+15555550100", body: "hi" });
  assert.ok(r.ok && r.sid.startsWith("MOCK") && r.status === "SENT");
});

test("twilio driver posts the right request and maps errors", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const cfg = { ...smsConfig(), driver: "twilio" as const, accountSid: "AC123", authToken: "tok", fromNumber: "+15555550100", messagingServiceSid: "" };
  const okFetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ sid: "SM1", status: "queued" }), { status: 201 });
  }) as unknown as typeof fetch;
  const r = await twilioDriver(cfg, okFetch).send({ to: "+15125550142", from: "+15555550100", body: "Hello", statusCallback: "https://x/api/sms/status" });
  assert.deepEqual(r, { ok: true, sid: "SM1", status: "QUEUED" });
  assert.equal(calls[0].url, "https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json");
  const form = new URLSearchParams(String(calls[0].init.body));
  assert.equal(form.get("To"), "+15125550142");
  assert.equal(form.get("From"), "+15555550100");
  assert.equal(form.get("StatusCallback"), "https://x/api/sms/status");
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, `Basic ${Buffer.from("AC123:tok").toString("base64")}`);

  const errFetch = (async () => new Response(JSON.stringify({ code: 21610, message: "Attempt to send to unsubscribed recipient" }), { status: 400 })) as unknown as typeof fetch;
  assert.deepEqual(await twilioDriver(cfg, errFetch).send({ to: "+15125550142", from: "+15555550100", body: "x" }), { ok: false, errorCode: "21610", errorMessage: "Attempt to send to unsubscribed recipient" });

  const svc = { ...cfg, messagingServiceSid: "MG1" };
  await twilioDriver(svc, okFetch).send({ to: "+15125550142", from: "+15555550100", body: "x" });
  const f2 = new URLSearchParams(String(calls[1].init.body));
  assert.equal(f2.get("MessagingServiceSid"), "MG1");
  assert.equal(f2.get("From"), null);
});

// ------------------------------------------------------------------ webhook authorization
test("webhooks: Twilio driver requires a valid X-Twilio-Signature for the public URL", () => {
  const saved = { ...process.env };
  try {
    process.env.SMS_DRIVER = "twilio";
    process.env.TWILIO_AUTH_TOKEN = "tok";
    process.env.SMS_WEBHOOK_BASE_URL = "https://cre.example.com";
    const params = { From: "+15125550152", To: "+15555550100", Body: "Hi", MessageSid: "SM1" };
    // The app sees an internal URL; the signature is over the public one.
    const req = (sig?: string) => new Request("http://127.0.0.1:3000/api/sms/inbound", { method: "POST", headers: sig ? { "x-twilio-signature": sig } : {} });
    assert.equal(publicUrl(req()), "https://cre.example.com/api/sms/inbound");
    const good = twilioSignature("tok", "https://cre.example.com/api/sms/inbound", params);
    assert.deepEqual(authorizeWebhook(req(good), params), { ok: true });
    assert.equal((authorizeWebhook(req("bogus"), params) as { status: number }).status, 403);
    assert.equal((authorizeWebhook(req(), params) as { status: number }).status, 403);
    assert.equal((authorizeWebhook(req(good), { ...params, Body: "tampered" }) as { status: number }).status, 403);
    delete process.env.TWILIO_AUTH_TOKEN;
    assert.equal((authorizeWebhook(req(good), params) as { status: number }).status, 500);
  } finally {
    process.env = saved;
  }
});

test("webhooks: proxy headers give the public URL when no base URL is set", () => {
  const saved = { ...process.env };
  try {
    delete process.env.SMS_WEBHOOK_BASE_URL;
    const r = new Request("http://10.0.0.5:3000/api/sms/status?x=1", { headers: { "x-forwarded-proto": "https", "x-forwarded-host": "cre.example.com" } });
    assert.equal(publicUrl(r), "https://cre.example.com/api/sms/status?x=1");
  } finally {
    process.env = saved;
  }
});

test("webhooks: mock driver accepts unsigned posts only while the simulator is on (never in production)", () => {
  const saved = { ...process.env };
  try {
    process.env.SMS_DRIVER = "mock";
    delete process.env.TWILIO_AUTH_TOKEN;
    const req = new Request("http://localhost:3100/api/sms/inbound", { method: "POST" });
    (process.env as Record<string, string>).NODE_ENV = "development";
    assert.deepEqual(authorizeWebhook(req, {}), { ok: true });
    (process.env as Record<string, string>).NODE_ENV = "production";
    delete process.env.SMS_ALLOW_SIMULATE;
    assert.equal((authorizeWebhook(req, {}) as { status: number }).status, 403);
  } finally {
    process.env = saved;
  }
});
