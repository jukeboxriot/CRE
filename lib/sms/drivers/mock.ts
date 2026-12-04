import { randomUUID } from "node:crypto";
import type { SmsDriver } from "./types";

/** Sends nothing. The message is still written to the database by the service, so the whole flow is demoable. */
export const mockDriver: SmsDriver = {
  name: "mock",
  async send() {
    return { ok: true, sid: `MOCK${randomUUID().replace(/-/g, "")}`, status: "SENT" };
  },
};
