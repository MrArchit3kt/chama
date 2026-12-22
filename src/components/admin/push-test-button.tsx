"use client";

import { useState, useTransition } from "react";
import { sendTestPushToPlayer, type AdminTestPushResult } from "@/server/notifications/test-push";

/** Bouton "Tester" de la page admin Notifications : envoie un test à tous les appareils du joueur. */
export function PushTestButton({ userId }: { userId: string }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<AdminTestPushResult | null>(null);

  return (
    <div className="grid gap-1">
      <div>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              try {
                setResult(await sendTestPushToPlayer(userId));
              } catch {
                setResult({ ok: false, lines: ["Le test n’a pas pu partir, réessaie."] });
              }
            })
          }
          className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-white/75 transition hover:border-white/20 hover:bg-white/[0.05] disabled:opacity-50"
        >
          {pending ? "Envoi..." : "Envoyer un test"}
        </button>
      </div>
      {result ? (
        <ul className={`grid gap-0.5 text-xs leading-5 ${result.ok ? "text-emerald-300" : "text-rose-300"}`}>
          {result.lines.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
