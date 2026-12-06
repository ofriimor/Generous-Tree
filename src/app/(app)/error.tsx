"use client";

import { Button } from "@/components/ui/primitives";

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card mx-auto mt-10 max-w-md p-8 text-center">
      <h1 className="text-xl font-semibold">משהו השתבש בטעינה</h1>
      <p className="mt-2 text-[15px] text-ink-3">הנתונים שלך בטוחים — זו תקלה בתצוגה. אפשר לנסות שוב.</p>
      <Button className="mt-6" onClick={reset}>
        לנסות שוב
      </Button>
    </div>
  );
}
