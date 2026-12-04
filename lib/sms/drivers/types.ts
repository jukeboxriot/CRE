export type OutboundSms = { to: string; from: string; body: string; statusCallback?: string };
export type SendResult =
  | { ok: true; sid: string; status: "QUEUED" | "SENT" | "DELIVERED" }
  | { ok: false; errorCode?: string; errorMessage: string };

export interface SmsDriver {
  readonly name: "mock" | "twilio";
  send(msg: OutboundSms): Promise<SendResult>;
}
