"use client";

import { ArrowUp, Calculator, Check, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { applyProposal } from "@/app/actions";
import { useToast } from "@/components/ui/feedback";
import { Badge, Button, cn } from "@/components/ui/primitives";

interface Proposal {
  id: string;
  type: "set_budget" | "set_goal_contribution";
  label: string;
  categoryId?: string;
  goalId?: string;
  amount: string;
}
interface Msg {
  role: "user" | "assistant";
  content: string;
  mode?: "ai" | "calculated";
  proposals?: Proposal[];
}

const STORAGE = "gt-assistant-v1";

export function AssistantView({ name, aiMode, gender }: { name: string; aiMode: boolean; gender: "f" | "m" | "neutral" }) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const f = gender === "f";
  const suggestions = [
    `כמה כסף ${f ? "אני יכולה" : "אני יכול"} לחסוך החודש?`,
    `על מה ${f ? "אני מוציאה" : "אני מוציא"} הכי הרבה כסף?`,
    `האם ${f ? "אני יכולה" : "אני יכול"} להרשות לעצמי חופשה ב-7,000 ₪?`,
    "איך אגיע ל-300,000 ₪ בעוד שלוש שנים?",
    "מה יקרה אם אחסוך עוד 1,000 ₪ בחודש?",
    "האם ההוצאות שלי על מסעדות עלו?",
    "האם תיק ההשקעות שלי מרוכז מדי?",
    `האם ${f ? "אני עומדת" : "אני עומד"} ביעדים שהצבתי לעצמי?`,
  ];

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(STORAGE);
      if (raw) setMessages(JSON.parse(raw));
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    sessionStorage.setItem(STORAGE, JSON.stringify(messages.slice(-30)));
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || loading) return;
    setError(null);
    const next: Msg[] = [...messages, { role: "user", content: q }];
    setMessages(next);
    setInput("");
    setLoading(true);
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: next.slice(-12).map(({ role, content }) => ({ role, content })) }),
      });
      const j = (await res.json()) as { reply?: string; proposals?: Proposal[]; mode?: "ai" | "calculated"; error?: string };
      if (!res.ok) throw new Error(j.error ?? "שגיאה");
      setMessages([...next, { role: "assistant", content: j.reply ?? "", mode: j.mode, proposals: j.proposals }]);
    } catch (e) {
      setError(e instanceof Error && /[֐-׿]/.test(e.message) ? e.message : "לא הצלחתי לענות כרגע. החישובים הפיננסיים שלך לא נפגעו — אפשר לנסות שוב.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-180px)] max-w-3xl flex-col lg:min-h-[calc(100dvh-120px)]">
      <header className="pt-2 lg:pt-0">
        <h1 className="text-[28px] font-bold tracking-tight lg:text-[32px]">העוזר שלי</h1>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-[15px] text-ink-3">
          שואלים בשפה חופשית, מקבלים תשובות מהנתונים שלך.
          {aiMode ? <Badge tone="green">מבוסס AI · המספרים מחושבים במערכת</Badge> : <Badge tone="blue">מצב חישובי · ללא AI</Badge>}
        </p>
      </header>

      <div className="flex-1 space-y-4 py-6" aria-live="polite">
        {!messages.length ? (
          <div className="pt-4">
            <div className="mb-6 flex size-14 items-center justify-center rounded-[20px] bg-cream text-green">
              <Sparkles className="size-7" />
            </div>
            <p className="text-xl font-semibold">היי {name}, במה אפשר לעזור?</p>
            <p className="mt-1 text-[15px] text-ink-3">כמה שאלות שאפשר להתחיל מהן:</p>
            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              {suggestions.map((s) => (
                <button key={s} type="button" onClick={() => send(s)} className="rounded-2xl bg-white p-4 text-start text-[15px] shadow-soft transition hover:shadow-lift active:scale-[0.99]">
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {messages.map((m, i) => (
          <div key={i} className={cn("flex", m.role === "user" ? "justify-start" : "justify-end")}>
            <div className={cn("max-w-[88%] whitespace-pre-line rounded-[22px] px-4 py-3 text-[15px] leading-relaxed", m.role === "user" ? "rounded-ss-md bg-green text-white" : "rounded-se-md bg-white shadow-soft")}>
              {m.content}
              {m.role === "assistant" && m.mode === "calculated" ? (
                <p className="mt-2 flex items-center gap-1 text-[11.5px] text-ink-3">
                  <Calculator className="size-3" /> תשובה מחושבת ישירות מהנתונים שלך
                </p>
              ) : null}
              {m.proposals?.map((p) => <ProposalCard key={p.id} p={p} />)}
            </div>
          </div>
        ))}
        {loading ? (
          <div className="flex justify-end">
            <div className="flex gap-1 rounded-[22px] bg-white px-4 py-4 shadow-soft" aria-label="העוזר חושב">
              {[0, 1, 2].map((d) => (
                <span key={d} className="size-2 animate-bounce rounded-full bg-ink-3/50" style={{ animationDelay: `${d * 120}ms` }} />
              ))}
            </div>
          </div>
        ) : null}
        {error ? <p className="rounded-2xl bg-clay-soft p-3 text-sm text-clay-ink">{error}</p> : null}
        <div ref={end} />
      </div>

      <form
        className="sticky bottom-[calc(env(safe-area-inset-bottom)+72px)] z-20 lg:bottom-4"
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
      >
        <div className="flex items-end gap-2 rounded-[24px] bg-white p-2 shadow-lift ring-1 ring-line">
          <textarea
            aria-label="שאלה לעוזר"
            rows={1}
            value={input}
            maxLength={2000}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send(input);
              }
            }}
            placeholder="למשל: כמה הוצאתי על אוכל בחוץ החודש?"
            className="max-h-36 min-h-11 flex-1 resize-none bg-transparent px-3 py-2.5 text-[15px] outline-none placeholder:text-ink-3/70"
          />
          <button type="submit" disabled={!input.trim() || loading} aria-label="שליחה" className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-green text-white transition disabled:opacity-40">
            <ArrowUp className="size-5" />
          </button>
        </div>
        <p className="mt-2 text-center text-[11.5px] text-ink-3">העוזר אינו יועץ פיננסי או יועץ השקעות מורשה. שינויים בנתונים מתבצעים רק אחרי אישור שלך.</p>
      </form>
    </div>
  );
}

function ProposalCard({ p }: { p: Proposal }) {
  const [done, setDone] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  return (
    <div className="mt-3 rounded-2xl bg-cream/70 p-3 text-ink">
      <p className="text-sm font-medium">הצעה לשינוי: {p.label}</p>
      {dismissed ? (
        <p className="mt-2 text-sm text-ink-3">לא בוצע שינוי</p>
      ) : done ? (
        <p className="mt-2 flex items-center gap-1 text-sm text-green-ink">
          <Check className="size-4" /> בוצע
        </p>
      ) : (
        <div className="mt-2 flex gap-2">
          <Button
            size="sm"
            loading={pending}
            onClick={() =>
              start(async () => {
                const r = await applyProposal({ type: p.type, categoryId: p.categoryId, goalId: p.goalId, amount: p.amount });
                if (r.ok) {
                  setDone(true);
                  toast("השינוי נשמר");
                  router.refresh();
                } else toast(r.error, "error");
              })
            }
          >
            אישור
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDismissed(true)}>
            לא עכשיו
          </Button>
        </div>
      )}
    </div>
  );
}
