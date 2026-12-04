import { smsConfig, type SmsConfig } from "../config";
import { mockDriver } from "./mock";
import { twilioDriver } from "./twilio";
import type { SmsDriver } from "./types";

export function getSmsDriver(c: SmsConfig = smsConfig()): SmsDriver {
  return c.driver === "twilio" ? twilioDriver(c) : mockDriver;
}
export type { SmsDriver, SendResult, OutboundSms } from "./types";
