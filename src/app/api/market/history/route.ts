import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/lib/server/session";
import { getHistory, marketConfigured, type HistoryRange } from "@/lib/server/market";

const RANGES: HistoryRange[] = ["1D", "5D", "1M", "6M", "YTD", "1Y", "5Y", "MAX"];

export async function GET(req: NextRequest) {
  const ctx = await getContext();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const symbol = (req.nextUrl.searchParams.get("symbol") ?? "").toUpperCase();
  const range = (req.nextUrl.searchParams.get("range") ?? "1M") as HistoryRange;
  if (!/^[A-Z0-9.\-:]{1,20}$/.test(symbol) || !RANGES.includes(range)) return NextResponse.json({ error: "bad request" }, { status: 400 });
  if (!marketConfigured()) return NextResponse.json({ points: [], connected: false });
  const points = await getHistory(ctx.system, symbol, range, !ctx.demo);
  return NextResponse.json({ points: points.map((p) => ({ date: p.date, close: Number(p.close) })), connected: true }, { headers: { "cache-control": "private, max-age=60" } });
}
