import { revalidatePath } from "next/cache";
import { applyStatusCallback } from "@/lib/sms/service";
import { authorizeWebhook, readForm } from "@/lib/sms/webhook";

export const dynamic = "force-dynamic";

/** Twilio StatusCallback: queued → sent → delivered / undelivered / failed. */
export async function POST(req: Request) {
  const params = await readForm(req);
  const auth = authorizeWebhook(req, params);
  if (!auth.ok) return new Response(auth.reason, { status: auth.status });
  const sid = params.MessageSid ?? params.SmsSid;
  const status = params.MessageStatus ?? params.SmsStatus;
  if (!sid || !status) return new Response("Missing MessageSid or MessageStatus", { status: 400 });
  const r = await applyStatusCallback(sid, status, params.ErrorCode, params.ErrorMessage);
  if (r.updated) revalidatePath("/", "layout");
  return Response.json(r);
}
