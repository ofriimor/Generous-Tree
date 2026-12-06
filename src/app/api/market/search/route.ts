import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/lib/server/session";
import { searchSymbols } from "@/lib/server/market";

export async function GET(req: NextRequest) {
  const ctx = await getContext();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 20);
  if (q.length < 1) return NextResponse.json({ results: [] });
  return NextResponse.json({ results: await searchSymbols(q) });
}
