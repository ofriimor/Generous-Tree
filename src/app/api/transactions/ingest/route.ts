import { NextResponse, type NextRequest } from "next/server";
import { isDemo } from "@/lib/env";
import { ingest } from "@/lib/server/services/ingest";
import { MemorySystemStore } from "@/lib/server/store/memory";
import { SupabaseSystemStore } from "@/lib/server/store/supabase";
import { supabaseService } from "@/lib/server/supabase";

/**
 * POST /api/transactions/ingest
 * Called by the user's iOS Shortcuts "Wallet / Transaction" automation.
 * Auth: Authorization: Bearer <per-user revocable token>. No cookies, no CORS.
 * Never returns financial data — only an acknowledgement.
 */
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let system;
  try {
    system = isDemo() ? new MemorySystemStore() : new SupabaseSystemStore(supabaseService());
  } catch {
    return NextResponse.json({ ok: false, error: "ingestion not configured" }, { status: 503 });
  }
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > 4096) return NextResponse.json({ ok: false, error: "payload too large" }, { status: 413 });
  const raw = await req.text();
  try {
    const res = await ingest(system, req.headers.get("authorization"), raw, { demo: isDemo() });
    return NextResponse.json(res.body, { status: res.status, headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[ingest] failure", e instanceof Error ? e.message : "unknown");
    return NextResponse.json({ ok: false, error: "temporary error" }, { status: 503 });
  }
}

export function GET() {
  return NextResponse.json({ ok: false, error: "method not allowed" }, { status: 405, headers: { allow: "POST" } });
}
