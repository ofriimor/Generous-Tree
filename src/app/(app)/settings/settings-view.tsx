"use client";

import { Archive, ChevronLeft, Download, LogOut, Pencil, Plus, Smartphone, Sprout, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteMyAccount, removeCategory, saveAccount, saveCategory, signOut, updatePreferences } from "@/app/actions";
import { useShell } from "@/components/shell/app-shell";
import { Money, Sheet, usePrivacy, useToast } from "@/components/ui/feedback";
import { CategoryBadge, Icon } from "@/components/ui/icon";
import { AmountInput, Chip, Toggle } from "@/components/ui/inputs";
import { Badge, Button, Card, Field, Input, SectionTitle, Select, cn } from "@/components/ui/primitives";
import { ACCOUNT_TYPE_LABELS, CATEGORY_COLORS, CATEGORY_ICONS } from "@/lib/domain/defaults";
import type { CategoryView } from "@/lib/view-types";

interface AccountRow {
  id: string;
  name: string;
  type: string;
  typeLabel: string;
  currency: string;
  archived: boolean;
  balance: string;
  liability: boolean;
}

export function SettingsView(p: {
  demo: boolean;
  email: string | null;
  profile: { displayName: string; grammaticalGender: "f" | "m" | "neutral"; aiEnabled: boolean; privacyMode: boolean; insightPreferences: Record<string, boolean> };
  aiConfigured: boolean;
  insightTypes: Record<string, string>;
  accounts: AccountRow[];
  categories: CategoryView[];
  applePayActive: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const { hidden, toggle } = usePrivacy();
  const { openQuickAdd } = useShell();
  const [, start] = useTransition();
  const [name, setName] = useState(p.profile.displayName);
  const [gender, setGender] = useState(p.profile.grammaticalGender);
  const [prefs, setPrefs] = useState(p.profile.insightPreferences);
  const [ai, setAi] = useState(p.profile.aiEnabled);
  const [accEdit, setAccEdit] = useState<AccountRow | "new" | null>(null);
  const [catEdit, setCatEdit] = useState<CategoryView | "new" | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const savePrefs = (patch: Parameters<typeof updatePreferences>[0]) =>
    start(async () => {
      const r = await updatePreferences(patch);
      if (r.ok) {
        toast("נשמר");
        router.refresh();
      } else toast(r.error, "error");
    });

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header className="pt-2 lg:pt-0">
        <h1 className="text-[28px] font-bold tracking-tight lg:text-[32px]">הגדרות ופרופיל</h1>
        {p.email ? <p className="mt-1 text-[15px] text-ink-3" dir="ltr">{p.email}</p> : null}
      </header>

      <Link href="/settings/apple-pay" className="card flex items-center gap-4 p-5 transition hover:shadow-lift">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-ink text-white">
          <Smartphone className="size-6" />
        </span>
        <div className="flex-1">
          <p className="font-semibold">חיבור Apple Pay</p>
          <p className="text-sm text-ink-3">רישום אוטומטי של תשלומים מהאייפון</p>
        </div>
        <Badge tone={p.applePayActive ? "green" : "neutral"}>{p.applePayActive ? "מחובר" : "לא מחובר"}</Badge>
        <ChevronLeft className="size-4 text-ink-3" />
      </Link>

      <Link href="/plan" className="card flex items-center gap-4 p-5 transition hover:shadow-lift">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-cream text-green">
          <Sprout className="size-6" />
        </span>
        <div className="flex-1">
          <p className="font-semibold">התוכנית הפיננסית שלי</p>
          <p className="text-sm text-ink-3">צפייה ועדכון של התוכנית האישית</p>
        </div>
        <ChevronLeft className="size-4 text-ink-3" />
      </Link>

      <Card>
        <SectionTitle title="פרטים אישיים" />
        <div className="space-y-4">
          <Field label="שם" htmlFor="s-name">
            <div className="flex gap-2">
              <Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
              <Button variant="secondary" className="h-12" disabled={!name.trim() || name === p.profile.displayName} onClick={() => savePrefs({ displayName: name })}>
                שמירה
              </Button>
            </div>
          </Field>
          <Field label="איך לפנות אליך">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["f", "לשון נקבה"],
                  ["m", "לשון זכר"],
                  ["neutral", "ניטרלי"],
                ] as const
              ).map(([v, l]) => (
                <Chip
                  key={v}
                  selected={gender === v}
                  onClick={() => {
                    setGender(v);
                    savePrefs({ grammaticalGender: v });
                  }}
                >
                  {l}
                </Chip>
              ))}
            </div>
          </Field>
        </div>
      </Card>

      <Card>
        <SectionTitle
          title="חשבונות ויתרות"
          action={
            <Button size="sm" variant="secondary" onClick={() => setAccEdit("new")}>
              <Plus className="size-4" /> חשבון
            </Button>
          }
        />
        <ul className="divide-y divide-line/70">
          {p.accounts.map((a) => (
            <li key={a.id} className={cn("flex items-center gap-3 py-3 first:pt-0 last:pb-0", a.archived && "opacity-50")}>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{a.name}</p>
                <p className="text-[13px] text-ink-3">
                  {a.typeLabel}
                  {a.archived ? " · בארכיון" : ""}
                </p>
              </div>
              <Money value={a.liability && Number(a.balance) > 0 ? `-${a.balance}` : a.balance} currency={a.currency} decimals={0} className="font-semibold" />
              <button type="button" onClick={() => setAccEdit(a)} className="inline-flex size-9 items-center justify-center rounded-xl text-ink-3 hover:bg-mist" aria-label={`עריכת ${a.name}`}>
                <Pencil className="size-4" />
              </button>
            </li>
          ))}
        </ul>
        <Button variant="ghost" className="mt-3 w-full" onClick={() => openQuickAdd("adjust")}>
          עדכון יתרה לפי הבנק
        </Button>
      </Card>

      <Card>
        <SectionTitle
          title="קטגוריות"
          action={
            <Button size="sm" variant="secondary" onClick={() => setCatEdit("new")}>
              <Plus className="size-4" /> קטגוריה
            </Button>
          }
        />
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {p.categories
            .filter((c) => !c.parentId)
            .map((c) => {
              const subs = p.categories.filter((s) => s.parentId === c.id);
              return (
                <button key={c.id} type="button" onClick={() => setCatEdit(c)} className="flex items-center gap-3 rounded-2xl bg-paper p-3 text-start hover:bg-mist/60">
                  <CategoryBadge icon={c.icon} color={c.color} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium">{c.name}</p>
                    <p className="truncate text-xs text-ink-3">
                      {c.kind === "income" ? "הכנסה" : c.isEssential ? "הכרחי" : "פנאי"}
                      {subs.length ? ` · ${subs.map((s) => s.name).join(", ")}` : ""}
                    </p>
                  </div>
                </button>
              );
            })}
        </div>
      </Card>

      <Card>
        <SectionTitle title="תובנות והתראות" subtitle="בחרו אילו תובנות תרצו לקבל" />
        <ul className="divide-y divide-line/70">
          {Object.entries(p.insightTypes).map(([k, l]) => (
            <li key={k} className="flex items-center justify-between py-3 first:pt-0 last:pb-0">
              <span className="text-[15px]">{l}</span>
              <Toggle
                checked={prefs[k] !== false}
                label={l}
                onChange={(v) => {
                  setPrefs({ ...prefs, [k]: v });
                  savePrefs({ insightPreferences: { [k]: v } });
                }}
              />
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <SectionTitle title="AI ופרטיות" />
        <ul className="divide-y divide-line/70">
          <li className="flex items-center justify-between gap-4 py-3 first:pt-0">
            <div>
              <p className="text-[15px]">שימוש ב-AI</p>
              <p className="text-sm text-ink-3">
                {p.aiConfigured ? "סיווג חכם ועוזר בשפה חופשית. נשלחים רק נתונים הנחוצים לשאלה — בלי שם, אימייל או מספרי חשבון." : "לא מוגדר ספק AI בשרת. הכל עובד במצב חישובי."}
              </p>
            </div>
            <Toggle
              checked={ai}
              label="שימוש ב-AI"
              onChange={(v) => {
                setAi(v);
                savePrefs({ aiEnabled: v });
              }}
            />
          </li>
          <li className="flex items-center justify-between gap-4 py-3">
            <div>
              <p className="text-[15px]">מצב פרטיות</p>
              <p className="text-sm text-ink-3">הסתרת סכומים במסך (למשל כשמישהו לידך)</p>
            </div>
            <Toggle checked={hidden} onChange={toggle} label="מצב פרטיות" />
          </li>
          <li className="flex flex-wrap gap-2 py-3 last:pb-0">
            <a href="/api/export?type=transactions" className="inline-flex h-10 items-center gap-2 rounded-xl bg-mist px-3 text-sm font-medium hover:bg-line">
              <Download className="size-4" /> פעולות (CSV)
            </a>
            <a href="/api/export?type=portfolio" className="inline-flex h-10 items-center gap-2 rounded-xl bg-mist px-3 text-sm font-medium hover:bg-line">
              <Download className="size-4" /> תיק השקעות (CSV)
            </a>
            <a href="/api/export?type=all" className="inline-flex h-10 items-center gap-2 rounded-xl bg-mist px-3 text-sm font-medium hover:bg-line">
              <Download className="size-4" /> כל הנתונים (JSON)
            </a>
          </li>
        </ul>
        <p className="mt-4 text-xs leading-relaxed text-ink-3">
          הנתונים שלך מוצפנים בתעבורה ובאחסון, מבודדים ברמת השורה במסד הנתונים, ולא נמכרים או משותפים. עץ נדיב לעולם לא מבקש סיסמאות לבנק או פרטי כרטיס.
        </p>
      </Card>

      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => start(() => signOut())}>
          <LogOut className="size-4" /> יציאה
        </Button>
        <Button variant="danger" onClick={() => setDeleteOpen(true)}>
          <Trash2 className="size-4" /> מחיקת החשבון וכל הנתונים
        </Button>
      </div>
      <p className="pb-4 text-xs text-ink-3">עץ נדיב הוא כלי מעקב ותכנון. הוא לא מבצע העברות או מסחר, ואינו ייעוץ פיננסי או ייעוץ השקעות מורשה.{p.demo ? " מצב הדגמה: הנתונים סינתטיים ונמחקים עם הזמן." : ""}</p>

      <Sheet open={!!accEdit} onClose={() => setAccEdit(null)} title={accEdit === "new" ? "חשבון חדש" : accEdit ? `עריכת ${accEdit.name}` : ""}>
        {accEdit ? <AccountEditor key={accEdit === "new" ? "new" : accEdit.id} acc={accEdit === "new" ? null : accEdit} onDone={() => setAccEdit(null)} /> : null}
      </Sheet>
      <Sheet open={!!catEdit} onClose={() => setCatEdit(null)} title={catEdit === "new" ? "קטגוריה חדשה" : catEdit ? `עריכת ${catEdit.name}` : ""}>
        {catEdit ? <CategoryEditor key={catEdit === "new" ? "new" : catEdit.id} cat={catEdit === "new" ? null : catEdit} all={p.categories} onDone={() => setCatEdit(null)} /> : null}
      </Sheet>
      <Sheet open={deleteOpen} onClose={() => setDeleteOpen(false)} title="מחיקת החשבון">
        <DeleteAccount />
      </Sheet>
    </div>
  );
}

function AccountEditor({ acc, onDone }: { acc: AccountRow | null; onDone: () => void }) {
  const [name, setName] = useState(acc?.name ?? "");
  const [type, setType] = useState(acc?.type ?? "checking");
  const [currency, setCurrency] = useState(acc?.currency ?? "ILS");
  const [opening, setOpening] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const toast = useToast();
  const submit = (archive?: boolean) =>
    start(async () => {
      const r = await saveAccount({ id: acc?.id, name, type: type as never, currency, openingBalance: opening || undefined, isArchived: archive ?? acc?.archived ?? false });
      if (!r.ok) return setError(r.error);
      toast("נשמר");
      router.refresh();
      onDone();
    });
  return (
    <div className="space-y-4">
      <Field label="שם החשבון" htmlFor="acc-name">
        <Input id="acc-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
      </Field>
      {!acc ? (
        <>
          <Field label="סוג" htmlFor="acc-type">
            <Select id="acc-type" value={type} onChange={(e) => setType(e.target.value)}>
              {Object.entries(ACCOUNT_TYPE_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="מטבע" htmlFor="acc-cur">
            <Select id="acc-cur" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option value="ILS">שקל (₪)</option>
              <option value="USD">דולר ($)</option>
              <option value="EUR">אירו (€)</option>
              <option value="GBP">ליש״ט (£)</option>
            </Select>
          </Field>
          <Field label={["credit_card", "loan", "other_liability"].includes(type) ? "חוב נוכחי" : "יתרה נוכחית"} htmlFor="acc-open" hint="נרשמת כיתרת פתיחה — לא כהכנסה">
            <AmountInput id="acc-open" value={opening} onChange={setOpening} currency={currency === "USD" ? "$" : currency === "EUR" ? "€" : currency === "GBP" ? "£" : "₪"} />
          </Field>
        </>
      ) : (
        <p className="text-sm text-ink-3">
          סוג: {acc.typeLabel} · מטבע: {acc.currency}. כדי לעדכן יתרה משתמשים ב״עדכון יתרה״ — כך ההפרש נשמר בצורה שקופה.
        </p>
      )}
      {error ? <p className="text-sm text-clay-ink">{error}</p> : null}
      <div className="flex gap-2">
        <Button size="lg" className="flex-1" loading={pending} disabled={!name.trim()} onClick={() => submit()}>
          שמירה
        </Button>
        {acc ? (
          <Button size="lg" variant="secondary" onClick={() => submit(!acc.archived)}>
            <Archive className="size-4" /> {acc.archived ? "החזרה" : "לארכיון"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function CategoryEditor({ cat, all, onDone }: { cat: CategoryView | null; all: CategoryView[]; onDone: () => void }) {
  const [name, setName] = useState(cat?.name ?? "");
  const [icon, setIcon] = useState(cat?.icon ?? "circle-ellipsis");
  const [color, setColor] = useState(cat?.color ?? CATEGORY_COLORS[0]!);
  const [kind, setKind] = useState<"expense" | "income">(cat?.kind ?? "expense");
  const [essential, setEssential] = useState(cat?.isEssential ?? false);
  const [parentId, setParentId] = useState<string | null>(cat?.parentId ?? null);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const toast = useToast();
  return (
    <div className="space-y-4">
      <div className="flex justify-center">
        <CategoryBadge icon={icon} color={color} size="lg" />
      </div>
      <Field label="שם" htmlFor="c-name">
        <Input id="c-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus />
      </Field>
      {!cat ? (
        <Field label="סוג">
          <div className="flex gap-2">
            <Chip selected={kind === "expense"} onClick={() => setKind("expense")}>
              הוצאה
            </Chip>
            <Chip selected={kind === "income"} onClick={() => setKind("income")}>
              הכנסה
            </Chip>
          </div>
        </Field>
      ) : null}
      <Field label="תת-קטגוריה של" htmlFor="c-parent">
        <Select id="c-parent" value={parentId ?? ""} onChange={(e) => setParentId(e.target.value || null)}>
          <option value="">— קטגוריה ראשית —</option>
          {all
            .filter((c) => !c.parentId && c.id !== cat?.id && c.kind === kind)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </Select>
      </Field>
      <div className="grid grid-cols-7 gap-2">
        {CATEGORY_ICONS.map((i) => (
          <button key={i} type="button" aria-label={i} aria-pressed={icon === i} onClick={() => setIcon(i)} className={cn("flex aspect-square items-center justify-center rounded-xl", icon === i ? "bg-ink text-white" : "bg-white text-ink-2 hover:bg-mist")}>
            <Icon name={i} className="size-5" />
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {CATEGORY_COLORS.map((c) => (
          <button key={c} type="button" aria-label={c} aria-pressed={color === c} onClick={() => setColor(c)} className={cn("size-9 rounded-full ring-offset-2 ring-offset-paper", color === c && "ring-2 ring-ink")} style={{ background: c }} />
        ))}
      </div>
      {kind === "expense" ? (
        <div className="flex items-center justify-between">
          <span className="text-[15px]">הוצאה הכרחית</span>
          <Toggle checked={essential} onChange={setEssential} label="הוצאה הכרחית" />
        </div>
      ) : null}
      {error ? <p className="text-sm text-clay-ink">{error}</p> : null}
      <div className="flex gap-2">
        <Button
          size="lg"
          className="flex-1"
          loading={pending}
          disabled={!name.trim()}
          onClick={() =>
            start(async () => {
              const r = await saveCategory({ id: cat?.id, name, icon, color, kind, isEssential: essential, parentId });
              if (!r.ok) return setError(r.error);
              toast("נשמר");
              router.refresh();
              onDone();
            })
          }
        >
          שמירה
        </Button>
        {cat ? (
          <Button
            size="lg"
            variant={confirm ? "danger" : "secondary"}
            onClick={() =>
              confirm
                ? start(async () => {
                    await removeCategory(cat.id);
                    router.refresh();
                    onDone();
                  })
                : setConfirm(true)
            }
          >
            {confirm ? "למחוק? הפעולות יישארו ללא קטגוריה" : "מחיקה"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function DeleteAccount() {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <p className="text-[15px] leading-relaxed text-ink-2">המחיקה סופית: כל החשבונות, הפעולות, היעדים, התוכנית והחיבורים יימחקו לצמיתות. מומלץ לייצא את הנתונים קודם.</p>
      <Field label="כדי לאשר, הקלידו: מחיקה" htmlFor="del-confirm">
        <Input id="del-confirm" value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      {error ? <p className="text-sm text-clay-ink">{error}</p> : null}
      <Button
        variant="danger"
        size="lg"
        className="w-full"
        loading={pending}
        disabled={text.trim() !== "מחיקה"}
        onClick={() =>
          start(async () => {
            const r = await deleteMyAccount(text);
            if (r && !r.ok) setError(r.error);
          })
        }
      >
        מחיקה לצמיתות
      </Button>
    </div>
  );
}
