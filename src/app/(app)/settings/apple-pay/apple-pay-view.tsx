"use client";

import { ArrowRight, Check, CircleCheck, Copy, KeyRound, RefreshCw, ShieldCheck, Smartphone, TriangleAlert, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createToken, revokeToken } from "@/app/actions";
import { Money, useToast } from "@/components/ui/feedback";
import { Badge, Button, Card, Field, Input, SectionTitle, Select, cn } from "@/components/ui/primitives";

interface TokenRow {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  defaultAccount: string | null;
}

const fmt = (iso: string) => new Date(iso).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Jerusalem" });

export function ApplePayView(p: {
  endpoint: string;
  demo: boolean;
  tokens: TokenRow[];
  events: { id: string; status: string; message: string | null; receivedAt: string; hasTx: boolean }[];
  lastTransaction: { merchant: string | null; amount: string; at: string; status: string } | null;
  accounts: { id: string; name: string }[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [raw, setRaw] = useState<string | null>(null);
  const [name, setName] = useState("האייפון שלי");
  const [account, setAccount] = useState(p.accounts[0]?.id ?? "");
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const active = p.tokens.filter((t) => !t.revokedAt);
  const lastOk = p.events.find((e) => e.status === "accepted");
  const status = !active.length ? "off" : lastOk ? "ok" : "waiting";

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${label} הועתק`);
    } catch {
      toast("לא הצלחנו להעתיק — אפשר לסמן ולהעתיק ידנית", "error");
    }
  };

  const runTest = async () => {
    if (!raw) return;
    setTest(null);
    try {
      const res = await fetch(p.endpoint, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${raw}` }, body: JSON.stringify({ test: true }) });
      const j = (await res.json()) as { ok: boolean; message?: string; error?: string };
      setTest({ ok: res.ok && j.ok, text: res.ok ? "החיבור לשרת עובד. עכשיו נשאר להגדיר את האוטומציה באייפון." : `השרת החזיר שגיאה (${res.status})` });
      router.refresh();
    } catch {
      setTest({ ok: false, text: "לא הצלחנו להגיע לשרת." });
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href="/settings" className="inline-flex items-center gap-1 pt-2 text-sm font-medium text-ink-3 hover:text-ink lg:pt-0">
        <ArrowRight className="size-4" /> הגדרות
      </Link>
      <header>
        <h1 className="text-[28px] font-bold tracking-tight lg:text-[32px]">חיבור Apple Pay</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-ink-3">משלמים באייפון — והפעולה נרשמת בעץ נדיב מעצמה, עם קטגוריה. ההגדרה לוקחת כ-3 דקות ונעשית פעם אחת באפליקציית קיצורים.</p>
      </header>

      <Card className={cn(status === "ok" ? "bg-green-soft" : status === "waiting" ? "bg-cream" : "")}>
        <div className="flex items-center gap-3">
          {status === "ok" ? <CircleCheck className="size-6 text-green" /> : status === "waiting" ? <RefreshCw className="size-6 text-[#9a7a1c]" /> : <Smartphone className="size-6 text-ink-3" />}
          <div className="flex-1">
            <p className="font-semibold">{status === "ok" ? "מחובר ופעיל" : status === "waiting" ? "ממתין לפעולה הראשונה" : "לא מחובר"}</p>
            <p className="text-sm text-ink-2">
              {lastOk ? `התקבל לאחרונה: ${fmt(lastOk.receivedAt)}` : status === "waiting" ? "המפתח נוצר. אחרי התשלום הבא ב-Apple Pay הסטטוס יתעדכן." : "צרו מפתח חיבור כדי להתחיל."}
            </p>
          </div>
        </div>
        {p.lastTransaction ? (
          <p className="mt-3 text-sm text-ink-2">
            פעולה אחרונה שנקלטה: {p.lastTransaction.merchant ?? "ללא שם"} · <Money value={p.lastTransaction.amount} /> · {fmt(p.lastTransaction.at)}
            {p.lastTransaction.status === "draft" ? " · ממתינה לאישור" : ""}
          </p>
        ) : null}
      </Card>

      <Card>
        <SectionTitle title="מה צריך לדעת לפני" />
        <ul className="space-y-3 text-[15px] leading-relaxed text-ink-2">
          <li className="flex gap-2">
            <Check className="mt-1 size-4 shrink-0 text-green" /> אייפון עם iOS 17 ומעלה, ואפליקציית ״קיצורים״ (Shortcuts) של Apple.
          </li>
          <li className="flex gap-2">
            <Check className="mt-1 size-4 shrink-0 text-green" />
            <span>
              עובד עם תשלומים פיזיים ב-Apple Pay בכרטיסים שב-Wallet. אפל מעבירה לאוטומציה רק: <strong>בית העסק, הסכום, שם הכרטיס ושם הפעולה</strong>.
            </span>
          </li>
          <li className="flex gap-2">
            <TriangleAlert className="mt-1 size-4 shrink-0 text-clay-ink" /> אין גישה לפרטי כרטיס, ליתרה או להיסטוריה — ואנחנו לא מבקשים אותם. אם חסר נתון, הפעולה נשמרת כטיוטה לאישורך.
          </li>
          <li className="flex gap-2">
            <TriangleAlert className="mt-1 size-4 shrink-0 text-clay-ink" /> האוטומציה תלויה בכך שהבנק/חברת האשראי שולחים התראת עסקה ל-Wallet. בחלק מהכרטיסים בישראל זה לא קורה תמיד, ולפעמים האוטומציה של אפל לא מופעלת או מתעכבת. רכישות אונליין בדרך כלל לא מפעילות אותה.
          </li>
          <li className="flex gap-2">
            <ShieldCheck className="mt-1 size-4 shrink-0 text-green" /> החיבור מאובטח במפתח אישי שאפשר לבטל בכל רגע. פעולה שנשלחת פעמיים תירשם פעם אחת בלבד.
          </li>
        </ul>
      </Card>

      <Card>
        <SectionTitle title="שלב 1 · מפתח חיבור" />
        {raw ? (
          <div className="space-y-3">
            <p className="rounded-2xl bg-cream p-3 text-sm text-ink-2">
              <strong>שמרו את המפתח עכשיו</strong> — מטעמי אבטחה הוא מוצג פעם אחת בלבד. מי שמחזיק אותו יכול להוסיף פעולות לחשבון שלך (אבל לא לקרוא נתונים).
            </p>
            <CopyRow label="מפתח" value={raw} onCopy={() => copy(raw, "המפתח")} />
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="secondary" onClick={runTest}>
                בדיקת חיבור
              </Button>
              {test ? (
                <span className={cn("flex items-center gap-1.5 text-sm", test.ok ? "text-green-ink" : "text-clay-ink")}>
                  {test.ok ? <CircleCheck className="size-4" /> : <XCircle className="size-4" />} {test.text}
                </span>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field label="שם המכשיר" htmlFor="tok-name">
              <Input id="tok-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
            </Field>
            <Field label="לאיזה חשבון לרשום" htmlFor="tok-acc" hint="אם שם הכרטיס תואם לשם של חשבון — הוא ייבחר אוטומטית">
              <Select id="tok-acc" value={account} onChange={(e) => setAccount(e.target.value)}>
                {p.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Button
              className="h-12"
              loading={pending}
              onClick={() =>
                start(async () => {
                  const r = await createToken(name, account || null);
                  if (r.ok && r.data) {
                    setRaw(r.data.raw);
                    router.refresh();
                  } else if (!r.ok) toast(r.error, "error");
                })
              }
            >
              <KeyRound className="size-4" /> יצירת מפתח
            </Button>
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle title="שלב 2 · הגדרת האוטומציה באייפון" />
        <ol className="space-y-5">
          {[
            ["פותחים את אפליקציית ״קיצורים״", "לשונית ״אוטומציה״ ← כפתור + ← ״אוטומציה חדשה״."],
            ["בוחרים בטריגר ״Wallet״", "ב-iOS 26 ומעלה הוא נקרא ״Wallet״; ב-iOS 17–18 ״עסקה״ (Transaction). מסמנים את הכרטיסים הרלוונטיים."],
            ["מסמנים ״הפעלה מיידית״", "כך האוטומציה רצה בלי לבקש אישור בכל תשלום. ממשיכים ל״אוטומציה ריקה חדשה״."],
            ["מוסיפים פעולה ״קבלת התוכן של כתובת URL״", "(Get Contents of URL) ומדביקים את הכתובת שמופיעה למטה."],
            ["מגדירים את הבקשה", "לוחצים על החץ ליד הכתובת: שיטה = POST. בכותרות (Headers) מוסיפים Authorization עם הערך Bearer ואחריו המפתח. בגוף הבקשה בוחרים JSON."],
            ["ממפים את השדות", "מוסיפים שדות טקסט: merchant ← קלט הקיצור ← סוחר (Merchant) · amount ← קלט הקיצור ← סכום (Amount) · card ← קלט הקיצור ← כרטיס (Card or Pass) · name ← קלט הקיצור ← שם (Name) · timestamp ← תאריך נוכחי בתבנית ISO 8601."],
            ["שומרים ומנסים", "בתשלום הבא ב-Apple Pay הפעולה תופיע בעץ נדיב תוך שניות, עם קטגוריה מוצעת."],
          ].map(([t, d], i) => (
            <li key={t} className="flex gap-4">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-green text-sm font-semibold text-white">{i + 1}</span>
              <div>
                <p className="font-medium">{t}</p>
                <p className="mt-0.5 text-[15px] leading-relaxed text-ink-3">{d}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-6 space-y-2">
          <CopyRow label="כתובת" value={p.endpoint} onCopy={() => copy(p.endpoint, "הכתובת")} />
          <CopyRow label="כותרת" value={`Authorization: Bearer ${raw ?? "<המפתח שלך>"}`} onCopy={() => copy(`Bearer ${raw ?? ""}`, "הערך")} />
        </div>
        <details className="mt-4 rounded-2xl bg-paper p-4 text-sm">
          <summary className="cursor-pointer font-medium">דוגמת גוף בקשה (JSON)</summary>
          <pre className="mt-3 overflow-x-auto rounded-xl bg-ink p-3 text-xs leading-relaxed text-white" dir="ltr">{`{
  "merchant": "Shufersal Deal",
  "amount": "₪123.40",
  "card": "Visa",
  "name": "Shufersal Deal",
  "timestamp": "2026-12-06T18:42:00+02:00"
}`}</pre>
        </details>
        <p className="mt-4 text-xs leading-relaxed text-ink-3">
          אין אפשרות לספק קובץ קיצור מוכן להורדה: קיצורים משותפים חייבים להיחתם במכשיר Apple של המשתף, והם לא יכולים להכיל את המפתח האישי שלך באופן בטוח. לכן ההגדרה נעשית ידנית פעם אחת.
          {p.demo ? " בסביבת ההדגמה הנתונים נשמרים זמנית בזיכרון השרת בלבד." : ""}
        </p>
      </Card>

      <Card>
        <SectionTitle title="מפתחות פעילים" />
        {p.tokens.length ? (
          <ul className="divide-y divide-line/70">
            {p.tokens.map((t) => (
              <li key={t.id} className={cn("flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0", t.revokedAt && "opacity-50")}>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {t.name} <span className="num text-sm text-ink-3">{t.prefix}…</span>
                  </p>
                  <p className="text-[13px] text-ink-3">
                    נוצר {fmt(t.createdAt)}
                    {t.defaultAccount ? ` · נרשם ל${t.defaultAccount}` : ""}
                    {t.lastUsedAt ? ` · שימוש אחרון ${fmt(t.lastUsedAt)}` : " · עוד לא היה בשימוש"}
                  </p>
                </div>
                {t.revokedAt ? (
                  <Badge>בוטל</Badge>
                ) : (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() =>
                      start(async () => {
                        await revokeToken(t.id);
                        toast("המפתח בוטל");
                        if (raw) setRaw(null);
                        router.refresh();
                      })
                    }
                  >
                    ביטול
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-3">עוד לא נוצרו מפתחות.</p>
        )}
        {active.length ? <p className="mt-3 text-xs text-ink-3">כדי להחליף מפתח: יוצרים מפתח חדש, מעדכנים את האוטומציה באייפון, ומבטלים את הישן.</p> : null}
      </Card>

      <Card>
        <SectionTitle title="יומן קליטה" subtitle="20 הבקשות האחרונות" />
        {p.events.length ? (
          <ul className="space-y-2 text-sm">
            {p.events.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <Badge tone={e.status === "accepted" ? "green" : e.status === "duplicate" ? "blue" : "clay"}>{e.status === "accepted" ? "התקבל" : e.status === "duplicate" ? "כפילות" : "נדחה"}</Badge>
                  <span className="text-ink-3">{e.message === "connection test" ? "בדיקת חיבור" : e.message === "draft" ? "נשמר כטיוטה" : e.message ?? (e.hasTx ? "נרשם" : "")}</span>
                </span>
                <span className="num text-ink-3">{fmt(e.receivedAt)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-3">עוד לא התקבלו בקשות.</p>
        )}
      </Card>

      <Card>
        <SectionTitle title="פתרון תקלות" />
        <dl className="space-y-4 text-[15px]">
          {[
            ["הפעולה לא הגיעה", "בודקים שהאוטומציה מסומנת ״הפעלה מיידית״, שהכרטיס מסומן בטריגר, ושלאפליקציית Wallet יש גישה לנתונים סלולריים. אם הבנק לא שולח התראות ל-Wallet, האוטומציה לא תופעל — אפשר להוסיף ידנית או לייבא קובץ."],
            ["מתקבלת שגיאת הרשאה (401)", "המפתח שגוי או בוטל. יוצרים מפתח חדש ומעדכנים את הכותרת Authorization (עם המילה Bearer ורווח לפניו)."],
            ["הסכום או בית העסק חסרים", "הפעולה נשמרת כטיוטה. בודקים שהשדות amount ו-merchant ממופים ל״קלט הקיצור״."],
            ["יותר מדי בקשות (429)", "יש מגבלה של 60 בקשות בשעה למפתח, כדי להגן על החשבון."],
          ].map(([q, a]) => (
            <div key={q}>
              <dt className="font-medium">{q}</dt>
              <dd className="mt-0.5 leading-relaxed text-ink-3">{a}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}

function CopyRow({ label, value, onCopy }: { label: string; value: string; onCopy: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-2xl bg-paper p-2 ps-3">
      <span className="shrink-0 text-xs text-ink-3">{label}</span>
      <code className="min-w-0 flex-1 truncate text-sm" dir="ltr">
        {value}
      </code>
      <Button size="sm" variant="secondary" onClick={onCopy} aria-label={`העתקת ${label}`}>
        <Copy className="size-4" />
      </Button>
    </div>
  );
}
