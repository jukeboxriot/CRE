import { revalidatePath } from "next/cache";
import { getCurrentUser, getOrganization } from "@/lib/org";
import { handleInbound } from "@/lib/sms/service";
import { smsConfig } from "@/lib/sms/config";
import { readForm } from "@/lib/sms/webhook";

export const dynamic = "force-dynamic";

/** Dev only (mock driver, not production): POST {from, body} to pretend a phone texted in. 404 otherwise. */
export async function POST(req: Request) {
  const cfg = smsConfig();
  if (!cfg.simulateEnabled) return new Response("Not found", { status: 404 });
  const p = await readForm(req);
  const from = p.from ?? p.From;
  const body = p.body ?? p.Body;
  if (!from || !body) return Response.json({ error: "from and body are required" }, { status: 400 });
  const org = await getOrganization();
  const user = await getCurrentUser();
  const r = await handleInbound({ organizationId: org.id, createdById: user.id, from, to: cfg.fromNumber, body });
  revalidatePath("/", "layout");
  return Response.json(r);
}
