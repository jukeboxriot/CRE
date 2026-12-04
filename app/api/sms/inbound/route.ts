import { revalidatePath } from "next/cache";
import { getCurrentUser, getOrganization } from "@/lib/org";
import { handleInbound } from "@/lib/sms/service";
import { authorizeWebhook, readForm, twiml } from "@/lib/sms/webhook";

export const dynamic = "force-dynamic";

/** Twilio "A message comes in" webhook (HTTP POST, form-encoded). Replies are sent through the API, so TwiML is empty. */
export async function POST(req: Request) {
  const params = await readForm(req);
  const auth = authorizeWebhook(req, params);
  if (!auth.ok) return new Response(auth.reason, { status: auth.status });
  if (!params.From || params.Body == null) return new Response("Missing From or Body", { status: 400 });
  const org = await getOrganization();
  const user = await getCurrentUser();
  try {
    const r = await handleInbound({ organizationId: org.id, createdById: user.id, from: params.From, to: params.To, body: params.Body, sid: params.MessageSid ?? params.SmsSid ?? null });
    revalidatePath("/", "layout");
    if ((req.headers.get("accept") ?? "").includes("application/json")) return Response.json(r);
  } catch (e) {
    console.error("[sms] inbound failed", e);
    return twiml(500);
  }
  return twiml();
}
