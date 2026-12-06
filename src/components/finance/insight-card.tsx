"use client";

import { Bookmark, Check, Lightbulb, Sparkles, TriangleAlert, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setInsightStatus } from "@/app/actions";
import { Money } from "@/components/ui/feedback";
import { cn } from "@/components/ui/primitives";
import type { InsightView } from "@/lib/view-types";

export function InsightCard({ insight, compact }: { insight: InsightView; compact?: boolean }) {
  const [status, setStatus] = useState(insight.status);
  const [expanded, setExpanded] = useState(!compact);
  const [, start] = useTransition();
  const router = useRouter();
  if (status === "dismissed" || status === "completed") return null;
  const update = (s: InsightView["status"]) => {
    setStatus(s);
    start(async () => {
      await setInsightStatus(insight.id, s);
      router.refresh();
    });
  };
  const Icon = insight.severity === "positive" ? Sparkles : insight.severity === "attention" ? TriangleAlert : Lightbulb;
  return (
    <article className={cn("rounded-[22px] p-5", insight.severity === "positive" ? "bg-green-soft" : insight.severity === "attention" ? "bg-cream" : "bg-blue-soft")}>
      <div className="flex items-start gap-3">
        <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/70", insight.severity === "positive" ? "text-green" : insight.severity === "attention" ? "text-[#9a7a1c]" : "text-blue-ink")}>
          <Icon className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold leading-snug">{insight.title}</h3>
          <p className="mt-1 text-[15px] leading-relaxed text-ink-2">{insight.detected}</p>
          {expanded ? (
            <div className="mt-3 space-y-2 text-sm leading-relaxed text-ink-2">
              <p>
                <span className="font-medium text-ink">למה זה חשוב: </span>
                {insight.whyItMatters}
              </p>
              <p>
                <span className="font-medium text-ink">מה אפשר לעשות: </span>
                {insight.action}
              </p>
              {insight.estimatedMonthlyImpact && Number(insight.estimatedMonthlyImpact) > 0 ? (
                <p>
                  <span className="font-medium text-ink">השפעה משוערת: </span>
                  <Money value={insight.estimatedMonthlyImpact} decimals={0} /> בחודש
                  {insight.goalName ? ` · יכול לקדם את "${insight.goalName}"` : ""}
                </p>
              ) : null}
            </div>
          ) : (
            <button type="button" className="mt-2 text-sm font-medium text-green-ink" onClick={() => setExpanded(true)}>
              עוד פרטים
            </button>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={() => update("completed")} className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-white/80 px-3 text-[13px] font-medium hover:bg-white">
              <Check className="size-3.5" /> טיפלתי
            </button>
            <button type="button" onClick={() => update(status === "saved" ? "new" : "saved")} aria-pressed={status === "saved"} className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-white/80 px-3 text-[13px] font-medium hover:bg-white">
              <Bookmark className={cn("size-3.5", status === "saved" && "fill-current")} /> {status === "saved" ? "נשמר" : "לשמור"}
            </button>
            <button type="button" onClick={() => update("dismissed")} className="inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-[13px] text-ink-3 hover:bg-white/60">
              <X className="size-3.5" /> לא רלוונטי
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
