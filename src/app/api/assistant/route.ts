import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { askAssistant } from "@/lib/server/ai/assistant";
import { getContext } from "@/lib/server/session";
import { loadFinance, loadPortfolio } from "@/lib/server/services/overview";

const body = z.object({
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(2000) })).min(1).max(24),
});

// Per-user hourly cap (cost control). Process-local; the provider budget is the hard backstop.
const hits = new Map<string, number[]>();
function limited(userId: string, max = 40) {
  const now = Date.now();
  const list = (hits.get(userId) ?? []).filter((t) => now - t < 3600_000);
  list.push(now);
  hits.set(userId, list);
  return list.length > max;
}

export async function POST(req: NextRequest) {
  // CSRF: only same-origin JSON requests.
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (!req.headers.get("content-type")?.includes("application/json")) return NextResponse.json({ error: "unsupported media type" }, { status: 415 });
  const ctx = await getContext();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (limited(ctx.userId)) return NextResponse.json({ error: "הגעת למספר השאלות המקסימלי לשעה. אפשר לנסות שוב מאוחר יותר." }, { status: 429 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const fin = await loadFinance(ctx);
  const pv = await loadPortfolio(ctx, fin);
  const res = await askAssistant({ fin, pv }, parsed.data.messages);
  await ctx.store.appendAudit({ action: "assistant.ask", entity: "assistant", entityId: null, meta: { mode: res.mode, tools: res.toolsUsed.slice(0, 10) } });
  return NextResponse.json(res);
}
