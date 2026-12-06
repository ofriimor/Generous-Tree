"use client";

import { useActionState, useState, useTransition } from "react";
import { signIn, signUp, startDemo, startEmptyDemo } from "@/app/actions";
import { Button, Field, Input, Segmented } from "@/components/ui/primitives";

export function LoginForm({ demo }: { demo: boolean }) {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [inState, inAction, inPending] = useActionState(signIn, null);
  const [upState, upAction, upPending] = useActionState(signUp, null);
  const [pending, start] = useTransition();
  const state = mode === "in" ? inState : upState;

  if (demo) {
    return (
      <div className="card space-y-3 p-6">
        <p className="text-sm leading-relaxed text-ink-2">
          זוהי סביבת הדגמה. הנתונים נשמרים זמנית בזיכרון השרת בלבד, ואפשר לראות את האפליקציה עם נתונים סינתטיים או להתחיל מאפס.
        </p>
        <Button size="lg" className="w-full" loading={pending} onClick={() => start(() => startDemo())}>
          כניסה עם נתוני הדגמה
        </Button>
        <Button size="lg" variant="secondary" className="w-full" disabled={pending} onClick={() => start(() => startEmptyDemo())}>
          להתחיל מאפס
        </Button>
      </div>
    );
  }

  return (
    <div className="card p-6">
      <Segmented
        label="סוג כניסה"
        className="mb-6 w-full"
        value={mode}
        onChange={setMode}
        options={[
          { value: "in", label: "כניסה" },
          { value: "up", label: "הרשמה" },
        ]}
      />
      <form action={mode === "in" ? inAction : upAction} className="space-y-4">
        <Field label="אימייל" htmlFor="email">
          <Input id="email" name="email" type="email" autoComplete="email" dir="ltr" required />
        </Field>
        <Field label="סיסמה" htmlFor="password" hint={mode === "up" ? "לפחות 8 תווים" : undefined}>
          <Input id="password" name="password" type="password" autoComplete={mode === "in" ? "current-password" : "new-password"} dir="ltr" required minLength={8} />
        </Field>
        {state && !state.ok ? (
          <p role="alert" className="text-sm text-clay-ink">
            {state.error}
          </p>
        ) : null}
        {mode === "up" && upState?.ok ? <p className="text-sm text-green-ink">שלחנו אליך אימייל לאישור ההרשמה.</p> : null}
        <Button type="submit" size="lg" className="w-full" loading={inPending || upPending}>
          {mode === "in" ? "כניסה" : "יצירת חשבון"}
        </Button>
      </form>
    </div>
  );
}
