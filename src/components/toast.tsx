"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { copyText } from "@/lib/clipboard";

export type Toast = { message: string; tone: "ok" | "error"; key: number } | null;

export function useToast() {
  const [toast, setToast] = useState<Toast>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const notify = useCallback((message: string, tone: "ok" | "error" = "ok") => {
    clearTimeout(timer.current);
    setToast({ message, tone, key: Date.now() });
    timer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  const copy = useCallback(
    async (text: string, what: string) => {
      if (await copyText(text)) notify(`${what} copied`);
      else notify("Couldn't copy. Select the text and copy it yourself.", "error");
    },
    [notify],
  );

  return { toast, notify, copy };
}

export function ToastRegion({ toast }: { toast: Toast }) {
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex justify-center">
      {toast && (
        <p key={toast.key} className={`rounded-md px-4 py-3 text-sm font-semibold text-white shadow-lg ${toast.tone === "ok" ? "bg-ink" : "bg-red"}`}>
          {toast.message}
        </p>
      )}
    </div>
  );
}
